'use client';

import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Loader2, Save } from 'lucide-react';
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
import { Textarea } from '@/components/ui/textarea';
import {
  AvailabilitySummary,
  InviteeSelector,
  useInviteeAvailability,
} from '@/components/calendar/invitee-availability';
import { createEvent, updateEvent } from '@/lib/api/events';
import { extractErrorMessage } from '@/lib/api/client';
import type { EventOut, GroupMemberOut } from '@/lib/types/api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  members: GroupMemberOut[];
  /** undefined = create mode, объект = edit mode. */
  event?: EventOut | null;
  /** Дефолт даты при создании (например, юзер кликнул на ячейку календаря). */
  defaultDate?: Date | null;
}

const schema = z
  .object({
    title: z
      .string()
      .min(1, 'Введите название события')
      .max(255, 'Не длиннее 255 символов'),
    description: z
      .string()
      .max(10_000, 'Слишком длинное описание')
      .optional()
      .or(z.literal('')),
    location: z
      .string()
      .max(255, 'Не длиннее 255 символов')
      .optional()
      .or(z.literal('')),
    startDate: z.string().min(1, 'Укажите дату начала'),
    startTime: z.string().min(1, 'Укажите время начала'),
    endDate: z.string().min(1, 'Укажите дату окончания'),
    endTime: z.string().min(1, 'Укажите время окончания'),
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

export function EventFormDialog({
  open,
  onOpenChange,
  groupId,
  members,
  event,
  defaultDate,
}: Props) {
  const queryClient = useQueryClient();
  const isEdit = event != null;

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
      title: '',
      description: '',
      location: '',
      startDate: '',
      startTime: '',
      endDate: '',
      endTime: '',
      invitee_ids: [],
    },
  });

  // Заполнение при открытии: edit-режим → берём из event,
  // create + defaultDate → ставим дату на defaultDate, время «10:00 — 11:00»
  useEffect(() => {
    if (!open) return;

    if (event) {
      const s = splitDateTime(event.start_time);
      const e = splitDateTime(event.end_time);
      reset({
        title: event.title,
        description: event.description ?? '',
        location: event.location ?? '',
        startDate: s.date,
        startTime: s.time,
        endDate: e.date,
        endTime: e.time,
        invitee_ids: event.invitations.map((inv) => inv.user_id),
      });
    } else {
      const base = defaultDate ?? new Date();
      const dateStr = formatLocalDate(base);
      reset({
        title: '',
        description: '',
        location: '',
        startDate: dateStr,
        startTime: '10:00',
        endDate: dateStr,
        endTime: '11:00',
        invitee_ids: [],
      });
    }
  }, [open, event, defaultDate, reset]);

  // Availability — следим за временем и invitees через шаренный хук.
  // Логика debounce + queryKey + map-построения там же.
  const { availabilityByUser, conflictsCount, isFetching: availabilityFetching } =
    useInviteeAvailability({
      open,
      groupId,
      startIso: watch('startDate') + 'T' + watch('startTime'),
      endIso: watch('endDate') + 'T' + watch('endTime'),
      inviteeIds: watch('invitee_ids'),
      // При редактировании исключаем сам event, иначе он конфликтует
      // сам с собой (свои же invitations пересекаются по времени).
      excludeEventId: event?.id,
    });

  const createMutation = useMutation({
    mutationFn: (values: FormValues) =>
      createEvent({
        group_id: groupId,
        title: values.title,
        description: values.description?.trim() || null,
        location: values.location?.trim() || null,
        start_time: combineDateTime(values.startDate, values.startTime),
        end_time: combineDateTime(values.endDate, values.endTime),
        invitee_ids: values.invitee_ids,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events', groupId] });
      toast.success('Событие создано.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: (values: FormValues) =>
      updateEvent(event!.id, {
        title: values.title,
        description: values.description?.trim() || null,
        location: values.location?.trim() || null,
        start_time: combineDateTime(values.startDate, values.startTime),
        end_time: combineDateTime(values.endDate, values.endTime),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events', groupId] });
      queryClient.invalidateQueries({
        queryKey: ['event', event!.id],
      });
      toast.success('Изменения сохранены.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const isPending = createMutation.isPending || updateMutation.isPending;

  function onSubmit(values: FormValues) {
    if (isEdit) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100vh-6rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? 'Редактировать событие' : 'Новое событие'}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Изменения увидят все приглашённые. Состав участников меняется только при создании.'
              : 'Создатель события автоматически считается участником. Приглашения уведомлят остальных.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="title">Название</Label>
            <Input
              id="title"
              type="text"
              autoComplete="off"
              autoFocus
              placeholder="Например, «Ретро по итогам спринта»"
              aria-invalid={!!errors.title}
              disabled={isPending}
              {...register('title')}
            />
            <FieldError message={errors.title?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="location">
              Место{' '}
              <span className="lowercase tracking-normal text-muted-foreground/70 normal-case">
                · опционально
              </span>
            </Label>
            <Input
              id="location"
              type="text"
              autoComplete="off"
              placeholder="Переговорка №3 / Zoom-ссылка / адрес"
              aria-invalid={!!errors.location}
              disabled={isPending}
              {...register('location')}
            />
            <FieldError message={errors.location?.message} />
          </div>

          {/* Время — две пары date+time */}
          <fieldset className="space-y-3 border border-foreground/10 rounded-sm p-4">
            <legend className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground px-1">
              Когда
            </legend>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="startDate">Начало · дата</Label>
                <Input
                  id="startDate"
                  type="date"
                  lang="ru"
                  aria-invalid={!!errors.startDate}
                  disabled={isPending}
                  {...register('startDate')}
                />
                <FieldError message={errors.startDate?.message} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="startTime">Начало · время</Label>
                <Input
                  id="startTime"
                  type="time"
                  lang="ru"
                  step={300}
                  aria-invalid={!!errors.startTime}
                  disabled={isPending}
                  {...register('startTime')}
                />
                <FieldError message={errors.startTime?.message} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="endDate">Конец · дата</Label>
                <Input
                  id="endDate"
                  type="date"
                  lang="ru"
                  aria-invalid={!!errors.endDate}
                  disabled={isPending}
                  {...register('endDate')}
                />
                <FieldError message={errors.endDate?.message} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="endTime">Конец · время</Label>
                <Input
                  id="endTime"
                  type="time"
                  lang="ru"
                  step={300}
                  aria-invalid={!!errors.endTime}
                  disabled={isPending}
                  {...register('endTime')}
                />
                <FieldError message={errors.endTime?.message} />
              </div>
            </div>
          </fieldset>

          <div className="space-y-2">
            <Label htmlFor="description">
              Описание{' '}
              <span className="lowercase tracking-normal text-muted-foreground/70 normal-case">
                · опционально
              </span>
            </Label>
            <Textarea
              id="description"
              rows={4}
              autoGrow
              maxHeight={400}
              placeholder="Повестка, ссылки, материалы"
              aria-invalid={!!errors.description}
              disabled={isPending}
              {...register('description')}
            />
            <FieldError message={errors.description?.message} />
          </div>

          {/* Приглашения — только при создании. На бэке PATCH /events/{id}
              не принимает invitee_ids, поэтому при edit это поле скрываем
              и в UI это явно сказано в DialogDescription. */}
          {!isEdit && (
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <Label>Пригласить</Label>
                {/* Сводка по конфликтам. Показываем только если запрос
                    отработал и нашёл хотя бы один — иначе шум. Пока
                    идёт debounced-загрузка, маленький спиннер справа. */}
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
                    disabled={isPending}
                  />
                )}
              />
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Отмена
            </Button>
            <Button type="submit" variant="terracotta" disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="animate-spin" />
                  {isEdit ? 'Сохранение…' : 'Создание…'}
                </>
              ) : isEdit ? (
                <>
                  <Save className="size-4" />
                  Сохранить
                </>
              ) : (
                <>
                  Создать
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

// ===== Helpers =====

function splitDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function combineDateTime(date: string, time: string): string {
  return new Date(`${date}T${time}`).toISOString();
}

function formatLocalDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
