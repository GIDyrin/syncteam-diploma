'use client';

import { Calendar, CalendarPlus, MessageSquare, Paperclip, Pencil } from 'lucide-react';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatRelativeTime, formatAbsoluteTime } from '@/lib/format-time';
import {
  formatDeadline,
  isOverdue,
  priorityMeta,
} from '@/lib/workflow';
import type { GroupMemberOut, TaskOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: TaskOut | null;
  members: GroupMemberOut[];
  /** Можно ли редактировать (автор задачи или owner группы). */
  canModify: boolean;
  /** Колбэки на переход в другие диалоги. */
  onOpenComments: () => void;
  onOpenAttachments: () => void;
  onOpenEdit: () => void;
  /** Открыть форму «преобразовать задачу в событие» (прецедент A8). */
  onConvertToEvent: () => void;
}

/**
 * Диалог просмотра задачи. Read-only, без формовых полей —
 * красиво вёрстанная типографика, как «карточка-паспорт» задачи.
 *
 * Внизу две кнопки — открыть обсуждение или перейти к редактированию.
 * При закрытии вызывает onOpenChange(false), как обычный модал.
 */
export function TaskDetailsDialog({
  open,
  onOpenChange,
  task,
  members,
  canModify,
  onOpenComments,
  onOpenAttachments,
  onOpenEdit,
  onConvertToEvent,
}: Props) {
  if (!task) return null;

  const memberById = new Map(members.map((m) => [m.user.id, m.user]));
  const author = memberById.get(task.author_id);
  const assignees = task.assignee_ids
    .map((id) => memberById.get(id))
    .filter((u): u is NonNullable<typeof u> => u != null);

  const priority = priorityMeta(task.priority);
  const deadline = formatDeadline(task.deadline);
  const overdue = isOverdue(task.deadline);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100vh-6rem)] overflow-y-auto">
        <DialogHeader>
          {/* Маленькая верхняя строка-метка как в форме */}
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground mb-2">
            <span className="size-1 bg-[hsl(var(--terracotta))]" />
            <span>Задача</span>
            {task.status && (
              <>
                <span aria-hidden>·</span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="size-2 rounded-sm shrink-0"
                    style={{
                      backgroundColor:
                        task.status.color ??
                        'hsl(var(--foreground) / 0.4)',
                    }}
                    aria-hidden
                  />
                  {task.status.name}
                </span>
              </>
            )}
          </div>

          <DialogTitle className="!text-[1.7rem] sm:!text-[2rem] leading-[1.15] pr-8 break-words">
            {task.title}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-7">
          {/* Описание / без описания */}
          {task.description ? (
            <div className="text-[0.95rem] leading-relaxed text-foreground/90 whitespace-pre-wrap break-words">
              {task.description}
            </div>
          ) : (
            <p className="text-sm italic text-muted-foreground">
              Без описания.
            </p>
          )}

          <div className="hairline" />

          {/* Метаданные — двухколоночная сетка */}
          <dl className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-x-6 gap-y-4 text-sm">
            {/* Priority */}
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
              Приоритет
            </dt>
            <dd>
              <Badge variant={priority.variant}>{priority.label}</Badge>
            </dd>

            {/* Deadline */}
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
              Дедлайн
            </dt>
            <dd>
              {deadline ? (
                <div
                  className={cn(
                    'inline-flex items-center gap-1.5 font-mono tabular-nums text-sm',
                    overdue ? 'text-destructive' : 'text-foreground',
                  )}
                  title={overdue ? 'Дедлайн просрочен' : undefined}
                >
                  <Calendar className="size-3.5" />
                  {deadline}
                </div>
              ) : (
                <span className="italic text-muted-foreground">
                  не указан
                </span>
              )}
            </dd>

            {/* Author */}
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
              Автор
            </dt>
            <dd>
              {author ? (
                <div className="inline-flex items-center gap-2.5">
                  <Avatar user={author} size="sm" />
                  <span className="font-medium text-foreground">
                    {author.name ?? author.login}
                  </span>
                </div>
              ) : (
                <span className="italic text-muted-foreground">
                  Бывший участник
                </span>
              )}
            </dd>

            {/* Assignees */}
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
              Исполнители
            </dt>
            <dd>
              {assignees.length === 0 ? (
                <span className="italic text-muted-foreground">
                  не назначены
                </span>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {assignees.map((u) => (
                    <li
                      key={u.id}
                      className="inline-flex items-center gap-2 px-2 py-1 rounded-sm border border-foreground/15 bg-canvas"
                    >
                      <Avatar user={u} size="sm" />
                      <span className="text-sm font-medium text-foreground">
                        {u.name ?? u.login}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>

            {/* Tags */}
            {task.tags.length > 0 && (
              <>
                <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
                  Теги
                </dt>
                <dd>
                  <ul className="flex flex-wrap gap-1.5">
                    {task.tags.map((tag) => (
                      <li
                        key={tag.id}
                        className="font-mono text-[11px] uppercase tracking-[0.1em] px-2 py-0.5 rounded-sm border"
                        style={{
                          borderColor: tag.color
                            ? `${tag.color}55`
                            : 'hsl(var(--foreground) / 0.2)',
                          color: tag.color ?? undefined,
                        }}
                      >
                        {tag.name}
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            )}

            {/* Created — secondary, мелкое */}
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
              Создана
            </dt>
            <dd>
              <time
                dateTime={task.created_at}
                title={formatAbsoluteTime(task.created_at)}
                className="text-sm text-muted-foreground"
              >
                {formatRelativeTime(task.created_at)}
              </time>
              {task.updated_at !== task.created_at && (
                <>
                  <span className="mx-2 text-muted-foreground/50">
                    ·
                  </span>
                  <span className="text-sm text-muted-foreground">
                    обновлена{' '}
                    <time
                      dateTime={task.updated_at}
                      title={formatAbsoluteTime(task.updated_at)}
                    >
                      {formatRelativeTime(task.updated_at)}
                    </time>
                  </span>
                </>
              )}
            </dd>
          </dl>

          <div className="double-rule" />

          {/* Footer с действиями */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={onOpenComments}
              className="gap-1.5"
            >
              <MessageSquare className="size-4" />
              Обсуждение
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onOpenAttachments}
              className="gap-1.5"
            >
              <Paperclip className="size-4" />
              Файлы
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onConvertToEvent}
              className="gap-1.5"
              title="Создать событие календаря на основе этой задачи"
            >
              <CalendarPlus className="size-4" />
              В событие
            </Button>
            {canModify && (
              <Button
                type="button"
                variant="terracotta"
                onClick={onOpenEdit}
                className="gap-1.5"
              >
                <Pencil className="size-4" />
                Редактировать
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
