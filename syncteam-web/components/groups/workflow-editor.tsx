'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  Crown,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusEditorDialog } from '@/components/groups/status-editor-dialog';
import {
  createTransition,
  deleteStatus,
  deleteTransition,
  getWorkflow,
  initWorkflow,
  listTasks,
} from '@/lib/api/tasks';
import { extractErrorMessage } from '@/lib/api/client';
import type { StatusOut, TransitionOut, WorkflowOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  groupId: string;
}

/**
 * Полная редактура workflow группы (прецедент A3 из ТЗ).
 *
 * Composition:
 *  - <Statuses> — таблица статусов с CRUD'ом
 *  - <TransitionsMatrix> — двумерная матрица «откуда → куда»;
 *    клик по ячейке создаёт/удаляет переход
 *
 * Если у группы ещё нет workflow'а — показываем «инициализация».
 *
 * NB: бэк выставляет 409 на дубль имени и 400 на конфликты (например,
 * нельзя дважды поставить один и тот же transition). Эти ошибки
 * показываем через toast — в UI сами не пытаемся их предупредить
 * (источник истины — бэк, чтобы избежать TOCTOU и расхождений).
 */
export function WorkflowEditor({ groupId }: Props) {
  const query = useQuery({
    queryKey: ['workflow', groupId],
    queryFn: () => getWorkflow(groupId),
  });

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  // 404 от бэка означает «workflow ещё не создан». Показываем такой же
  // экран, как если статусов просто 0 — флоу для пользователя одинаковый.
  const workflow = query.data;
  if (!workflow || workflow.statuses.length === 0) {
    return <InitWorkflowCard groupId={groupId} />;
  }

  return (
    <div className="space-y-12">
      <Statuses workflow={workflow} groupId={groupId} />
      <TransitionsMatrix workflow={workflow} groupId={groupId} />
    </div>
  );
}

// ===== Init =====

