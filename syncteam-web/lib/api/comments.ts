import { api } from './client';
import type { CommentCreate, CommentOut } from '@/lib/types/api';

/**
 * Комментарии к задачам.
 *
 * Бэк не поддерживает редактирование (PATCH/PUT отсутствует) — это
 * сознательное MVP-ограничение, как в большинстве трекеров. Можно только
 * добавить и удалить.
 *
 * Удаление: автор комментария или owner группы (бэк сам проверит).
 */

export async function listComments(taskId: string): Promise<CommentOut[]> {
  const { data } = await api.get<CommentOut[]>(
    `/api/v1/tasks/${taskId}/comments`,
  );
  return data;
}

export async function addComment(
  taskId: string,
  payload: CommentCreate,
): Promise<CommentOut> {
  const { data } = await api.post<CommentOut>(
    `/api/v1/tasks/${taskId}/comments`,
    payload,
  );
  return data;
}

export async function deleteComment(
  taskId: string,
  commentId: string,
): Promise<void> {
  await api.delete(`/api/v1/tasks/${taskId}/comments/${commentId}`);
}
