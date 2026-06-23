'use client';

import { useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Save, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Avatar } from '@/components/ui/avatar';
import { createTask, listTags, updateTask } from '@/lib/api/tasks';
import { extractErrorMessage } from '@/lib/api/client';
import type {
  GroupMemberOut,
  TagOut,
  TaskOut,
  TaskPriority,
} from '@/lib/types/api';
import { cn } from '@/lib/utils';

const PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: 'low', label: 'Низкий' },
  { value: 'medium', label: 'Средний' },
  { value: 'high', label: 'Высокий' },
  { value: 'urgent', label: 'Критический' },
];

const taskSchema = z.object({
  title: z
    .string()
    .min(1, 'Введите название задачи')
    .max(255, 'Не длиннее 255 символов'),
  description: z
    .string()
    .max(10_000, 'Слишком длинное описание')
    .optional()
    .or(z.literal('')),
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
  /** 'YYYY-MM-DD' либо пусто. Пара time/date раздельно — чтобы time не показывал AM/PM */
  deadlineDate: z.string().optional().or(z.literal('')),
  /** 'HH:mm' либо пусто. Если есть дата без времени — подставим 23:59. */
  deadlineTime: z.string().optional().or(z.literal('')),
  assignee_ids: z.array(z.string()),
  tag_ids: z.array(z.string()),
});

type TaskValues = z.infer<typeof taskSchema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  members: GroupMemberOut[];
  /** undefined = create mode, объект = edit mode. */
  task?: TaskOut | null;
}

/**
 * Форма создания/редактирования задачи. Один компонент, два режима —
 * по наличию `task` определяется create vs edit.
 *
 * При edit режиме Status НЕ редактируется здесь — для смены статуса
 * используется dropdown «Перевести» на самой карточке (там валидация
 * по workflow). Это согласуется с поведением бэка: PATCH /tasks/{id}
 * вообще не принимает status_id.
 */
