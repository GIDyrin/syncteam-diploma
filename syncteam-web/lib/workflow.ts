import type {
  StatusOut,
  TaskPriority,
  TransitionOut,
  WorkflowOut,
} from '@/lib/types/api';

/**
 * Возвращает список статусов, в которые можно перейти из текущего,
 * с учётом transitions из workflow'а группы.
 *
 * Важно: текущий status_id может быть null (если у задачи нет статуса —
 * редкий случай, но возможный). В этом случае разрешены переходы только
 * в is_initial-статусы, что валидирует и бэк (assert_transition_allowed
 * с from_status=None пропускает только initial).
 */
export function allowedNextStatuses(
  workflow: WorkflowOut,
  currentStatusId: string | null,
): StatusOut[] {
  const byId = new Map(workflow.statuses.map((s) => [s.id, s]));

  if (currentStatusId === null) {
    return workflow.statuses
      .filter((s) => s.is_initial)
      .sort((a, b) => a.order - b.order);
  }

  return workflow.transitions
    .filter((t: TransitionOut) => t.from_status_id === currentStatusId)
    .map((t) => byId.get(t.to_status_id))
    .filter((s): s is StatusOut => s != null)
    .sort((a, b) => a.order - b.order);
}

/**
 * Стилевой токен приоритета — для бэйджей и точек на карточках.
 * Возвращает пару { label, badgeVariant } для рендеринга.
 */
export function priorityMeta(p: TaskPriority): {
  label: string;
  variant: 'muted' | 'default' | 'warning' | 'destructive';
} {
  switch (p) {
    case 'low':
      return { label: 'Низкий', variant: 'muted' };
    case 'medium':
      return { label: 'Средний', variant: 'default' };
    case 'high':
      return { label: 'Высокий', variant: 'warning' };
    case 'urgent':
      return { label: 'Критический', variant: 'destructive' };
  }
}

/**
 * Парсит ISO-дату дедлайна в человекочитаемый формат.
 * Возвращает null если null/undefined.
 *
 * Если время — конец дня (23:59), показываем только дату; иначе
 * добавляем HH:mm в 24-часовом формате (через ru-RU локаль).
 */
export function formatDeadline(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);

  const dateStr = d.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });

  // Конец дня (наш дефолт «без явного времени») — не показываем время
  if (d.getHours() === 23 && d.getMinutes() === 59) {
    return dateStr;
  }

  const timeStr = d.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${dateStr}, ${timeStr}`;
}

/**
 * true если дедлайн истёк (для красной подсветки на карточках).
 */
export function isOverdue(iso: string | null | undefined): boolean {
  if (!iso) return false;
  return new Date(iso) < new Date();
}
