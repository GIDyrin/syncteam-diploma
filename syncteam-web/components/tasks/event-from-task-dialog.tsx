'use client';

import { useEffect, useMemo } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CalendarPlus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AvailabilitySummary,
  InviteeSelector,
  useInviteeAvailability,
} from '@/components/calendar/invitee-availability';
import { createEventFromTask } from '@/lib/api/events';
import { extractErrorMessage } from '@/lib/api/client';
import type { GroupMemberOut, TaskOut } from '@/lib/types/api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: TaskOut | null;
  members: GroupMemberOut[];
}

/**
 * Прецедент A8 — преобразование задачи в событие.
 *
 * UX-решения:
 *  - Title/description показываются read-only прямо в форме —
 *    бэк всё равно копирует их из задачи, поэтому редактировать здесь
 *    нечего, но юзеру важно видеть, ЧТО создаётся.
 *  - Длительность по умолчанию час, как и сделано на бэке (start + 1h).
 *    Здесь явно подставляем end в форму, чтобы юзер видел, что получится.
 *  - invitee_ids предзаполняем assignee_ids задачи. Бэк бы и сам это
 *    сделал, если передать null, но мы шлём явный список — так юзер
 *    может убрать кого-то прямо в этом диалоге.
 */

const schema = z
  .object({
    startDate: z.string().min(1, 'Укажите дату начала'),
    startTime: z.string().min(1, 'Укажите время начала'),
    endDate: z.string().min(1, 'Укажите дату окончания'),
    endTime: z.string().min(1, 'Укажите время окончания'),
    location: z
      .string()
      .max(255, 'Не длиннее 255 символов')
      .optional()
      .or(z.literal('')),
    invitee_ids: z.array(z.string()),
  })
  .refine(
    (data) => {
      const start = new Date(`${data.startDate}T${data.startTime}`);
      const end = new Date(`${data.endDate}T${data.endTime}`);
      return end.getTime() > start.getTime();
    },
    {
      message: 'Окончание должно быть позже начала',
      path: ['endTime'],
    },
  );

type FormValues = z.infer<typeof schema>;

