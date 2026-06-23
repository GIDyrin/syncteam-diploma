'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  List,
  MapPin,
  Plus,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EventDetailsDialog } from '@/components/calendar/event-details-dialog';
import { EventFormDialog } from '@/components/calendar/event-form-dialog';
import { getEvent, listEvents } from '@/lib/api/events';
import { extractErrorMessage } from '@/lib/api/client';
import {
  WEEKDAYS_RU_SHORT,
  addMonths,
  buildMonthGrid,
  endOfMonth,
  formatEventTimeRange,
  formatMonthYear,
  isSameDay,
  startOfDay,
  startOfMonth,
} from '@/lib/calendar';
import type { EventOut, GroupMemberOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  groupId: string;
  members: GroupMemberOut[];
  isOwner: boolean;
}

type ViewMode = 'list' | 'month';

/**
 * Главный компонент календарной вкладки.
 *
 * Два режима:
 *  - list — хронологический список событий за следующие 30 дней
 *  - month — классическая месячная сетка с понедельника
 *
 * При клике на событие открывается EventDetailsDialog (RSVP + детали).
 * При клике на пустой день в month-view → форма создания с заполненной датой.
 * Кнопка «Новое событие» в шапке открывает форму без preselected даты.
 */
export function CalendarPanel({ groupId, members, isOwner }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [view, setView] = useState<ViewMode>('list');
  const [viewDate, setViewDate] = useState<Date>(() => startOfDay(new Date()));
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaultDate, setCreateDefaultDate] = useState<Date | null>(null);
  const [viewingEvent, setViewingEvent] = useState<EventOut | null>(null);
  const [editingEvent, setEditingEvent] = useState<EventOut | null>(null);

  // Окно запроса — зависит от view.
  // List → ближайшие 60 дней (сегодня и далее).
  // Month → весь видимый месяц + захват соседних дней (буферим ±7 дней).
  const { fromTime, toTime } = useMemo(() => {
    if (view === 'list') {
      const start = startOfDay(new Date());
      const end = new Date(start);
      end.setDate(end.getDate() + 60);
      return { fromTime: start.toISOString(), toTime: end.toISOString() };
    }
    const monthStart = startOfMonth(viewDate);
    const monthEnd = endOfMonth(viewDate);
    const padded = new Date(monthStart);
    padded.setDate(padded.getDate() - 7);
    const paddedEnd = new Date(monthEnd);
    paddedEnd.setDate(paddedEnd.getDate() + 7);
    return {
      fromTime: padded.toISOString(),
      toTime: paddedEnd.toISOString(),
    };
  }, [view, viewDate]);

  const query = useQuery({
    // Кешируем по группе + окну. На переключении month'ов между запросами —
    // moderate cache rotation, не страшно.
    queryKey: ['events', groupId, fromTime, toTime],
    queryFn: () =>
      listEvents({ groupId, from: fromTime, to: toTime }),
  });

  /**
   * Глубокая ссылка из уведомления: `?event=<id>` → открыть детальный
   * просмотр события. Если события нет в текущем окне списка (пользователь
   * пришёл по ссылке на событие год спустя), запрашиваем по id отдельным
   * GET. После открытия чистим параметр.
   */
  const autoOpenEventId = searchParams.get('event');
  const autoOpenQuery = useQuery({
    queryKey: ['event', autoOpenEventId],
    queryFn: () => getEvent(autoOpenEventId!),
    // Включаемся только если параметр есть и в списке нет — иначе не тратимся
    enabled:
      !!autoOpenEventId &&
      !!query.data &&
      !query.data.some((e) => e.id === autoOpenEventId),
  });

  useEffect(() => {
    if (!autoOpenEventId) return;

    // Кандидат — сначала из списка (быстрее), потом из отдельного запроса
    const fromList = query.data?.find((e) => e.id === autoOpenEventId);
    const target = fromList ?? autoOpenQuery.data;
    if (!target) return; // ещё грузится — ждём

    setViewingEvent(target);

    const params = new URLSearchParams(searchParams.toString());
    params.delete('event');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [
    autoOpenEventId,
    query.data,
    autoOpenQuery.data,
    router,
    pathname,
    searchParams,
  ]);

  return (
    <>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <ViewModeSwitch
          view={view}
          onChange={setView}
          viewDate={viewDate}
          setViewDate={setViewDate}
        />
        <Button
          variant="terracotta"
          onClick={() => {
            setCreateDefaultDate(null);
            setCreateOpen(true);
          }}
          className="gap-2"
        >
          <Plus className="size-4" />
          Новое событие
        </Button>
      </div>

      {/* Body */}
      {query.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-5 text-sm text-destructive">
          {extractErrorMessage(query.error)}
        </div>
      ) : view === 'list' ? (
        <EventsList
          events={query.data ?? []}
          onSelect={setViewingEvent}
        />
      ) : (
        <MonthGrid
          viewDate={viewDate}
          events={query.data ?? []}
          onSelectEvent={setViewingEvent}
          onSelectEmptyDay={(date) => {
            setCreateDefaultDate(date);
            setCreateOpen(true);
          }}
        />
      )}

      {/* Dialogs */}
      <EventFormDialog
        open={createOpen}
        onOpenChange={(o) => {
          setCreateOpen(o);
          if (!o) setCreateDefaultDate(null);
        }}
        groupId={groupId}
        members={members}
        defaultDate={createDefaultDate}
      />

      <EventDetailsDialog
        open={viewingEvent != null}
        onOpenChange={(o) => !o && setViewingEvent(null)}
        event={viewingEvent}
        members={members}
        isGroupOwner={isOwner}
        onOpenEdit={() => {
          const e = viewingEvent;
          setViewingEvent(null);
          setEditingEvent(e);
        }}
        onEventUpdated={(updated) => setViewingEvent(updated)}
      />

      <EventFormDialog
        open={editingEvent != null}
        onOpenChange={(o) => !o && setEditingEvent(null)}
        groupId={groupId}
        members={members}
        event={editingEvent}
      />
    </>
  );
}