function InitWorkflowCard({ groupId }: { groupId: string }) {
  const queryClient = useQueryClient();

  const initMutation = useMutation({
    mutationFn: () => initWorkflow(groupId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflow', groupId] });
      toast.success('Workflow инициализирован.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  return (
    <div className="border border-foreground/15 bg-canvas rounded-sm p-12 text-center">
      <h3 className="font-display text-2xl mb-3">Workflow ещё не настроен</h3>
      <p className="text-[0.95rem] text-muted-foreground max-w-md mx-auto leading-relaxed mb-6">
        Создайте дефолтный набор статусов: Backlog, В работе, На проверке,
        Готово — и стандартные переходы между ними. После этого статусы
        и переходы можно будет менять под процессы команды.
      </p>
      <Button
        variant="terracotta"
        onClick={() => initMutation.mutate()}
        disabled={initMutation.isPending}
        className="gap-2"
      >
        {initMutation.isPending ? (
          <>
            <Loader2 className="animate-spin" />
            Инициализация…
          </>
        ) : (
          'Инициализировать'
        )}
      </Button>
    </div>
  );
}

// ===== Statuses =====

function Statuses({
  workflow,
  groupId,
}: {
  workflow: WorkflowOut;
  groupId: string;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<StatusOut | null>(null);
  const [deleting, setDeleting] = useState<StatusOut | null>(null);

  const sortedStatuses = useMemo(
    () => [...workflow.statuses].sort((a, b) => a.order - b.order),
    [workflow.statuses],
  );

  return (
    <section className="space-y-4">
      <SectionHeader
        kicker="A.1"
        title="Статусы"
        description="Колонки на Kanban-доске. Стартовым становится статус с минимальным порядком, финальным — с максимальным. Минимум 2 статуса в группе."
      />

      <div className="border border-foreground/15 bg-canvas rounded-sm divide-y divide-foreground/10">
        {sortedStatuses.map((status) => (
          <StatusRow
            key={status.id}
            status={status}
            // Минимум 2 статуса в группе — иначе после удаления один
            // окажется и initial, и terminal одновременно. Бэк это
            // тоже отвергает (400), но и кнопку не показываем.
            canDelete={sortedStatuses.length > 2}
            onEdit={() => setEditing(status)}
            onDelete={() => setDeleting(status)}
          />
        ))}
      </div>

      <div className="flex justify-end">
        <Button
          variant="outline"
          onClick={() => setCreateOpen(true)}
          className="gap-1.5"
        >
          <Plus className="size-4" />
          Добавить статус
        </Button>
      </div>

      <StatusEditorDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        groupId={groupId}
        existingStatuses={sortedStatuses}
      />
      <StatusEditorDialog
        open={editing != null}
        onOpenChange={(o) => !o && setEditing(null)}
        groupId={groupId}
        status={editing}
        existingStatuses={sortedStatuses}
      />
      <DeleteStatusDialog
        open={deleting != null}
        onOpenChange={(o) => !o && setDeleting(null)}
        target={deleting}
        otherStatuses={
          deleting
            ? sortedStatuses.filter((s) => s.id !== deleting.id)
            : []
        }
        groupId={groupId}
      />
    </section>
  );
}

function StatusRow({
  status,
  canDelete,
  onEdit,
  onDelete,
}: {
  status: StatusOut;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-4 px-5 py-4">
      <span
        className="size-4 shrink-0 rounded-sm border border-foreground/15"
        style={{
          backgroundColor: status.color ?? 'hsl(var(--foreground) / 0.4)',
        }}
        aria-hidden
      />

      <div className="flex-1 min-w-0">
        <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
          <span className="font-medium text-foreground truncate">
            {status.name}
          </span>
          {status.is_initial && (
            <Badge variant="terracotta" title="Стартовый статус">
              <Crown className="size-3" />
              Стартовый
            </Badge>
          )}
          {status.is_terminal && (
            <Badge variant="success" title="Финальный статус">
              <Check className="size-3" />
              Финальный
            </Badge>
          )}
        </div>
        <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground tabular-nums">
          порядок · {status.order}
          {status.color && (
            <>
              {' · '}
              <span className="normal-case tracking-normal">
                {status.color}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={onEdit}
          title="Редактировать"
        >
          <Pencil className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onDelete}
          disabled={!canDelete}
          className="text-muted-foreground hover:text-destructive disabled:hover:text-muted-foreground"
          title={
            canDelete
              ? 'Удалить'
              : 'Нельзя удалить — в группе должно остаться минимум 2 статуса'
          }
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    </div>
  );
}

/**
 * Удаление статуса с проверкой: есть ли задачи в нём.
 * Если есть — даём выбрать, в какой статус их перенести (или null —
 * тогда задачи останутся «без статуса»).
 *
 * Кол-во задач узнаём через listTasks({statusId}) — да, дополнительный
 * запрос, но альтернатива — отдельный counter-эндпойнт, которого пока нет.
 */
function DeleteStatusDialog({
  open,
  onOpenChange,
  target,
  otherStatuses,
  groupId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  target: StatusOut | null;
  otherStatuses: StatusOut[];
  groupId: string;
}) {
  const queryClient = useQueryClient();
  const [reassignTo, setReassignTo] = useState<string | ''>('');

  // Считаем задачи в этом статусе. Запрос делаем только при открытом диалоге
  // и наличии target — иначе react-query не дёрнется.
  const tasksQuery = useQuery({
    queryKey: ['tasks', groupId, 'by-status', target?.id ?? null],
    queryFn: () =>
      listTasks({ groupId, statusId: target!.id }),
    enabled: open && target != null,
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      deleteStatus(
        groupId,
        target!.id,
        reassignTo === '' ? undefined : reassignTo,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflow', groupId] });
      queryClient.invalidateQueries({ queryKey: ['tasks', groupId] });
      toast.success('Статус удалён.');
      onOpenChange(false);
      setReassignTo('');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  if (!target) return null;

  const taskCount = tasksQuery.data?.length ?? 0;
  const hasTasks = taskCount > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Удалить статус «{target.name}»?</DialogTitle>
          <DialogDescription>
            Действие необратимо. Переходы, ссылающиеся на этот статус,
            тоже удалятся.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {tasksQuery.isLoading ? (
            <Skeleton className="h-16" />
          ) : hasTasks ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2 border border-amber-700/30 bg-amber-700/8 rounded-sm p-3.5 text-sm text-amber-900">
                <AlertCircle className="size-4 mt-0.5 shrink-0" />
                <div>
                  В этом статусе сейчас{' '}
                  <span className="font-mono tabular-nums">{taskCount}</span>{' '}
                  {pluralize(taskCount, 'задача', 'задачи', 'задач')}.
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="reassign-select"
                  className="font-mono text-[11px] uppercase tracking-[0.14em] text-foreground/70 block"
                >
                  Перенести в
                </label>
                <select
                  id="reassign-select"
                  value={reassignTo}
                  onChange={(e) => setReassignTo(e.target.value)}
                  disabled={deleteMutation.isPending}
                  className="
                    flex h-11 w-full rounded-sm border border-input bg-canvas px-3
                    text-[0.95rem]
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:border-foreground
                    disabled:cursor-not-allowed disabled:opacity-50
                  "
                >
                  <option value="">— оставить без статуса —</option>
                  {otherStatuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Без переноса задачи останутся в группе, но без колонки —
                  попадут в раздел «Без статуса» на доске.
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              В этом статусе нет задач — удаление безопасно.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={deleteMutation.isPending}
          >
            Отмена
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => deleteMutation.mutate()}
            disabled={deleteMutation.isPending || tasksQuery.isLoading}
            className="gap-1.5"
          >
            {deleteMutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Удаление…
              </>
            ) : (
              <>
                <Trash2 className="size-4" />
                Удалить
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== Transitions matrix =====

/**
 * Двумерная матрица переходов. Строки — «из какого статуса»,
 * колонки — «в какой статус». Диагональ заглушена (нельзя перейти
 * в тот же статус — бэк это и так отвергнет 400-кой, но мы и не даём
 * нажать).
 *
 * Клик по клетке:
 *  - если перехода ещё нет → создаём
 *  - если есть → удаляем
 *
 * Optimistic-апдейтов не делаем сознательно: бэк может отвергнуть
 * (например, 409 на дубль), а откатывать сложнее, чем подождать ответ.
 * Спиннер показывается на самой клетке, чтобы было понятно, какая.
 */
function TransitionsMatrix({
  workflow,
  groupId,
}: {
  workflow: WorkflowOut;
  groupId: string;
}) {
  const queryClient = useQueryClient();
  const [pendingCell, setPendingCell] = useState<string | null>(null);

  const sortedStatuses = useMemo(
    () => [...workflow.statuses].sort((a, b) => a.order - b.order),
    [workflow.statuses],
  );

  // Lookup-таблица: «есть ли transition из A в B?» → возвращает id перехода
  const transitionByPair = useMemo(() => {
    const map = new Map<string, TransitionOut>();
    for (const t of workflow.transitions) {
      map.set(`${t.from_status_id}->${t.to_status_id}`, t);
    }
    return map;
  }, [workflow.transitions]);

  const createMutation = useMutation({
    mutationFn: ({ from, to }: { from: string; to: string }) =>
      createTransition(groupId, {
        from_status_id: from,
        to_status_id: to,
      }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['workflow', groupId] });
      setPendingCell(null);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (transitionId: string) =>
      deleteTransition(groupId, transitionId),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['workflow', groupId] });
      setPendingCell(null);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  function toggleCell(from: StatusOut, to: StatusOut) {
    if (from.id === to.id) return;
    const key = `${from.id}->${to.id}`;
    const existing = transitionByPair.get(key);
    setPendingCell(key);
    if (existing) {
      deleteMutation.mutate(existing.id);
    } else {
      createMutation.mutate({ from: from.id, to: to.id });
    }
  }

  return (
    <section className="space-y-4">
      <SectionHeader
        kicker="A.2"
        title="Разрешённые переходы"
        description="Клик по ячейке добавляет или удаляет переход. Строка — из какого статуса, колонка — в какой. Если перехода нет, бэк не пустит задачу из строки в столбец."
      />

      {/*
        Скролл по горизонтали — у группы может быть 8+ статусов, и
        квадратная матрица растянется шире viewport'а. На мобиле это
        нормально (overflow-x-auto), на десктопе обычно умещается.
      */}
      <div className="border border-foreground/15 bg-canvas rounded-sm overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th
                scope="col"
                className="
                  sticky left-0 z-10 bg-canvas
                  min-w-[12rem] p-3 text-left
                  font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground
                  border-b border-r border-foreground/10
                "
              >
                ↓ из ／ → в
              </th>
              {sortedStatuses.map((s) => (
                <th
                  key={s.id}
                  scope="col"
                  className="
                    p-3 align-bottom min-w-[5rem] text-left
                    border-b border-foreground/10
                  "
                >
                  <ColumnHeader status={s} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedStatuses.map((from) => (
              <tr
                key={from.id}
                className={from.is_terminal ? 'bg-foreground/[.025]' : undefined}
              >
                <th
                  scope="row"
                  className="
                    sticky left-0 z-10 bg-canvas
                    p-3 text-left align-middle
                    border-r border-t border-foreground/10
                  "
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="size-2.5 shrink-0 rounded-sm"
                        style={{
                          backgroundColor:
                            from.color ?? 'hsl(var(--foreground) / 0.4)',
                        }}
                        aria-hidden
                      />
                      <span
                        className={
                          'text-sm font-medium truncate ' +
                          (from.is_terminal
                            ? 'text-foreground/50'
                            : 'text-foreground')
                        }
                      >
                        {from.name}
                      </span>
                    </div>
                    {/* Подсказка почему вся строка disabled — пользователь
                        не должен гадать что не так. */}
                    {from.is_terminal && (
                      <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted-foreground/70 ml-4">
                        финальный — нет переходов
                      </span>
                    )}
                  </div>
                </th>
                {sortedStatuses.map((to) => {
                  const isDiagonal = from.id === to.id;
                  const key = `${from.id}->${to.id}`;
                  const existing = transitionByPair.get(key);
                  const isPending = pendingCell === key;
                  return (
                    <td
                      key={to.id}
                      className="border-t border-foreground/10 p-1 text-center align-middle"
                    >
                      <TransitionCell
                        active={!!existing}
                        diagonal={isDiagonal}
                        // Из финального статуса исходящих переходов быть
                        // не должно — задача из «Готово» уже закрыта,
                        // никуда оттуда не уходит. Бэк это тоже отвергает,
                        // но и UI не даём такое нажать.
                        disabled={from.is_terminal}
                        pending={isPending}
                        onToggle={() => toggleCell(from, to)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
        {workflow.transitions.length}{' '}
        {pluralize(
          workflow.transitions.length,
          'переход',
          'перехода',
          'переходов',
        )}{' '}
        · {workflow.statuses.length}{' '}
        {pluralize(
          workflow.statuses.length,
          'статус',
          'статуса',
          'статусов',
        )}
      </p>
    </section>
  );
}

function ColumnHeader({ status }: { status: StatusOut }) {
  // Заголовок колонки в матрице переходов. Имена могут быть длинными,
  // но делать вертикальный текст не хочется (хуже читается).
  // Ставим ограничение по ширине + word-break.
  return (
    <div className="flex flex-col items-start gap-1 max-w-[8rem]">
      <span
        className="size-2.5 rounded-sm"
        style={{
          backgroundColor:
            status.color ?? 'hsl(var(--foreground) / 0.4)',
        }}
        aria-hidden
      />
      <span className="text-sm font-medium text-foreground/85 break-words leading-tight">
        {status.name}
      </span>
    </div>
  );
}

function TransitionCell({
  active,
  diagonal,
  disabled,
  pending,
  onToggle,
}: {
  active: boolean;
  diagonal: boolean;
  disabled?: boolean;
  pending: boolean;
  onToggle: () => void;
}) {
  if (diagonal) {
    return (
      <span
        className="
          inline-flex size-9 items-center justify-center
          text-muted-foreground/30 font-mono text-xs
        "
        title="Это диагональ — переход в тот же статус не имеет смысла"
        aria-hidden
      >
        ·
      </span>
    );
  }

  // Disabled — нет смысла показывать тот же button-вид что и активная клетка.
  // Заглушаем визуально и заодно убираем button-семантику (читать всё ещё
  // можно, кликнуть — нельзя).
  if (disabled) {
    return (
      <span
        className="
          inline-flex size-9 items-center justify-center rounded-sm
          text-muted-foreground/20 font-mono text-xs
        "
        title="Из финального статуса исходящих переходов быть не может"
        aria-hidden
      >
        —
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={pending}
      aria-pressed={active}
      aria-label={active ? 'Удалить переход' : 'Добавить переход'}
      className={cn(
        'inline-flex size-9 items-center justify-center rounded-sm',
        'transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
        active
          ? 'bg-[hsl(var(--terracotta))] text-white hover:bg-[hsl(var(--terracotta-ink))]'
          : 'bg-foreground/[.04] text-foreground/30 hover:bg-foreground/8 hover:text-foreground/60',
        pending && 'opacity-50 cursor-wait',
      )}
    >
      {pending ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : active ? (
        <Check className="size-4" />
      ) : (
        <X className="size-3" />
      )}
    </button>
  );
}

// ===== Helpers =====

function SectionHeader({
  kicker,
  title,
  description,
}: {
  kicker: string;
  title: string;
  description: string;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground mb-2">
        <span className="size-1 bg-[hsl(var(--terracotta))]" />
        <span>{kicker}</span>
      </div>
      <h2 className="font-display text-2xl tracking-tight text-foreground mb-2">
        {title}
      </h2>
      <p className="text-[0.95rem] leading-relaxed text-muted-foreground max-w-2xl">
        {description}
      </p>
    </div>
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