export function EventFromTaskDialog({
  open,
  onOpenChange,
  task,
  members,
}: Props) {
  const queryClient = useQueryClient();

  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      startDate: '',
      startTime: '',
      endDate: '',
      endTime: '',
      location: '',
      invitee_ids: [],
    },
  });

  // Availability — то же самое что в обычной форме создания события.
  // Используем шаренный хук, чтобы не дублировать логику debounce/queryKey.
  // group_id берём из задачи: задача всегда принадлежит конкретной группе,
  // и приглашать имеет смысл только её участников (так и сделано в UI).
  const { availabilityByUser, conflictsCount, isFetching: availabilityFetching } =
    useInviteeAvailability({
      open,
      groupId: task?.group_id ?? '',
      startIso: watch('startDate') + 'T' + watch('startTime'),
      endIso: watch('endDate') + 'T' + watch('endTime'),
      inviteeIds: watch('invitee_ids'),
      // Это создание нового события — excludeEventId не нужен.
    });

  /**
   * Дефолтное окно: либо дедлайн задачи (если есть и в будущем — из него
   * берём дату, час до дедлайна), либо завтра 10:00 — 11:00.
   * Прединвайт — assignee_ids задачи.
   */
  const defaults = useMemo(() => {
    if (!task) return null;

    const now = new Date();
    let start: Date;
    let end: Date;

    const deadline = task.deadline ? new Date(task.deadline) : null;
    if (deadline && deadline.getTime() > now.getTime()) {
      // Если у задачи есть будущий дедлайн — встреча перед ним.
      // Старт — за час до дедлайна, но не раньше «сейчас + 5 минут».
      const beforeDeadline = new Date(deadline.getTime() - 60 * 60 * 1000);
      const minStart = new Date(now.getTime() + 5 * 60 * 1000);
      start = beforeDeadline > minStart ? beforeDeadline : minStart;
      end = new Date(start.getTime() + 60 * 60 * 1000);
    } else {
      // Завтра 10:00 — 11:00 (локальная зона)
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(10, 0, 0, 0);
      start = tomorrow;
      end = new Date(tomorrow.getTime() + 60 * 60 * 1000);
    }

    return {
      start,
      end,
      invitees: task.assignee_ids,
    };
  }, [task]);

  // Сбрасываем форму на свежие дефолты при каждом открытии диалога —
  // если юзер открыл, закрыл, открыл снова, время должно быть актуальным.
  useEffect(() => {
    if (!open || !defaults) return;
    const s = splitDateTime(defaults.start);
    const e = splitDateTime(defaults.end);
    reset({
      startDate: s.date,
      startTime: s.time,
      endDate: e.date,
      endTime: e.time,
      location: '',
      invitee_ids: defaults.invitees,
    });
  }, [open, defaults, reset]);

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      if (!task) throw new Error('No task');
      return createEventFromTask({
        task_id: task.id,
        start_time: combineDateTime(values.startDate, values.startTime),
        end_time: combineDateTime(values.endDate, values.endTime),
        location: values.location?.trim() || null,
        invitee_ids: values.invitee_ids,
      });
    },
    onSuccess: (event) => {
      queryClient.invalidateQueries({
        queryKey: ['events', event.group_id],
      });
      toast.success('Событие создано из задачи.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  if (!task) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100vh-6rem)] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground mb-2">
            <span className="size-1 bg-[hsl(var(--terracotta))]" />
            <span>В событие</span>
          </div>
          <DialogTitle>Назначить встречу по задаче</DialogTitle>
          <DialogDescription>
            Название и описание возьмутся из задачи. Приглашённые получат
            уведомление; вы как создатель автоматически считаетесь
            участником.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          noValidate
          className="space-y-5"
        >
          {/* Source — что мы конвертируем. Read-only «паспорт» задачи. */}
          <div className="border border-foreground/15 bg-card rounded-sm p-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground mb-1.5">
              Из задачи
            </div>
            <div className="font-medium text-foreground/95 break-words leading-snug">
              {task.title}
            </div>
            {task.description && (
              <p className="mt-2 text-sm text-muted-foreground line-clamp-3 whitespace-pre-wrap">
                {task.description}
              </p>
            )}
          </div>

          {/* Когда */}
          <fieldset className="space-y-3 border border-foreground/10 rounded-sm p-4">
            <legend className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground px-1">
              Когда
            </legend>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="ev-start-date">Начало · дата</Label>
                <Input
                  id="ev-start-date"
                  type="date"
                  lang="ru"
                  aria-invalid={!!errors.startDate}
                  disabled={mutation.isPending}
                  {...register('startDate')}
                />
                <FieldError message={errors.startDate?.message} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ev-start-time">Начало · время</Label>
                <Input
                  id="ev-start-time"
                  type="time"
                  lang="ru"
                  step={300}
                  aria-invalid={!!errors.startTime}
                  disabled={mutation.isPending}
                  {...register('startTime')}
                />
                <FieldError message={errors.startTime?.message} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="ev-end-date">Конец · дата</Label>
                <Input
                  id="ev-end-date"
                  type="date"
                  lang="ru"
                  aria-invalid={!!errors.endDate}
                  disabled={mutation.isPending}
                  {...register('endDate')}
                />
                <FieldError message={errors.endDate?.message} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ev-end-time">Конец · время</Label>
                <Input
                  id="ev-end-time"
                  type="time"
                  lang="ru"
                  step={300}
                  aria-invalid={!!errors.endTime}
                  disabled={mutation.isPending}
                  {...register('endTime')}
                />
                <FieldError message={errors.endTime?.message} />
              </div>
            </div>
          </fieldset>

          {/* Место */}
          <div className="space-y-2">
            <Label htmlFor="ev-location">
              Место{' '}
              <span className="lowercase tracking-normal text-muted-foreground/70 normal-case">
                · опционально
              </span>
            </Label>
            <Input
              id="ev-location"
              type="text"
              autoComplete="off"
              placeholder="Переговорка №3 / Zoom-ссылка / адрес"
              aria-invalid={!!errors.location}
              disabled={mutation.isPending}
              {...register('location')}
            />
            <FieldError message={errors.location?.message} />
          </div>

          {/* Приглашённые с проверкой доступности */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <Label>Пригласить</Label>
              <AvailabilitySummary
                isFetching={availabilityFetching}
                conflictsCount={conflictsCount}
              />
            </div>
            <Controller
              control={control}
              name="invitee_ids"
              render={({ field }) => (
                <InviteeSelector
                  members={members}
                  selectedIds={field.value}
                  availabilityByUser={availabilityByUser}
                  onChange={field.onChange}
                  disabled={mutation.isPending}
                />
              )}
            />
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              По умолчанию выбраны исполнители задачи.
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              variant="terracotta"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="animate-spin" />
                  Создание…
                </>
              ) : (
                <>
                  <CalendarPlus className="size-4" />
                  Создать событие
                  <ArrowRight />
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ===== Helpers (зеркало того, что в event-form-dialog) =====

function splitDateTime(d: Date): { date: string; time: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function combineDateTime(date: string, time: string): string {
  return new Date(`${date}T${time}`).toISOString();
}