// ===== ViewMode переключатель + навигация =====

function ViewModeSwitch({
  view,
  onChange,
  viewDate,
  setViewDate,
}: {
  view: ViewMode;
  onChange: (v: ViewMode) => void;
  viewDate: Date;
  setViewDate: (d: Date) => void;
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap">
      {/* Toggle list / month */}
      <div className="inline-flex border border-foreground/15 rounded-sm overflow-hidden">
        <button
          type="button"
          onClick={() => onChange('list')}
          aria-pressed={view === 'list'}
          className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 text-sm transition-colors',
            view === 'list'
              ? 'bg-foreground/10 text-foreground'
              : 'text-muted-foreground hover:bg-foreground/5',
          )}
        >
          <List className="size-3.5" />
          Список
        </button>
        <button
          type="button"
          onClick={() => onChange('month')}
          aria-pressed={view === 'month'}
          className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 text-sm transition-colors border-l border-foreground/15',
            view === 'month'
              ? 'bg-foreground/10 text-foreground'
              : 'text-muted-foreground hover:bg-foreground/5',
          )}
        >
          <CalendarDays className="size-3.5" />
          Месяц
        </button>
      </div>

      {/* Navigation — только в month-режиме */}
      {view === 'month' && (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => setViewDate(addMonths(viewDate, -1))}
            aria-label="Предыдущий месяц"
            className="size-8 inline-flex items-center justify-center rounded-sm text-muted-foreground hover:text-foreground hover:bg-foreground/5"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="font-display text-lg capitalize px-2 min-w-[10rem] text-center">
            {formatMonthYear(viewDate)}
          </span>
          <button
            type="button"
            onClick={() => setViewDate(addMonths(viewDate, 1))}
            aria-label="Следующий месяц"
            className="size-8 inline-flex items-center justify-center rounded-sm text-muted-foreground hover:text-foreground hover:bg-foreground/5"
          >
            <ChevronRight className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewDate(startOfDay(new Date()))}
            className="ml-2 px-3 py-1 rounded-sm border border-foreground/15 text-sm text-muted-foreground hover:text-foreground hover:bg-foreground/5"
          >
            Сегодня
          </button>
        </div>
      )}
    </div>
  );
}

// ===== List view =====

