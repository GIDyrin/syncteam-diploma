import { api } from './client';
import type {
  StatusCreate,
  StatusOut,
  StatusUpdate,
  TagCreate,
  TagOut,
  TagUpdate,
  TaskCounters,
  TaskCreate,
  TaskOut,
  TaskUpdate,
  TransitionCreate,
  TransitionOut,
  WorkflowOut,
} from '@/lib/types/api';

/**
 * task_service эндпойнты.
 *
 * Все требуют Bearer-токен. Для большинства операций нужен membership
 * в группе. Editing требует роль автора задачи или owner'а группы —
 * это проверяется на бэке, фронт честно показывает что разрешено
 * (но финальное слово — за бэком, который вернёт 403).
 */

// ===== Workflow =====

export async function getWorkflow(groupId: string): Promise<WorkflowOut> {
  const { data } = await api.get<WorkflowOut>(
    `/api/v1/workflows/${groupId}`,
  );
  return data;
}

/** Создать дефолтный workflow для группы (только owner). Идемпотентно. */
export async function initWorkflow(groupId: string): Promise<WorkflowOut> {
  const { data } = await api.post<WorkflowOut>(
    `/api/v1/workflows/${groupId}/init`,
  );
  return data;
}

// ===== Statuses (только owner) =====

export async function createStatus(
  groupId: string,
  payload: StatusCreate,
): Promise<StatusOut> {
  const { data } = await api.post<StatusOut>(
    `/api/v1/workflows/${groupId}/statuses`,
    payload,
  );
  return data;
}

export async function updateStatus(
  groupId: string,
  statusId: string,
  payload: StatusUpdate,
): Promise<StatusOut> {
  const { data } = await api.patch<StatusOut>(
    `/api/v1/workflows/${groupId}/statuses/${statusId}`,
    payload,
  );
  return data;
}

/**
 * Удалить статус. Если задан `reassignTo` — все задачи в этом статусе
 * будут переведены в указанный целевой; иначе у них status_id обнулится
 * (FK ON DELETE SET NULL на бэке).
 */
export async function deleteStatus(
  groupId: string,
  statusId: string,
  reassignTo?: string,
): Promise<void> {
  await api.delete(`/api/v1/workflows/${groupId}/statuses/${statusId}`, {
    params: reassignTo ? { reassign_to: reassignTo } : undefined,
  });
}

// ===== Transitions (только owner) =====

export async function createTransition(
  groupId: string,
  payload: TransitionCreate,
): Promise<TransitionOut> {
  const { data } = await api.post<TransitionOut>(
    `/api/v1/workflows/${groupId}/transitions`,
    payload,
  );
  return data;
}

export async function deleteTransition(
  groupId: string,
  transitionId: string,
): Promise<void> {
  await api.delete(
    `/api/v1/workflows/${groupId}/transitions/${transitionId}`,
  );
}

// ===== Tasks =====

export async function listTasks(params: {
  groupId: string;
  statusId?: string;
  assigneeId?: string;
  tagId?: string;
}): Promise<TaskOut[]> {
  const { data } = await api.get<TaskOut[]>('/api/v1/tasks', {
    params: {
      group_id: params.groupId,
      status_id: params.statusId,
      assignee_id: params.assigneeId,
      tag_id: params.tagId,
    },
  });
  return data;
}

export async function getTask(taskId: string): Promise<TaskOut> {
  const { data } = await api.get<TaskOut>(`/api/v1/tasks/${taskId}`);
  return data;
}

export async function createTask(payload: TaskCreate): Promise<TaskOut> {
  const { data } = await api.post<TaskOut>('/api/v1/tasks', payload);
  return data;
}

export async function updateTask(
  taskId: string,
  payload: TaskUpdate,
): Promise<TaskOut> {
  const { data } = await api.patch<TaskOut>(
    `/api/v1/tasks/${taskId}`,
    payload,
  );
  return data;
}

export async function deleteTask(taskId: string): Promise<void> {
  await api.delete(`/api/v1/tasks/${taskId}`);
}

/** Сменить статус с проверкой по workflow на бэке. */
export async function changeTaskStatus(
  taskId: string,
  statusId: string,
): Promise<TaskOut> {
  const { data } = await api.post<TaskOut>(
    `/api/v1/tasks/${taskId}/status`,
    { status_id: statusId },
  );
  return data;
}

// ===== Counters =====

/**
 * Один батч-запрос на все задачи группы — возвращает мапу
 * `{task_id: {comments_count, attachments_count}}`. Если у задачи
 * нет ни одного комментария / вложения, её не будет в ответе.
 */
export async function getTaskCounters(
  groupId: string,
): Promise<TaskCounters> {
  const { data } = await api.get<TaskCounters>(
    '/api/v1/tasks/counters',
    { params: { group_id: groupId } },
  );
  return data;
}

// ===== Tags (только owner на write, member на read) =====

export async function listTags(groupId: string): Promise<TagOut[]> {
  const { data } = await api.get<TagOut[]>(
    `/api/v1/workflows/${groupId}/tags`,
  );
  return data;
}

export async function createTag(
  groupId: string,
  payload: TagCreate,
): Promise<TagOut> {
  const { data } = await api.post<TagOut>(
    `/api/v1/workflows/${groupId}/tags`,
    payload,
  );
  return data;
}

export async function updateTag(
  groupId: string,
  tagId: string,
  payload: TagUpdate,
): Promise<TagOut> {
  const { data } = await api.patch<TagOut>(
    `/api/v1/workflows/${groupId}/tags/${tagId}`,
    payload,
  );
  return data;
}

export async function deleteTag(
  groupId: string,
  tagId: string,
): Promise<void> {
  await api.delete(`/api/v1/workflows/${groupId}/tags/${tagId}`);
}
