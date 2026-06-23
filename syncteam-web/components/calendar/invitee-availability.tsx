'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Loader2 } from 'lucide-react';

import { Avatar } from '@/components/ui/avatar';
import { checkAvailability } from '@/lib/api/events';
import type {
  EventConflict,
  GroupMemberOut,
  UserAvailability,
} from '@/lib/types/api';
import { cn } from '@/lib/utils';

/**
 * Модуль с переиспользуемой «invitee + availability» логикой.
 *
 * Используется и в форме создания события (event-form-dialog), и в форме
 * преобразования задачи в событие (event-from-task-dialog) — раньше
 * последняя не делала availability check вообще, теперь подключается
 * к тому же хуку и компонентам.
 */

// ===== Hook =====

interface UseInviteeAvailabilityArgs {
  /** Открыт ли диалог — иначе query не должен бежать. */
  open: boolean;
  /** ID группы. */
  groupId: string;
  /** Watched-значения формы. На каждое изменение запускается debounced query. */
  startIso: string; // 'YYYY-MM-DDTHH:mm' либо что-то невалидное → query disable
  endIso: string;
  inviteeIds: string[];
  /** Только при редактировании — исключить само событие из проверки. */
  excludeEventId?: string;
}

/**
 * Запрос availability, debounced на 400мс, с правильно построенным
 * queryKey (стабильно отсортированные invitees).
 */
export function useInviteeAvailability({
  open,
  groupId,
  startIso,
  endIso,
  inviteeIds,
  excludeEventId,
}: UseInviteeAvailabilityArgs) {
  const [debouncedKey, setDebouncedKey] = useState({
    start: '',
    end: '',
    invitees: [] as string[],
  });

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(() => {
      setDebouncedKey({
        start: startIso,
        end: endIso,
        invitees: inviteeIds,
      });
    }, 400);
    return () => clearTimeout(handle);
  }, [open, startIso, endIso, inviteeIds]);

  // Парсим в ISO; если получился невалидный Date или end <= start —
  // query не запустится.
  const { fromIso, toIso, windowValid } = useMemo(() => {
    const startDate = new Date(debouncedKey.start);
    const endDate = new Date(debouncedKey.end);
    const valid =
      !isNaN(startDate.getTime()) &&
      !isNaN(endDate.getTime()) &&
      endDate.getTime() > startDate.getTime();
    return {
      fromIso: valid ? startDate.toISOString() : '',
      toIso: valid ? endDate.toISOString() : '',
      windowValid: valid,
    };
  }, [debouncedKey.start, debouncedKey.end]);

  const query = useQuery({
    queryKey: [
      'availability',
      groupId,
      fromIso,
      toIso,
      [...debouncedKey.invitees].sort().join(','),
      excludeEventId ?? null,
    ],
    queryFn: () =>
      checkAvailability({
        groupId,
        userIds: debouncedKey.invitees,
        from: fromIso,
        to: toIso,
        excludeEventId,
      }),
    enabled: open && windowValid && debouncedKey.invitees.length > 0,
    staleTime: 0,
    gcTime: 30_000,
  });

  const availabilityByUser = useMemo(() => {
    const map = new Map<string, UserAvailability>();
    for (const u of query.data?.users ?? []) {
      map.set(String(u.user_id), u);
    }
    return map;
  }, [query.data]);

  const conflictsCount = useMemo(() => {
    let n = 0;
    for (const u of query.data?.users ?? []) {
      if (!u.is_available) n++;
    }
    return n;
  }, [query.data]);

  return {
    availabilityByUser,
    conflictsCount,
    isFetching: query.isFetching,
  };
}

// ===== Components =====

export function InviteeSelector({
  members,
  selectedIds,
  availabilityByUser,
  onChange,
  disabled,
}: {
  members: GroupMemberOut[];
  selectedIds: string[];
  availabilityByUser: Map<string, UserAvailability>;
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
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
        const availability = availabilityByUser.get(user.id);
        // Конфликт показываем только если юзер выбран и бэк сказал нет.
        // Не-выбранным некорректно говорить «есть конфликт» — его и не
        // спрашивали (мы не шлём их id в запрос availability).
        const hasConflict =
          isSelected && availability && !availability.is_available;

        return (
          <button
            key={user.id}
            type="button"
            onClick={() => toggle(user.id)}
            disabled={disabled}
            aria-pressed={isSelected}
            className={cn(
              'flex items-start gap-2.5 px-3 py-2 rounded-sm border text-sm text-left',
              'transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
              hasConflict
                ? 'border-amber-700/60 bg-amber-700/5 text-foreground'
                : isSelected
                ? 'border-[hsl(var(--terracotta))] bg-[hsl(var(--terracotta))]/8 text-foreground'
                : 'border-foreground/15 bg-canvas text-foreground/85 hover:border-foreground/40',
            )}
          >
            <Avatar user={user} size="sm" className="shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <span className="block truncate font-medium">
                {user.name ?? user.login}
              </span>
              {hasConflict && availability && (
                <ConflictsList conflicts={availability.conflicts} />
              )}
            </div>
            {hasConflict && (
              <AlertTriangle
                className="size-3.5 text-amber-700 shrink-0 mt-1"
                aria-hidden
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

function ConflictsList({ conflicts }: { conflicts: EventConflict[] }) {
  if (conflicts.length === 0) return null;
  const first = conflicts[0];
  const remaining = conflicts.length - 1;
  return (
    <div
      className="font-mono text-[10px] uppercase tracking-[0.1em] text-amber-800/90 mt-0.5 truncate"
      title={conflicts.map((c) => c.title).join(', ')}
    >
      ⚠ конфликт: {first.title}
      {remaining > 0 ? ` +${remaining}` : ''}
    </div>
  );
}

export function AvailabilitySummary({
  isFetching,
  conflictsCount,
}: {
  isFetching: boolean;
  conflictsCount: number;
}) {
  if (isFetching) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        Проверка доступности…
      </span>
    );
  }
  if (conflictsCount > 0) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-amber-800">
        <AlertTriangle className="size-3" />
        Конфликтов: {conflictsCount}
      </span>
    );
  }
  return null;
}