function EventsList({
  events,
  onSelect,
}: {
  events: EventOut[];
  onSelect: (event: EventOut) => void;
}) {
  if (events.length === 0) {
    return (
      <div className="border border-foreground/15 bg-canvas rounded-sm p-12 text-center">
        <div className="mx-auto size-12 border border-foreground/20 rounded-sm flex items-center justify-center mb-5 bg-foreground/5">
          <CalendarDays className="size-5 text-foreground/60" />
        </div>
        <h3 className="font-display text-xl mb-2 text-foreground">
          Событий пока нет
        </h3>
        <p className="text-[0.95rem] text-muted-foreground max-w-sm mx-auto leading-relaxed">
          Запланируйте встречу или ретро — они появятся в календаре и в
          ленте уведомлений участников.
        </p>
      </div>
    );
  }

  // Группируем по дню для секционных заголовков
  const byDay = new Map<string, EventOut[]>();
  for (const ev of events) {
    const dateKey = new Date(ev.start_time).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      weekday: 'long',
      year:
        new Date(ev.start_time).getFullYear() === new Date().getFullYear()
          ? undefined
          : 'numeric',
    });
    const list = byDay.get(dateKey) ?? [];
    list.push(ev);
    byDay.set(dateKey, list);
  }

  return (
    <div className="space-y-6">
      {Array.from(byDay.entries()).map(([dayLabel, dayEvents]) => (
        <section key={dayLabel}>
          <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground mb-3">
            {dayLabel}
          </h3>
          <ul className="border border-foreground/15 bg-canvas rounded-sm divide-y divide-foreground/10">
            {dayEvents.map((ev) => (
              <li key={ev.id}>
                <button
                  type="button"
                  onClick={() => onSelect(ev)}
                  className="
                    w-full text-left px-5 py-3.5
                    hover:bg-foreground/3
                    focus-visible:outline-none focus-visible:bg-foreground/3
                    transition-colors
                    flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4
                  "
                >
                  <div className="font-mono text-sm tabular-nums text-muted-foreground sm:w-32 shrink-0">
                    {formatEventTimeRange(ev.start_time, ev.end_time)
                      .split(', ')
                      .pop()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-foreground truncate">
                      {ev.title}
                    </div>
                    {ev.location && (
                      <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <MapPin className="size-3" />
                        <span className="truncate">{ev.location}</span>
                      </div>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ===== Month view =====

function MonthGrid({
  viewDate,
  events,
  onSelectEvent,
  onSelectEmptyDay,
}: {
  viewDate: Date;
  events: EventOut[];
  onSelectEvent: (event: EventOut) => void;
  onSelectEmptyDay: (date: Date) => void;
}) {
  const grid = buildMonthGrid(viewDate);
  const monthIndex = viewDate.getMonth();
  const today = new Date();

  // Группируем события по дате. Событие может быть «многодневным» —
  // в простом MVP считаем его принадлежащим к дню старта.
  // Это разумное упрощение: 99% событий укладываются в один день.
  const eventsByDay = useMemo(() => {
    const map = new Map<string, EventOut[]>();
    for (const ev of events) {
      const start = new Date(ev.start_time);
      const key = `${start.getFullYear()}-${start.getMonth()}-${start.getDate()}`;
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [events]);

  return (
    <div className="border border-foreground/15 bg-canvas rounded-sm overflow-hidden">
      {/* Дни недели */}
      <div className="grid grid-cols-7 border-b border-foreground/10">
        {WEEKDAYS_RU_SHORT.map((day) => (
          <div
            key={day}
            className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground py-2 text-center"
          >
            {day}
          </div>
        ))}
      </div>

      {/* 6 строк × 7 дней */}
      <div className="grid grid-cols-7 grid-rows-6">
        {grid.map((day, idx) => {
          const isCurrentMonth = day.getMonth() === monthIndex;
          const isToday = isSameDay(day, today);
          const dayKey = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
          const dayEvents = eventsByDay.get(dayKey) ?? [];
          const isLastRow = idx >= 35;
          const isLastCol = (idx + 1) % 7 === 0;

          return (
            <div
              key={idx}
              onClick={() => {
                if (dayEvents.length === 0) onSelectEmptyDay(day);
              }}
              className={cn(
                'min-h-[5.5rem] p-1.5 flex flex-col gap-1',
                'border-foreground/10',
                !isLastCol && 'border-r',
                !isLastRow && 'border-b',
                !isCurrentMonth && 'bg-foreground/3',
                dayEvents.length === 0 && 'cursor-pointer hover:bg-foreground/5',
              )}
            >
              <div
                className={cn(
                  'font-mono text-xs tabular-nums leading-none',
                  isCurrentMonth
                    ? 'text-foreground/85'
                    : 'text-muted-foreground/50',
                  isToday &&
                    'inline-flex items-center justify-center size-5 rounded-sm bg-[hsl(var(--terracotta))] text-white font-semibold self-start',
                )}
              >
                {day.getDate()}
              </div>

              {/* Список событий — максимум 3 видимых, остальное «+N» */}
              <div className="flex-1 flex flex-col gap-0.5 min-h-0">
                {dayEvents.slice(0, 3).map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectEvent(ev);
                    }}
                    className="
                      text-left px-1.5 py-0.5 rounded-sm
                      bg-[hsl(var(--terracotta))]/10 hover:bg-[hsl(var(--terracotta))]/20
                      text-[hsl(var(--terracotta-ink))] text-xs leading-tight
                      transition-colors truncate
                    "
                    title={ev.title}
                  >
                    <span className="font-mono tabular-nums opacity-60 mr-1">
                      {new Date(ev.start_time).toLocaleTimeString('ru-RU', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}
                    </span>
                    {ev.title}
                  </button>
                ))}
                {dayEvents.length > 3 && (
                  <span className="font-mono text-[10px] text-muted-foreground px-1.5">
                    +{dayEvents.length - 3} ещё
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
