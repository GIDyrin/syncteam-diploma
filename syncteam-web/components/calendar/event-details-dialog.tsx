'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  Check,
  Clock,
  HelpCircle,
  Loader2,
  MapPin,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { deleteEvent, setRsvp } from '@/lib/api/events';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';
import {
  formatDuration,
  formatEventTimeRange,
  rsvpBadgeVariant,
  rsvpLabel,
} from '@/lib/calendar';
import type { EventOut, GroupMemberOut, RsvpStatus } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: EventOut | null;
  members: GroupMemberOut[];
  /** Owner группы — может редактировать/удалять любые события. */
  isGroupOwner: boolean;
  onOpenEdit: () => void;
  /**
   * Колбэк наверх для случаев, когда событие обновилось «изнутри» диалога —
   * сейчас это только RSVP-ответ. Парент держит состояние `viewingEvent`
   * как снапшот, и без этого колбэка после смены RSVP'а на сервере UI
   * остался бы залипшим в старом состоянии (бага). Передаём свежий
   * EventOut из ответа `setRsvp`, парент делает `setViewingEvent(updated)`.
   */
  onEventUpdated?: (event: EventOut) => void;
}

/**
 * Просмотр события в read-only стиле + RSVP-панель.
 *
 * RSVP видит только тот, кого пригласили (и автоматически — creator,
 * хотя бэк не создаёт ему invitation, он же создатель = идёт по умолчанию).
 *
 * Edit/Delete видны только creator'у или owner'у группы.
 */
