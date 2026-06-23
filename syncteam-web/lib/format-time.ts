/**
 * Форматирует ISO-дату в русское relative-time:
 *   «только что», «5 минут назад», «2 часа назад», «3 дня назад».
 *
 * Для дат старше 7 дней показываем абсолютную дату с месяцем —
 * иначе «27 дней назад» хуже читается чем «4 апр».
 *
 * Использует Intl.RelativeTimeFormat где возможно (это нативный API
 * в современных браузерах, есть в Node 14+, есть везде в bundler-target'ах).
 */
const rtf = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' });

const ABSOLUTE_THRESHOLD_DAYS = 7;

export function formatRelativeTime(iso: string): string {
  const then = new Date(iso);
  const now = new Date();
  const diffSec = Math.round((then.getTime() - now.getTime()) / 1000);
  const absSec = Math.abs(diffSec);

  // Меньше минуты — "только что"
  if (absSec < 45) return 'только что';

  // < 60 минут
  if (absSec < 60 * 60) {
    const mins = Math.round(diffSec / 60);
    return rtf.format(mins, 'minute');
  }

  // < 24 часа
  if (absSec < 60 * 60 * 24) {
    const hours = Math.round(diffSec / (60 * 60));
    return rtf.format(hours, 'hour');
  }

  // < ABSOLUTE_THRESHOLD_DAYS дней
  if (absSec < 60 * 60 * 24 * ABSOLUTE_THRESHOLD_DAYS) {
    const days = Math.round(diffSec / (60 * 60 * 24));
    return rtf.format(days, 'day');
  }

  // Старше — абсолютная дата
  return then.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year:
      then.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/**
 * Полная локализованная дата + время для tooltip'а (title-атрибут).
 * Например: «27 апреля 2026, 14:32».
 */
export function formatAbsoluteTime(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
