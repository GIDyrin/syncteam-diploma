'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TaskCard } from '@/components/tasks/task-card';
import { TaskFormDialog } from '@/components/tasks/task-form-dialog';
import { TaskDetailsDialog } from '@/components/tasks/task-details-dialog';
import { TaskCommentsDialog } from '@/components/tasks/task-comments-dialog';
import { TaskAttachmentsDialog } from '@/components/tasks/task-attachments-dialog';
import { EventFromTaskDialog } from '@/components/tasks/event-from-task-dialog';
import { listMembers } from '@/lib/api/groups';
import { getTaskCounters, listTasks, getWorkflow } from '@/lib/api/tasks';
import { api, extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';
import type { TaskCounters, TaskOut, StatusOut } from '@/lib/types/api';

interface Props {
  groupId: string;
  /** owner группы — может модифицировать любые задачи */
  isOwner: boolean;
}

/**
 * Главный компонент Kanban-доски.
 *
 * Параллельно подгружает: задачи группы, workflow (статусы + переходы),
 * участников группы. Если workflow ещё не инициализирован
 * (init_default_workflow не вызван) — показываем кнопку «Инициализировать».
 *
 * Колонки сортируются по `status.order`. Задачи без статуса (редкий случай)
 * собираются в отдельную «Без статуса» колонку слева.
 */
export function TasksBoard({ groupId, isOwner }: Props) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskOut | null>(null);
  const [viewingTask, setViewingTask] = useState<TaskOut | null>(null);
  const [commentingTask, setCommentingTask] = useState<TaskOut | null>(null);
  const [attachingTask, setAttachingTask] = useState<TaskOut | null>(null);
  const [convertingTask, setConvertingTask] = useState<TaskOut | null>(null);

  /**
   * Ref на горизонтально-скроллящийся контейнер с колонками. Нужен,
   * чтобы навешать «вертикальное колесо → горизонтальный скрол» —
   * в Kanban-досках это ожидаемое поведение, и без него на десктопе
   * скрол доступен только через драг тонкого скроллбара или
   * shift+wheel (что мало кто помнит).
   */
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollerRef.current;
    if (!node) return;

    function onWheel(e: WheelEvent) {
      // Если внутри колонки уже идёт вертикальный скрол — не мешаем ему.
      // Считаем что колесо «принадлежит» колонке если у неё есть свой
      // вертикальный overflow (а не у самой scroller-обёртки).
      // Эвристика: если deltaY != 0 и deltaX == 0, конвертируем в горизонталь.
      if (e.deltaY === 0) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      // Если контент влезает по ширине — нет смысла перехватывать
      if (node!.scrollWidth <= node!.clientWidth) return;
      e.preventDefault();
      node!.scrollLeft += e.deltaY;
    }

    // passive: false — нужен для preventDefault внутри wheel-handler'а
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  const tasksQuery = useQuery({
    queryKey: ['tasks', groupId],
    queryFn: () => listTasks({ groupId }),
  });

  const workflowQuery = useQuery({
    queryKey: ['workflow', groupId],
    queryFn: () => getWorkflow(groupId),
  });

  const membersQuery = useQuery({
    queryKey: ['groups', groupId, 'members'],
    queryFn: () => listMembers(groupId),
  });

  /**
   * Счётчики комментариев и вложений на всех задачах одним запросом
   * (см. бэк GET /api/v1/tasks/counters). На карточках рисуем только
   * ненулевые — поэтому отдельная загрузка не блокирует UI: задачи
   * показываются сразу, бейджи появляются как только counters придут.
   *
   * Инвалидируется как часть кэша задач — после любого CRUD'а на
   * комментариях/файлах их хэндлеры дёргают invalidate ['tasks', groupId, 'counters'].
   */
  const countersQuery = useQuery({
    queryKey: ['tasks', groupId, 'counters'],
    queryFn: () => getTaskCounters(groupId),
  });
  const counters: TaskCounters = countersQuery.data ?? {};

  /** Workflow init mutation — на случай если у группы ещё нет workflow'а */
  const initMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/api/v1/workflows/${groupId}/init`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflow', groupId] });
      toast.success('Workflow инициализирован.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const isLoading =
    tasksQuery.isLoading || workflowQuery.isLoading || membersQuery.isLoading;

  const tasksByStatus = useMemo(() => {
    const map = new Map<string | null, TaskOut[]>();
    for (const t of tasksQuery.data ?? []) {
      const key = t.status?.id ?? null;
      const list = map.get(key) ?? [];
      list.push(t);
      map.set(key, list);
    }
    return map;
  }, [tasksQuery.data]);

  /**
   * Глубокая ссылка из уведомления: если в URL есть `?task=<id>` и
   * задача загружена — открыть её детальный просмотр и зачистить
   * параметр (чтобы при F5 не открывалось снова и история не засорялась).
   *
   * Если задача не нашлась (удалена / в другой группе / нет доступа) —
   * молча зачищаем параметр; уведомления о deleted-задачах ведут на
   * группу без `?task` параметра, так что сюда не попадут.
   */
  const autoOpenTaskId = searchParams.get('task');
  useEffect(() => {
    if (!autoOpenTaskId) return;
    if (tasksQuery.isLoading || !tasksQuery.data) return;
    const task = tasksQuery.data.find((t) => t.id === autoOpenTaskId);
    if (task) setViewingTask(task);

    // Чистим query — оставляем остальное, убираем только task
    const params = new URLSearchParams(searchParams.toString());
    params.delete('task');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [autoOpenTaskId, tasksQuery.data, tasksQuery.isLoading, router, pathname, searchParams]);

  if (isLoading) {
    return (
      <div className="flex gap-4 overflow-x-auto pb-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-96 w-72 shrink-0" />
        ))}
      </div>
    );
  }

  if (tasksQuery.isError || membersQuery.isError) {
    return (
      <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-5 text-sm text-destructive">
        {extractErrorMessage(tasksQuery.error ?? membersQuery.error)}
      </div>
    );
  }

  // Особый случай — workflow ещё не создан (бывает у новой группы)
  if (workflowQuery.isError || (workflowQuery.data?.statuses.length ?? 0) === 0) {
    return (
      <div className="border border-foreground/15 bg-canvas rounded-sm p-12 text-center">
        <h3 className="font-display text-2xl mb-3">Workflow не настроен</h3>
        <p className="text-[0.95rem] text-muted-foreground max-w-md mx-auto leading-relaxed mb-6">
          {isOwner
            ? 'Чтобы начать работу с задачами, инициализируйте дефолтный workflow — четыре статуса: Backlog, В работе, На проверке, Готово.'
            : 'Дождитесь, пока владелец группы инициализирует workflow задач.'}
        </p>
        {isOwner && (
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
              'Инициализировать workflow'
            )}
          </Button>
        )}
      </div>
    );
  }

  const workflow = workflowQuery.data!;
  const members = membersQuery.data ?? [];
  const tasks = tasksQuery.data ?? [];

  const columns = [...workflow.statuses].sort((a, b) => a.order - b.order);

  /** Задачи без статуса — редкий случай, рисуем отдельной колонкой если есть */
  const orphanTasks = tasksByStatus.get(null) ?? [];

  function canModifyTask(task: TaskOut): boolean {
    return isOwner || task.author_id === currentUserId;
  }

  return (
    <>
      <div className="flex items-center justify-between mb-6">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground tabular-nums">
            {tasks.length}{' '}
            {pluralize(tasks.length, 'задача', 'задачи', 'задач')}
          </p>
        </div>
        <Button
          variant="terracotta"
          onClick={() => setCreateOpen(true)}
          className="gap-2"
        >
          <Plus className="size-4" />
          Новая задача
        </Button>
      </div>

      <div
        ref={scrollerRef}
        className="flex gap-4 overflow-x-auto scrollbar-h pb-4 -mx-1 px-1"
      >
        {orphanTasks.length > 0 && (
          <KanbanColumn
            status={null}
            tasks={orphanTasks}
            workflow={workflow}
            members={members}
            canModifyFn={canModifyTask}
            countsByTask={counters}
            onView={setViewingTask}
            onComments={setCommentingTask}
            onAttach={setAttachingTask}
            onEdit={setEditingTask}
          />
        )}
        {columns.map((status) => (
          <KanbanColumn
            key={status.id}
            status={status}
            tasks={tasksByStatus.get(status.id) ?? []}
            workflow={workflow}
            members={members}
            canModifyFn={canModifyTask}
            countsByTask={counters}
            onView={setViewingTask}
            onComments={setCommentingTask}
            onAttach={setAttachingTask}
            onEdit={setEditingTask}
          />
        ))}
      </div>

      {/* Create — форма для новой задачи */}
      <TaskFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        groupId={groupId}
        members={members}
      />

      {/* View — read-only детальная карточка, открывается по клику */}
      <TaskDetailsDialog
        open={viewingTask != null}
        onOpenChange={(o) => !o && setViewingTask(null)}
        task={viewingTask}
        members={members}
        canModify={viewingTask ? canModifyTask(viewingTask) : false}
        onOpenComments={() => {
          const t = viewingTask;
          setViewingTask(null);
          setCommentingTask(t);
        }}
        onOpenAttachments={() => {
          const t = viewingTask;
          setViewingTask(null);
          setAttachingTask(t);
        }}
        onOpenEdit={() => {
          const t = viewingTask;
          setViewingTask(null);
          setEditingTask(t);
        }}
        onConvertToEvent={() => {
          const t = viewingTask;
          setViewingTask(null);
          setConvertingTask(t);
        }}
      />

      {/* Comments */}
      <TaskCommentsDialog
        open={commentingTask != null}
        onOpenChange={(o) => !o && setCommentingTask(null)}
        task={commentingTask}
        members={members}
        isGroupOwner={isOwner}
      />

      {/* Attachments */}
      <TaskAttachmentsDialog
        open={attachingTask != null}
        onOpenChange={(o) => !o && setAttachingTask(null)}
        task={attachingTask}
        members={members}
        isGroupOwner={isOwner}
      />

      {/* Edit */}
      <TaskFormDialog
        open={editingTask != null}
        onOpenChange={(o) => !o && setEditingTask(null)}
        groupId={groupId}
        members={members}
        task={editingTask}
      />

      {/* Convert to event (A8) */}
      <EventFromTaskDialog
        open={convertingTask != null}
        onOpenChange={(o) => !o && setConvertingTask(null)}
        task={convertingTask}
        members={members}
      />
    </>
  );
}

interface ColumnProps {
  status: StatusOut | null;
  tasks: TaskOut[];
  workflow: import('@/lib/types/api').WorkflowOut;
  members: import('@/lib/types/api').GroupMemberOut[];
  canModifyFn: (task: TaskOut) => boolean;
  countsByTask: import('@/lib/types/api').TaskCounters;
  onView: (task: TaskOut) => void;
  onComments: (task: TaskOut) => void;
  onAttach: (task: TaskOut) => void;
  onEdit: (task: TaskOut) => void;
}

function KanbanColumn({
  status,
  tasks,
  workflow,
  members,
  canModifyFn,
  countsByTask,
  onView,
  onComments,
  onAttach,
  onEdit,
}: ColumnProps) {
  return (
    <div className="shrink-0 w-72 sm:w-80 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="size-2.5 shrink-0 rounded-sm"
            style={{
              backgroundColor:
                status?.color ?? 'hsl(var(--foreground) / 0.4)',
            }}
            aria-hidden
          />
          <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-foreground/85 truncate">
            {status?.name ?? 'Без статуса'}
          </h3>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground tabular-nums shrink-0">
          {tasks.length}
        </span>
      </div>

      {/* Cards */}
      <div className="flex-1 space-y-2 min-h-[12rem]">
        {tasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            workflow={workflow}
            members={members}
            canModify={canModifyFn(task)}
            counts={countsByTask[task.id]}
            onView={onView}
            onComments={onComments}
            onAttach={onAttach}
            onEdit={onEdit}
          />
        ))}
        {tasks.length === 0 && (
          <div className="border border-dashed border-foreground/20 rounded-sm p-4 text-center text-xs text-muted-foreground italic">
            Пусто
          </div>
        )}
      </div>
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