export function TaskFormDialog({
  open,
  onOpenChange,
  groupId,
  members,
  task,
}: Props) {
  const queryClient = useQueryClient();
  const isEdit = task != null;

  // Список тегов группы. Подгружаем только когда диалог открыт —
  // чтобы не дёргать сеть лишний раз. staleTime повыше: теги
  // меняются редко, инвалидация после CRUD'а в TagsEditor сама
  // освежит кэш.
  const tagsQuery = useQuery({
    queryKey: ['tags', groupId],
    queryFn: () => listTags(groupId),
    enabled: open,
    staleTime: 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<TaskValues>({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      title: '',
      description: '',
      priority: 'medium',
      deadlineDate: '',
      deadlineTime: '',
      assignee_ids: [],
      tag_ids: [],
    },
  });

  // Заполняем форму при открытии в edit-режиме
  useEffect(() => {
    if (open) {
      const { date, time } = task?.deadline
        ? splitDeadline(task.deadline)
        : { date: '', time: '' };
      reset({
        title: task?.title ?? '',
        description: task?.description ?? '',
        priority: task?.priority ?? 'medium',
        deadlineDate: date,
        deadlineTime: time,
        assignee_ids: task?.assignee_ids ?? [],
        tag_ids: task?.tags?.map((t) => t.id) ?? [],
      });
    }
  }, [open, task, reset]);

  const createMutation = useMutation({
    mutationFn: (values: TaskValues) =>
      createTask({
        group_id: groupId,
        title: values.title,
        description: values.description?.trim() || null,
        priority: values.priority,
        deadline: combineDeadline(values.deadlineDate, values.deadlineTime),
        assignee_ids: values.assignee_ids,
        tag_ids: values.tag_ids,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', groupId] });
      toast.success('Задача создана.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: (values: TaskValues) =>
      updateTask(task!.id, {
        title: values.title,
        description: values.description?.trim() || null,
        priority: values.priority,
        deadline: combineDeadline(values.deadlineDate, values.deadlineTime),
        assignee_ids: values.assignee_ids,
        tag_ids: values.tag_ids,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', groupId] });
      toast.success('Изменения сохранены.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const isPending = createMutation.isPending || updateMutation.isPending;

  function onSubmit(values: TaskValues) {
    if (isEdit) updateMutation.mutate(values);
    else createMutation.mutate(values);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100vh-6rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? 'Редактировать задачу' : 'Новая задача'}
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Изменения сохраняются при нажатии кнопки.'
              : 'Задача появится в начальной колонке доски, если статус не указан.'}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="space-y-5"
        >
          <div className="space-y-2">
            <Label htmlFor="title">Название</Label>
            <Input
              id="title"
              type="text"
              autoFocus
              autoComplete="off"
              placeholder="Например, «Подготовить макеты главной»"
              aria-invalid={!!errors.title}
              disabled={isPending}
              {...register('title')}
            />
            <FieldError message={errors.title?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">
              Описание{' '}
              <span className="lowercase tracking-normal text-muted-foreground/70 normal-case">
                · опционально
              </span>
            </Label>
            <Textarea
              id="description"
              rows={6}
              autoGrow
              maxHeight={500}
              placeholder="Что нужно сделать, какие требования. Поле растёт по содержимому."
              aria-invalid={!!errors.description}
              disabled={isPending}
              {...register('description')}
            />
            <FieldError message={errors.description?.message} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div className="space-y-2 sm:col-span-1">
              <Label htmlFor="priority">Приоритет</Label>
              <select
                id="priority"
                disabled={isPending}
                className="
                  flex h-11 w-full rounded-sm border border-input bg-canvas px-3
                  text-[0.95rem]
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:border-foreground
                  disabled:cursor-not-allowed disabled:opacity-50
                "
                {...register('priority')}
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 sm:col-span-1">
              <Label htmlFor="deadline-date">
                Дедлайн{' '}
                <span className="lowercase tracking-normal text-muted-foreground/70 normal-case">
                  · опционально
                </span>
              </Label>
              <Input
                id="deadline-date"
                type="date"
                lang="ru"
                disabled={isPending}
                {...register('deadlineDate')}
              />
            </div>

            <div className="space-y-2 sm:col-span-1">
              <Label htmlFor="deadline-time">Время</Label>
              {/*
                input type="time" в Chrome/Edge уважает атрибут lang родительского
                <html>, в Firefox идёт от UI-locale ОС. Для стабильного 24-часового
                формата явно ставим lang="ru" на самом инпуте — это гарантия для
                Chromium. На Firefox с en-US локалью всё равно покажет AM/PM —
                но это уже редкий edge-case (на проде у юзеров обычно русская
                ОС). step=300 = 5 минут.
              */}
              <Input
                id="deadline-time"
                type="time"
                lang="ru"
                step={300}
                disabled={isPending}
                {...register('deadlineTime')}
              />
            </div>
          </div>

          {/* Assignees */}
          <div className="space-y-2">
            <Label>Исполнители</Label>
            <Controller
              control={control}
              name="assignee_ids"
              render={({ field }) => (
                <AssigneeSelector
                  members={members}
                  selectedIds={field.value}
                  onChange={field.onChange}
                  disabled={isPending}
                />
              )}
            />
          </div>

          {/* Tags */}
          <div className="space-y-2">
            <Label>
              Теги{' '}
              <span className="lowercase tracking-normal text-muted-foreground/70 normal-case">
                · опционально
              </span>
            </Label>
            <Controller
              control={control}
              name="tag_ids"
              render={({ field }) => (
                <TagSelector
                  tags={tagsQuery.data ?? []}
                  selectedIds={field.value}
                  onChange={field.onChange}
                  disabled={isPending || tagsQuery.isLoading}
                  groupId={groupId}
                />
              )}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              variant="terracotta"
              disabled={isPending}
            >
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

interface AssigneeSelectorProps {
  members: GroupMemberOut[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}

function AssigneeSelector({
  members,
  selectedIds,
  onChange,
  disabled,
}: AssigneeSelectorProps) {
  const selected = new Set(selectedIds);

  function toggle(userId: string) {
    if (selected.has(userId)) {
      onChange(selectedIds.filter((id) => id !== userId));
    } else {
      onChange([...selectedIds, userId]);
    }
  }

  if (members.length === 0) {
    return (
      <p className="text-sm text-muted-foreground italic">
        В группе пока нет других участников.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
      {members.map(({ user }) => {
        const isSelected = selected.has(user.id);
        return (
          <button
            key={user.id}
            type="button"
            onClick={() => toggle(user.id)}
            disabled={disabled}
            aria-pressed={isSelected}
            className={cn(
              'flex items-center gap-2.5 px-3 py-2 rounded-sm border text-sm text-left',
              'transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
              isSelected
                ? 'border-[hsl(var(--terracotta))] bg-[hsl(var(--terracotta))]/8 text-foreground'
                : 'border-foreground/15 bg-canvas text-foreground/85 hover:border-foreground/40',
            )}
          >
            <Avatar user={user} size="sm" />
            <span className="truncate font-medium">
              {user.name ?? user.login}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Селектор тегов для формы задачи.
 *
 * UX: chip-список — клик переключает выбор. Если в группе тегов нет,
 * рисуем неблокирующее сообщение со ссылкой на настройки группы (а не
 * пустоту). Так юзер не упирается в тупик «тег некуда поставить».
 */
function TagSelector({
  tags,
  selectedIds,
  onChange,
  disabled,
  groupId,
}: {
  tags: TagOut[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  groupId: string;
}) {
  const selected = new Set(selectedIds);

  function toggle(tagId: string) {
    if (selected.has(tagId)) {
      onChange(selectedIds.filter((id) => id !== tagId));
    } else {
      onChange([...selectedIds, tagId]);
    }
  }

  if (tags.length === 0) {
    return (
      <p className="text-sm text-muted-foreground italic">
        В группе ещё нет тегов.{' '}
        <a
          href={`/groups/${groupId}/settings`}
          target="_blank"
          rel="noreferrer"
          className="underline hover:text-foreground transition-colors"
        >
          Создать в настройках
        </a>
        .
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {tags.map((tag) => {
        const isSelected = selected.has(tag.id);
        return (
          <button
            key={tag.id}
            type="button"
            onClick={() => toggle(tag.id)}
            disabled={disabled}
            aria-pressed={isSelected}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border text-sm',
              'transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
              isSelected
                ? 'border-foreground/40 bg-foreground/5 text-foreground'
                : 'border-foreground/15 bg-canvas text-foreground/70 hover:border-foreground/30',
            )}
            // Цвет тега всегда виден через слева-точку — независимо от
            // selected-состояния. Так юзер сразу опознаёт «свой» тег.
            style={
              isSelected
                ? { borderColor: tag.color ?? undefined }
                : undefined
            }
          >
            <span
              className="size-2 rounded-sm shrink-0"
              style={{
                backgroundColor:
                  tag.color ?? 'hsl(var(--foreground) / 0.4)',
              }}
              aria-hidden
            />
            <span className="font-mono text-[11px] uppercase tracking-[0.1em]">
              {tag.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Разбивает ISO-дедлайн на пары для нативных date+time инпутов. */
function splitDeadline(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

/**
 * Собирает ISO-дедлайн из пары date+time.
 * - Если ничего не указано → null (бэк примет null = «без дедлайна»).
 * - Если есть только дата без времени → конец дня (23:59) в локальной зоне.
 * - Время без даты считаем некорректным вводом → null (валидаторов на это не ставим
 *   — UX'ом подразумевается что юзер сначала ставит дату).
 */
function combineDeadline(
  date: string | undefined,
  time: string | undefined,
): string | null {
  if (!date) return null;
  const t = time && time.length > 0 ? time : '23:59';
  // Локальная зона: new Date('2026-05-15T18:00') интерпретируется как локальное время,
  // .toISOString() сконвертирует в UTC — это то что нужно бэку (TIMESTAMPTZ).
  const dt = new Date(`${date}T${t}`);
  if (isNaN(dt.getTime())) return null;
  return dt.toISOString();
}