export function EventDetailsDialog({
  open,
  onOpenChange,
  event,
  members,
  isGroupOwner,
  onOpenEdit,
  onEventUpdated,
}: Props) {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((s) => s.user?.id);

  const rsvpMutation = useMutation({
    mutationFn: (status: RsvpStatus) => setRsvp(event!.id, status),
    onSuccess: (updatedEvent) => {
      // Кэш списка инвалидируем — следующая загрузка возьмёт свежие данные.
      queryClient.invalidateQueries({
        queryKey: ['events', updatedEvent.group_id],
      });
      // Поднимаем свежий event парент-у — он держит снапшот в стейте,
      // без этого UI остался бы в предыдущем состоянии.
      onEventUpdated?.(updatedEvent);
      toast.success('Ответ сохранён.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteEvent(event!.id),
    onSuccess: () => {
      if (event) {
        queryClient.invalidateQueries({
          queryKey: ['events', event.group_id],
        });
      }
      toast.success('Событие удалено.');
      onOpenChange(false);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  if (!event) return null;

  const memberById = new Map(members.map((m) => [m.user.id, m.user]));
  const creator = memberById.get(event.creator_id);
  const isCreator = event.creator_id === currentUserId;
  const canModify = isCreator || isGroupOwner;

  // Текущий пользователь среди приглашённых?
  const myInvitation = event.invitations.find(
    (inv) => inv.user_id === currentUserId,
  );
  // Creator всегда «accepted» — даже если у него нет invitation-записи в БД
  const myStatus: RsvpStatus = isCreator
    ? 'accepted'
    : myInvitation?.response_status ?? 'pending';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[calc(100vh-6rem)] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground mb-2">
            <span className="size-1 bg-[hsl(var(--terracotta))]" />
            <span>Событие</span>
          </div>
          <DialogTitle className="!text-[1.7rem] sm:!text-[2rem] leading-[1.15] pr-8 break-words">
            {event.title}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-7">
          {/* Время + место в одной зоне */}
          <div className="space-y-3 pb-1">
            <div className="flex items-start gap-3">
              <Calendar className="size-4 text-muted-foreground shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="text-foreground">
                  {formatEventTimeRange(event.start_time, event.end_time)}
                </div>
                <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground mt-0.5 flex items-center gap-1.5">
                  <Clock className="size-3" />
                  {formatDuration(event.start_time, event.end_time)}
                </div>
              </div>
            </div>

            {event.location && (
              <div className="flex items-start gap-3">
                <MapPin className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                <div className="text-foreground break-words">
                  {event.location}
                </div>
              </div>
            )}
          </div>

          {event.description && (
            <>
              <div className="hairline" />
              <div className="text-[0.95rem] leading-relaxed text-foreground/90 whitespace-pre-wrap break-words">
                {event.description}
              </div>
            </>
          )}

          <div className="hairline" />

          {/* Метаданные */}
          <dl className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-x-6 gap-y-4 text-sm">
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
              Создатель
            </dt>
            <dd>
              {creator ? (
                <div className="inline-flex items-center gap-2.5">
                  <Avatar user={creator} size="sm" />
                  <span className="font-medium text-foreground">
                    {creator.name ?? creator.login}
                  </span>
                </div>
              ) : (
                <span className="italic text-muted-foreground">
                  Бывший участник
                </span>
              )}
            </dd>

            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:pt-1">
              Участники
            </dt>
            <dd>
              <InviteeList
                event={event}
                memberById={memberById}
                isCreatorAccepted={true}
              />
            </dd>
          </dl>

          {/* RSVP блок — для приглашённых и creator'а */}
          {(myInvitation != null || isCreator) && !canModify && (
            <>
              <div className="double-rule" />
              <RsvpControls
                myStatus={myStatus}
                isPending={rsvpMutation.isPending}
                onChange={(status) => rsvpMutation.mutate(status)}
              />
            </>
          )}

          <div className="double-rule" />

          {/* Footer: edit/delete для creator/owner */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-1">
            <div className="flex flex-col-reverse sm:flex-row gap-2">
              {canModify && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Удалить событие «${event.title}»?`,
                      )
                    ) {
                      deleteMutation.mutate();
                    }
                  }}
                  disabled={deleteMutation.isPending}
                  className="text-muted-foreground hover:text-destructive hover:border-destructive/50 gap-1.5"
                >
                  {deleteMutation.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="size-3.5" />
                  )}
                  Удалить
                </Button>
              )}
            </div>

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

function InviteeList({
  event,
  memberById,
  isCreatorAccepted,
}: {
  event: EventOut;
  memberById: Map<string, GroupMemberOut['user']>;
  isCreatorAccepted: boolean;
}) {
  // Собираем единый список: creator (с accepted) + все invitations
  const rows: Array<{
    userId: string;
    user: GroupMemberOut['user'] | null;
    status: RsvpStatus;
    isCreator: boolean;
  }> = [];

  if (isCreatorAccepted) {
    rows.push({
      userId: event.creator_id,
      user: memberById.get(event.creator_id) ?? null,
      status: 'accepted',
      isCreator: true,
    });
  }
  for (const inv of event.invitations) {
    rows.push({
      userId: inv.user_id,
      user: memberById.get(inv.user_id) ?? null,
      status: inv.response_status,
      isCreator: false,
    });
  }

  if (rows.length === 0) {
    return (
      <span className="italic text-muted-foreground">
        Только создатель.
      </span>
    );
  }

  return (
    <ul className="space-y-2">
      {rows.map((row) => {
        const fallback = row.user ?? {
          id: row.userId,
          login: '?',
          name: 'Бывший участник',
          avatar_url: null,
        };
        return (
          <li
            key={row.userId}
            className="flex items-center gap-2.5"
          >
            <Avatar user={fallback} size="sm" />
            <span className="text-sm font-medium text-foreground flex-1 min-w-0 truncate">
              {row.user?.name ?? row.user?.login ?? 'Бывший участник'}
              {row.isCreator && (
                <span className="ml-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  · создатель
                </span>
              )}
            </span>
            <Badge variant={rsvpBadgeVariant(row.status)}>
              {rsvpLabel(row.status)}
            </Badge>
          </li>
        );
      })}
    </ul>
  );
}

function RsvpControls({
  myStatus,
  isPending,
  onChange,
}: {
  myStatus: RsvpStatus;
  isPending: boolean;
  onChange: (status: RsvpStatus) => void;
}) {
  const options: Array<{
    value: RsvpStatus;
    label: string;
    icon: typeof Check;
  }> = [
    { value: 'accepted', label: 'Иду', icon: Check },
    { value: 'maybe', label: 'Возможно', icon: HelpCircle },
    { value: 'declined', label: 'Не иду', icon: X },
  ];

  return (
    <section aria-labelledby="rsvp-heading" className="space-y-3">
      <h3
        id="rsvp-heading"
        className="font-mono text-xs uppercase tracking-[0.18em] text-foreground/70"
      >
        Ваш ответ
      </h3>
      <div className="grid grid-cols-3 gap-2">
        {options.map((opt) => {
          const Icon = opt.icon;
          const isActive = myStatus === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              disabled={isPending}
              aria-pressed={isActive}
              className={cn(
                'flex items-center justify-center gap-1.5',
                'px-3 py-2 rounded-sm border text-sm font-medium',
                'transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                isActive
                  ? 'border-[hsl(var(--terracotta))] bg-[hsl(var(--terracotta))]/8 text-foreground'
                  : 'border-foreground/15 bg-canvas text-foreground/85 hover:border-foreground/40',
              )}
            >
              <Icon className="size-3.5" />
              {opt.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
