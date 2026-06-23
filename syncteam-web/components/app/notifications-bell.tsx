'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Calendar,
  CalendarPlus,
  Check,
  CheckCheck,
  CheckSquare,
  Crown,
  Loader2,
  Mail,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  deleteNotification,
  getUnreadCount,
  listNotifications,
  markAllRead,
  markRead,
} from '@/lib/api/notifications';
import { listMyGroups } from '@/lib/api/groups';
import { extractErrorMessage } from '@/lib/api/client';
import { formatRelativeTime, formatAbsoluteTime } from '@/lib/format-time';
import type { GroupOut, NotificationOut, NotificationType } from '@/lib/types/api';
import { cn } from '@/lib/utils';

/**
 * Кнопка-колокольчик в шапке.
 */
export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const router = useRouter();

  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: getUnreadCount,
    // SSE сам апдейтит этот кеш в реальном времени; периодический refetch
    // работает как fallback если SSE на минуту-другую отвалится.
    refetchInterval: 60_000,
  });

  // Список запрашиваем только когда панель открыта — экономим запросы
  // на старте + если юзер так и не открыл dropdown.
  const listQuery = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => listNotifications({ limit: 30 }),
    enabled: open,
  });

  // Группы юзера — нужны чтобы показать «к какой группе относится это
  // уведомление». На dashboard'е они уже грузятся, тут чаще hit в кэш.
  // staleTime повыше — список групп меняется редко.
  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: listMyGroups,
    enabled: open,
    staleTime: 60_000,
  });
  const groupById = useMemo(() => {
    const m = new Map<string, GroupOut>();
    for (const g of groupsQuery.data ?? []) m.set(g.id, g);
    return m;
  }, [groupsQuery.data]);

  // Закрытие на клик вне / Escape
  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markRead(id),
    onMutate: async (id) => {
      // Оптимистично: помечаем в локальном кеше до ответа сервера
      queryClient.setQueryData<NotificationOut[]>(
        ['notifications', 'list'],
        (prev) =>
          prev?.map((n) => (n.id === id ? { ...n, read: true } : n)) ?? prev,
      );
      queryClient.setQueryData<{ unread: number }>(
        ['notifications', 'unread-count'],
        (prev) =>
          prev ? { unread: Math.max(0, prev.unread - 1) } : prev,
      );
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const markAllMutation = useMutation({
    mutationFn: markAllRead,
    onSuccess: () => {
      queryClient.setQueryData<NotificationOut[]>(
        ['notifications', 'list'],
        (prev) => prev?.map((n) => ({ ...n, read: true })) ?? prev,
      );
      queryClient.setQueryData(['notifications', 'unread-count'], {
        unread: 0,
      });
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteNotification(id),
    onMutate: async (id) => {
      queryClient.setQueryData<NotificationOut[]>(
        ['notifications', 'list'],
        (prev) => prev?.filter((n) => n.id !== id) ?? prev,
      );
    },
    onSuccess: () => {
      // Счётчик мог измениться (если удалили непрочитанное) —
      // подтянем актуальное значение
      queryClient.invalidateQueries({
        queryKey: ['notifications', 'unread-count'],
      });
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const unreadCount = unreadQuery.data?.unread ?? 0;
  const notifications = listQuery.data ?? [];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Уведомления${unreadCount > 0 ? ` (${unreadCount} новых)` : ''}`}
        aria-expanded={open}
        className="
          relative inline-flex items-center justify-center size-9 rounded-sm
          text-muted-foreground hover:text-foreground hover:bg-foreground/5
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas
          transition-colors
        "
      >
        <Bell className="size-4" />
        {unreadCount > 0 && (
          <span
            className="
              absolute -top-0.5 -right-0.5
              inline-flex items-center justify-center
              min-w-4 h-4 px-1 rounded-sm
              bg-[hsl(var(--terracotta))] text-white
              font-mono text-[10px] font-semibold tabular-nums leading-none
            "
            aria-hidden
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Уведомления"
          className="
            absolute right-0 top-full mt-2 z-50
            w-[22rem] max-w-[calc(100vw-2rem)]
            bg-canvas border border-foreground/15 shadow-xl rounded-sm
            overflow-hidden
            animate-in fade-in-0 zoom-in-95 duration-100
          "
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-foreground/10">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-foreground/80">
              Уведомления
            </h3>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllMutation.mutate()}
                disabled={markAllMutation.isPending}
                className="
                  inline-flex items-center gap-1
                  font-mono text-[10px] uppercase tracking-[0.14em]
                  text-muted-foreground hover:text-foreground
                  transition-colors
                "
              >
                {markAllMutation.isPending ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <CheckCheck className="size-3" />
                )}
                Прочитать всё
              </button>
            )}
          </div>

          {/* Body */}
          <div className="max-h-[28rem] overflow-y-auto">
            {listQuery.isLoading ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                Загрузка…
              </div>
            ) : listQuery.isError ? (
              <div className="p-4 text-sm text-destructive">
                {extractErrorMessage(listQuery.error)}
              </div>
            ) : notifications.length === 0 ? (
              <div className="p-10 text-center">
                <Bell className="size-5 mx-auto text-muted-foreground/40 mb-3" />
                <p className="text-sm text-muted-foreground">
                  Уведомлений пока нет.
                </p>
              </div>
            ) : (
              <ol className="divide-y divide-foreground/8">
                {notifications.map((n) => (
                  <NotificationItem
                    key={n.id}
                    notification={n}
                    group={
                      typeof n.data?.group_id === 'string'
                        ? groupById.get(n.data.group_id) ?? null
                        : null
                    }
                    onActivate={() => {
                      const href = notificationToHref(n);
                      if (!n.read) markReadMutation.mutate(n.id);
                      setOpen(false);
                      if (href) router.push(href);
                    }}
                    onMarkRead={() => markReadMutation.mutate(n.id)}
                    onDelete={() => deleteMutation.mutate(n.id)}
                  />
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function NotificationItem({
  notification: n,
  group,
  onActivate,
  onMarkRead,
  onDelete,
}: {
  notification: NotificationOut;
  group: GroupOut | null;
  onActivate: () => void;
  onMarkRead: () => void;
  onDelete: () => void;
}) {
  const Icon = iconForType(n.type);
  const href = notificationToHref(n);
  const isActionable = !!href;

  function handleKey(e: React.KeyboardEvent) {
    // Сама строка — div, не button (внутри лежат кнопки действий, и
    // вложенные button-ы невалидны). Делаем role=button + ручная обработка
    // Enter/Space.
    if (!isActionable) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onActivate();
    }
  }

  function handleClick(e: React.MouseEvent) {
    if (!isActionable) return;
    // Если клик пришёл из зоны действий (галочка/корзина) — не открываем
    const target = e.target as HTMLElement;
    if (target.closest('[data-notif-action]')) return;
    onActivate();
  }

  return (
    <li
      role={isActionable ? 'button' : undefined}
      tabIndex={isActionable ? 0 : undefined}
      onClick={handleClick}
      onKeyDown={handleKey}
      aria-label={isActionable ? `Открыть: ${n.title}` : undefined}
      className={cn(
        'group/notif relative flex gap-3 px-4 py-3',
        'transition-colors',
        isActionable &&
          'cursor-pointer hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        !n.read && 'bg-[hsl(var(--terracotta))]/4',
        !n.read && isActionable && 'hover:bg-[hsl(var(--terracotta))]/8',
      )}
    >
      {/* Маркер непрочитанного / иконка типа.
          Иконка вместо точки даёт быстрое визуальное распознавание
          (приглашение / задача / RSVP) — особенно важно когда титул
          обрезается. Точку показываем сверху-справа на иконке. */}
      <div className="shrink-0 pt-0.5 relative">
        <span
          className={cn(
            'inline-flex size-7 items-center justify-center rounded-sm',
            n.read
              ? 'bg-foreground/5 text-muted-foreground'
              : 'bg-[hsl(var(--terracotta))]/10 text-[hsl(var(--terracotta-ink))]',
          )}
          aria-hidden
        >
          <Icon className="size-3.5" />
        </span>
        {!n.read && (
          <span
            className="absolute -top-0.5 -right-0.5 block size-2 rounded-full bg-[hsl(var(--terracotta))] ring-2 ring-canvas"
            aria-hidden
          />
        )}
      </div>

      <div className="flex-1 min-w-0">
        {/* Кикер с группой — даёт контекст «к чему это относится».
            Если группы не нашли в кэше (юзер вышел / нет доступа), просто
            не рендерим кикер — title и body всё ещё информативны. */}
        {group && (
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground mb-0.5 truncate">
            {group.name}
          </div>
        )}
        <div className="flex items-start justify-between gap-2 mb-0.5">
          <p
            className={cn(
              'text-sm leading-snug',
              n.read ? 'text-foreground/85' : 'font-medium text-foreground',
            )}
          >
            {n.title}
          </p>
        </div>
        {n.body && (
          <p className="text-xs leading-relaxed text-muted-foreground line-clamp-3 mb-1.5">
            {n.body}
          </p>
        )}
        <time
          dateTime={n.created_at}
          title={formatAbsoluteTime(n.created_at)}
          className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground"
        >
          {formatRelativeTime(n.created_at)}
        </time>
      </div>

      {/* Действия — появляются на hover. data-notif-action нужен чтобы
          клик по этим кнопкам не триггерил основной activate-handler. */}
      <div className="shrink-0 flex items-start gap-0.5 opacity-0 group-hover/notif:opacity-100 focus-within:opacity-100 transition-opacity">
        {!n.read && (
          <button
            type="button"
            data-notif-action
            onClick={(e) => {
              e.stopPropagation();
              onMarkRead();
            }}
            aria-label="Пометить прочитанным"
            title="Пометить прочитанным"
            className="
              size-6 inline-flex items-center justify-center rounded-sm
              text-muted-foreground hover:text-foreground hover:bg-foreground/10
              transition-colors
            "
          >
            <Check className="size-3.5" />
          </button>
        )}
        <button
          type="button"
          data-notif-action
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          aria-label="Удалить"
          title="Удалить"
          className="
            size-6 inline-flex items-center justify-center rounded-sm
            text-muted-foreground hover:text-destructive hover:bg-destructive/8
            transition-colors
          "
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </li>
  );
}

// ===== Helpers =====

/**
 * Куда вести по клику на уведомление.
 *
 * Возвращаем null если уведомление информационное и идти некуда
 * (`task.deleted`, `event.deleted` — открывать удалённое нечего).
 *
 * Завязываемся на поля в `notification.data`, которые кладёт бэкенд
 * (см. `services/notification_service/app/events/handlers.py` —
 * там видно ровно какие ключи приходят для каждого type).
 *
 * Глубокая ссылка → парсится на странице группы и открывает нужный
 * диалог (см. tasks-board.tsx и calendar-panel.tsx). После открытия
 * параметр чистится из URL.
 */
function notificationToHref(n: NotificationOut): string | null {
  const data = n.data ?? {};
  const groupId =
    typeof data.group_id === 'string' ? data.group_id : null;
  const taskId = typeof data.task_id === 'string' ? data.task_id : null;
  const eventId = typeof data.event_id === 'string' ? data.event_id : null;
  const token = typeof data.token === 'string' ? data.token : null;

  switch (n.type) {
    case 'task.created':
    case 'task.status_changed':
      if (groupId && taskId) {
        return `/groups/${groupId}?tab=tasks&task=${taskId}`;
      }
      return groupId ? `/groups/${groupId}?tab=tasks` : null;

    case 'event.invited':
    case 'event.rsvp_changed':
      if (groupId && eventId) {
        return `/groups/${groupId}?tab=calendar&event=${eventId}`;
      }
      return groupId ? `/groups/${groupId}?tab=calendar` : null;

    case 'group.member_added':
    case 'group.ownership_transferred':
      return groupId ? `/groups/${groupId}` : null;

    case 'invitation.created':
      // Страница принятия лежит на /invitations/{token} — она публичная,
      // но если юзер залогинен, accept/decline идут через api с его JWT.
      // Если token по какой-то причине не пришёл (старое уведомление до
      // патча) — fallback на группу, чтобы клик хоть куда-то вёл.
      if (token) return `/invitations/${token}`;
      return groupId ? `/groups/${groupId}` : null;

    // task.deleted, event.deleted — некуда вести
    default:
      return null;
  }
}

/** Иконка по типу — даёт быстрое визуальное распознавание в списке. */
function iconForType(type: NotificationType) {
  switch (type) {
    case 'task.created':
      return CheckSquare;
    case 'task.status_changed':
      return CheckSquare;
    case 'task.deleted':
      return X;
    case 'event.invited':
      return CalendarPlus;
    case 'event.rsvp_changed':
      return Calendar;
    case 'event.deleted':
      return X;
    case 'group.member_added':
      return UserPlus;
    case 'group.ownership_transferred':
      return Crown;
    case 'invitation.created':
      // Mail — намеренно отличается от UserPlus (group.member_added):
      // это всё-таки приглашение, ещё не вступление. Юзер видит «письмо»
      // и понимает «надо принять решение», а UserPlus — это «уже свершилось».
      return Mail;
    default:
      return Bell;
  }
}
