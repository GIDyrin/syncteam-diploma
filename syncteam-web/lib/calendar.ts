/**
 * Хелперы для работы с датами в календарной сетке.
 * Без зависимостей — используем нативный Date. Месячная сетка строится
 * по понедельнику (ru-локаль), 6 строк × 7 дней = 42 ячейки.
 */

/** Понедельник = 0, ..., воскресенье = 6 (для русской локали). */
export function dayOfWeekRu(date: Date): number {
  const js = date.getDay(); // 0=Вс, 1=Пн, ..., 6=Сб
  return (js + 6) % 7;
}

/** Возвращает полночь начала дня в локальной таймзоне. */
export function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Возвращает 23:59:59.999 того же дня. */
export function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

/** Первое число месяца, 00:00. */
export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0);
}

/** Последний день месяца, 23:59:59.999. */
export function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999);
}

/** Сдвиг на N дней. */
export function addDays(date: Date, n: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

/** Сдвиг на N месяцев. */
export function addMonths(date: Date, n: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + n);
  return d;
}

/** true если две даты в одном дне (локальная зона). */
export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Возвращает массив из 42 дней для месячной сетки —
 * начиная с понедельника, включающего первое число месяца.
 */
export function buildMonthGrid(viewDate: Date): Date[] {
  const first = startOfMonth(viewDate);
  const offset = dayOfWeekRu(first); // сколько дней до понедельника
  const gridStart = addDays(first, -offset);
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

/** «Май 2026» — для шапки календаря. */
export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString('ru-RU', {
    month: 'long',
    year: 'numeric',
  });
}

/** «15 мая, 14:30 — 15:30» или «15 мая, 14:30 — 16 мая, 02:00». */
export function formatEventTimeRange(startISO: string, endISO: string): string {
  const start = new Date(startISO);
  const end = new Date(endISO);
  const sameDay = isSameDay(start, end);

  const fmtTime = (d: Date) =>
    d.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

  const fmtDateTime = (d: Date) => {
    const datePart = d.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
    });
    return `${datePart}, ${fmtTime(d)}`;
  };

  if (sameDay) {
    const datePart = start.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'short',
    });
    return `${datePart}, ${fmtTime(start)} — ${fmtTime(end)}`;
  }
  return `${fmtDateTime(start)} — ${fmtDateTime(end)}`;
}

/** Длительность в человекочитаемом виде: «45 мин», «2 ч», «2 ч 30 мин». */
export function formatDuration(startISO: string, endISO: string): string {
  const ms = new Date(endISO).getTime() - new Date(startISO).getTime();
  const totalMin = Math.round(ms / 60_000);
  if (totalMin < 60) return `${totalMin} мин`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (m === 0) return `${h} ч`;
  return `${h} ч ${m} мин`;
}

/** Меняет статус 'pending' / 'accepted' / 'declined' / 'maybe' на русский. */
export function rsvpLabel(status: import('@/lib/types/api').RsvpStatus): string {
  switch (status) {
    case 'pending':
      return 'Не ответил(а)';
    case 'accepted':
      return 'Идёт';
    case 'declined':
      return 'Не идёт';
    case 'maybe':
      return 'Возможно';
  }
}

/** Бэйдж-вариант для RSVP — для UI. */
export function rsvpBadgeVariant(
  status: import('@/lib/types/api').RsvpStatus,
): 'success' | 'destructive' | 'warning' | 'muted' {
  switch (status) {
    case 'accepted':
      return 'success';
    case 'declined':
      return 'destructive';
    case 'maybe':
      return 'warning';
    case 'pending':
      return 'muted';
  }
}

/** Названия дней недели — «Пн», «Вт», ... в порядке от понедельника. */
export const WEEKDAYS_RU_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
