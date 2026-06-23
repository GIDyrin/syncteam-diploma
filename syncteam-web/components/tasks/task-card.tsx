'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  ChevronDown,
  MessageSquare,
  MoreVertical,
  Paperclip,
  Pencil,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { changeTaskStatus, deleteTask } from '@/lib/api/tasks';
import { extractErrorMessage } from '@/lib/api/client';
import {
  allowedNextStatuses,
  formatDeadline,
  isOverdue,
  priorityMeta,
} from '@/lib/workflow';
import type {
  GroupMemberOut,
  TaskOut,
  WorkflowOut,
} from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  task: TaskOut;
  workflow: WorkflowOut;
  members: GroupMemberOut[];
  /** Автор задачи или owner группы — может редактировать и удалять. */
  canModify: boolean;
  /**
   * Счётчики комментариев и вложений из батч-запроса
   * GET /api/v1/tasks/counters. Undefined = ещё не загрузились
   * (сначала рисуем без бейджей, потом обновляем).
   */
  counts?: { comments_count?: number; attachments_count?: number };
  /** Открыть детальный просмотр (read-only). По умолчанию срабатывает по клику. */
  onView: (task: TaskOut) => void;
  /** Открыть отдельный диалог обсуждения. */
  onComments: (task: TaskOut) => void;
  /** Открыть отдельный диалог прикреплённых файлов. */
  onAttach: (task: TaskOut) => void;
  /** Открыть форму редактирования напрямую (быстрый путь из меню). */
  onEdit: (task: TaskOut) => void;
}

/**
 * Карточка задачи в колонке Kanban.
 *
 * Кликабельна целиком — открывает детальный просмотр (TaskDetailsDialog).
 * Из просмотра пользователь решает что дальше: редактировать или открыть
 * обсуждение. Меню «трёх точек» на карточке даёт быстрый доступ к тем
 * же действиям без захода в просмотр.
 */
