'use client';

import { useState, useRef, KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  addComment,
  deleteComment,
  listComments,
} from '@/lib/api/comments';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/format-time';
import type { CommentOut, GroupMemberOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  taskId: string;
  /** Members группы — нужны чтобы отрендерить аватар автора по author_id */
  members: GroupMemberOut[];
  /** Owner группы — может удалить любой комментарий, не только свой */
  isGroupOwner: boolean;
}

const MAX_BODY = 10_000;

/**
 * Панель комментариев под формой задачи.
 *
 * Бэк отдаёт `author_id` без подтянутого профиля, поэтому имя/аватар
 * мы достаём из переданного списка members. Если author не найден
 * в списке (редкий случай — например, юзер вышел из группы) —
 * показываем плейсхолдер с UUID-fragment'ом.
 */
export function CommentsPanel({ taskId, members, isGroupOwner }: Props) {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const [body, setBody] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const memberById = new Map(members.map((m) => [m.user.id, m.user]));

  const query = useQuery({
    queryKey: ['comments', taskId],
    queryFn: () => listComments(taskId),
  });

  const addMutation = useMutation({
    mutationFn: (text: string) => addComment(taskId, { body: text }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['comments', taskId] });
      // Бейдж комментариев на карточке должен обновиться. Не знаем
      // groupId здесь, поэтому инвалидируем по предикату.
      queryClient.invalidateQueries({
        predicate: (q) =>
          Array.isArray(q.queryKey) &&
          q.queryKey[0] === 'tasks' &&
          q.queryKey[q.queryKey.length - 1] === 'counters',
      });
      setBody('');
      // Возвращаем фокус в textarea — удобно для серии комментариев
      textareaRef.current?.focus();
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (commentId: string) => deleteComment(taskId, commentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['comments', taskId] });
      queryClient.invalidateQueries({
        predicate: (q) =>
          Array.isArray(q.queryKey) &&
          q.queryKey[0] === 'tasks' &&
          q.queryKey[q.queryKey.length - 1] === 'counters',
      });
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  function submitComment() {
    const trimmed = body.trim();
    if (trimmed.length === 0) return;
    if (trimmed.length > MAX_BODY) {
      toast.error(`Не длиннее ${MAX_BODY.toLocaleString('ru-RU')} символов`);
      return;
    }
    addMutation.mutate(trimmed);
  }

  /**
   * Cmd/Ctrl+Enter — быстрая отправка. Это стандартный паттерн в
   * чатах/мессенджерах: Enter ставит перенос строки, Cmd+Enter отправляет.
   */
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      submitComment();
    }
  }

  return (
    <section aria-labelledby="comments-heading" className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h3
          id="comments-heading"
          className="font-mono text-xs uppercase tracking-[0.18em] text-foreground/70"
        >
          Обсуждение
        </h3>
        {query.data && (
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground tabular-nums">
            {query.data.length}
          </span>
        )}
      </div>

      {/* Список комментариев */}
      <CommentsList
        query={query}
        memberById={memberById}
        currentUserId={currentUserId}
        isGroupOwner={isGroupOwner}
        onDelete={(id) => deleteMutation.mutate(id)}
        deletingId={
          deleteMutation.isPending ? deleteMutation.variables : null
        }
      />

      {/* Форма добавления — закреплена снизу панели */}
      <div className="border-t border-foreground/10 pt-4 space-y-2">
        <Textarea
          ref={textareaRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={onKeyDown}
          rows={3}
          autoGrow
          maxHeight={240}
          placeholder="Оставить комментарий…"
          disabled={addMutation.isPending}
          aria-label="Текст комментария"
          maxLength={MAX_BODY}
        />
        <div className="flex items-center justify-between gap-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground/80">
            <kbd className="px-1 py-0.5 rounded-sm border border-foreground/20 bg-foreground/5 normal-case tracking-normal">
              ⌘/Ctrl
            </kbd>{' '}
            +{' '}
            <kbd className="px-1 py-0.5 rounded-sm border border-foreground/20 bg-foreground/5 normal-case tracking-normal">
              Enter
            </kbd>{' '}
            — отправить
          </p>
          <Button
            type="button"
            variant="terracotta"
            size="sm"
            onClick={submitComment}
            disabled={
              addMutation.isPending || body.trim().length === 0
            }
            className="gap-1.5"
          >
            {addMutation.isPending ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Отправка
              </>
            ) : (
              <>
                <Send className="size-3.5" />
                Отправить
              </>
            )}
          </Button>
        </div>
      </div>
    </section>
  );
}

interface ListProps {
  query: ReturnType<typeof useQuery<CommentOut[]>>;
  memberById: Map<string, GroupMemberOut['user']>;
  currentUserId: string | undefined;
  isGroupOwner: boolean;
  onDelete: (commentId: string) => void;
  deletingId: string | null | undefined;
}

function CommentsList({
  query,
  memberById,
  currentUserId,
  isGroupOwner,
  onDelete,
  deletingId,
}: ListProps) {
  if (query.isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="size-8 shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-3 text-sm text-destructive">
        {extractErrorMessage(query.error)}
      </div>
    );
  }

  const comments = query.data ?? [];

  if (comments.length === 0) {
    return (
      <p className="text-sm text-muted-foreground italic py-4 text-center border border-dashed border-foreground/15 rounded-sm">
        Пока нет комментариев. Будьте первым.
      </p>
    );
  }

  return (
    <ol className="space-y-4">
      {comments.map((c) => {
        const author = memberById.get(c.author_id);
        const isOwn = c.author_id === currentUserId;
        const canDelete = isOwn || isGroupOwner;
        const isDeleting = deletingId === c.id;

        // fallback-плейсхолдер если автор больше не в группе
        const fallbackUser = author ?? {
          id: c.author_id,
          login: '?',
          name: 'Бывший участник',
          avatar_url: null,
        };

        return (
          <li
            key={c.id}
            className={cn(
              'flex gap-3 group/comment',
              isDeleting && 'opacity-50 pointer-events-none',
            )}
          >
            <Avatar user={fallbackUser} size="sm" />

            <div className="flex-1 min-w-0">
              <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5 mb-1">
                <span className="text-sm font-medium text-foreground">
                  {author?.name ?? author?.login ?? 'Бывший участник'}
                </span>
                <time
                  dateTime={c.created_at}
                  title={formatAbsoluteTime(c.created_at)}
                  className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground"
                >
                  {formatRelativeTime(c.created_at)}
                </time>
                {isOwn && (
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground/60">
                    вы
                  </span>
                )}
              </div>

              <p
                className="
                  text-sm leading-relaxed text-foreground/90
                  whitespace-pre-wrap break-words
                "
              >
                {c.body}
              </p>
            </div>

            {canDelete && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Удалить комментарий?'))
                    onDelete(c.id);
                }}
                disabled={isDeleting}
                aria-label="Удалить комментарий"
                title="Удалить"
                className="
                  shrink-0 size-7 inline-flex items-center justify-center rounded-sm
                  text-muted-foreground/40 hover:text-destructive hover:bg-destructive/8
                  opacity-0 group-hover/comment:opacity-100 focus:opacity-100
                  transition-all
                "
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