export function TaskCard({
  task,
  workflow,
  members,
  canModify,
  counts,
  onView,
  onComments,
  onAttach,
  onEdit,
}: Props) {
  const queryClient = useQueryClient();
  const priority = priorityMeta(task.priority);
  const deadline = formatDeadline(task.deadline);
  const overdue = isOverdue(task.deadline);

  // Безопасное чтение: если счётчиков ещё нет, или у задачи нет
  // комментариев/файлов, бэк не присылает её в ответе → 0.
  const commentsCount = counts?.comments_count ?? 0;
  const attachmentsCount = counts?.attachments_count ?? 0;

  const memberById = new Map(members.map((m) => [m.user.id, m.user]));
  const assignees = task.assignee_ids
    .map((id) => memberById.get(id))
    .filter((u): u is NonNullable<typeof u> => u != null);

  const nextStatuses = allowedNextStatuses(
    workflow,
    task.status?.id ?? null,
  );

  const statusMutation = useMutation({
    mutationFn: (statusId: string) => changeTaskStatus(task.id, statusId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['tasks', task.group_id],
      });
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteTask(task.id),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['tasks', task.group_id],
      });
      toast.success('Задача удалена.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  /**
   * Клик где угодно на карточке (кроме интерактивных подэлементов) →
   * открыть детальный просмотр. stopPropagation на интерактивах
   * (меню, dropdown'е статуса) изолирует их от карточки.
   */
  function onCardClick(e: React.MouseEvent) {
    // если клик пришёл из interactive-зоны — игнорируем
    const target = e.target as HTMLElement;
    if (target.closest('[data-card-interactive]')) return;
    onView(task);
  }

  function onCardKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      const target = e.target as HTMLElement;
      if (target.closest('[data-card-interactive]')) return;
      e.preventDefault();
      onView(task);
    }
  }

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={onCardClick}
      onKeyDown={onCardKeyDown}
      aria-label={`Задача: ${task.title}`}
      className={cn(
        'group relative bg-canvas border border-foreground/15 rounded-sm p-3.5',
        'cursor-pointer text-left',
        'hover:border-foreground/35 hover:shadow-sm transition-all',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
        statusMutation.isPending && 'opacity-50 pointer-events-none',
      )}
    >
      {/* Top row: priority + actions menu */}
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <Badge variant={priority.variant} className="shrink-0">
          {priority.label}
        </Badge>

        <DropdownMenu>
          <DropdownMenuTrigger
            data-card-interactive
            aria-label="Действия"
            className="
              size-6 inline-flex items-center justify-center rounded-sm shrink-0
              text-muted-foreground/60 hover:text-foreground hover:bg-foreground/5
              opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100
              transition-opacity
            "
          >
            <MoreVertical className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onComments(task)}>
              <MessageSquare className="size-3.5" />
              Обсуждение
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onAttach(task)}>
              <Paperclip className="size-3.5" />
              Файлы
            </DropdownMenuItem>
            {canModify && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => onEdit(task)}>
                  <Pencil className="size-3.5" />
                  Редактировать
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    if (window.confirm(`Удалить задачу «${task.title}»?`))
                      deleteMutation.mutate();
                  }}
                  className="text-destructive focus:text-destructive focus:bg-destructive/8"
                >
                  <Trash2 className="size-3.5" />
                  Удалить
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Title — текст, не отдельная кнопка (вся карточка кликабельна) */}
      <h4 className="font-medium text-[0.95rem] leading-snug text-foreground line-clamp-3 mb-3">
        {task.title}
      </h4>

      {/* Tags */}
      {task.tags.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-3">
          {task.tags.slice(0, 4).map((tag) => (
            <span
              key={tag.id}
              className="font-mono text-[10px] uppercase tracking-[0.1em] px-1.5 py-0.5 rounded-sm border"
              style={{
                borderColor: tag.color
                  ? `${tag.color}55`
                  : 'hsl(var(--foreground) / 0.2)',
                color: tag.color ?? undefined,
              }}
            >
              {tag.name}
            </span>
          ))}
        </div>
      )}

      {/* Footer: deadline + assignees + counters + status switcher */}
      <div className="flex items-center justify-between gap-2 pt-3 border-t border-foreground/8">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          {deadline && (
            <div
              className={cn(
                'flex items-center gap-1 font-mono text-[11px]',
                overdue
                  ? 'text-destructive'
                  : 'text-muted-foreground',
              )}
              title={overdue ? 'Дедлайн просрочен' : 'Дедлайн'}
            >
              <Calendar className="size-3" />
              <span className="tabular-nums">{deadline}</span>
            </div>
          )}

          {/* Counters — рисуем только ненулевые. Нулевые лишь шумят
              интерфейс. Иконки повторяют те, что в действиях карточки —
              визуальная связь между бейджем и кнопкой действия. */}
          {commentsCount > 0 && (
            <div
              className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground"
              title={`${commentsCount} ${pluralize(commentsCount, 'комментарий', 'комментария', 'комментариев')}`}
            >
              <MessageSquare className="size-3" />
              <span className="tabular-nums">{commentsCount}</span>
            </div>
          )}
          {attachmentsCount > 0 && (
            <div
              className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground"
              title={`${attachmentsCount} ${pluralize(attachmentsCount, 'файл', 'файла', 'файлов')}`}
            >
              <Paperclip className="size-3" />
              <span className="tabular-nums">{attachmentsCount}</span>
            </div>
          )}

          {assignees.length > 0 && (
            <div className="flex items-center -space-x-1.5">
              {assignees.slice(0, 4).map((u) => (
                <Avatar
                  key={u.id}
                  user={u}
                  size="sm"
                  className="ring-2 ring-canvas !size-6 text-[10px]"
                />
              ))}
              {assignees.length > 4 && (
                <span
                  className="
                    inline-flex items-center justify-center size-6 rounded-sm
                    border border-foreground/20 bg-foreground/5 ring-2 ring-canvas
                    font-mono text-[10px] text-muted-foreground
                  "
                >
                  +{assignees.length - 4}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Status switcher — только если есть куда перейти */}
        {nextStatuses.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger
              data-card-interactive
              className="
                inline-flex items-center gap-1 px-2 py-1 rounded-sm shrink-0
                font-mono text-[10px] uppercase tracking-[0.1em]
                text-muted-foreground hover:text-foreground hover:bg-foreground/5
                transition-colors
              "
              aria-label="Сменить статус"
            >
              Перевести
              <ChevronDown className="size-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>В статус</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {nextStatuses.map((s) => (
                <DropdownMenuItem
                  key={s.id}
                  onClick={() => statusMutation.mutate(s.id)}
                >
                  <span
                    className="size-2 rounded-sm shrink-0"
                    style={{
                      backgroundColor:
                        s.color ?? 'hsl(var(--foreground) / 0.4)',
                    }}
                    aria-hidden
                  />
                  {s.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </article>
  );
}

function pluralize(
  n: number,
  one: string,
  few: string,
  many: string,
): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}


