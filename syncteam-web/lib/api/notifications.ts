import { api } from './client';
import type { NotificationOut, UnreadCount } from '@/lib/types/api';

/**
 * REST API уведомлений. SSE-стрим — отдельно, в lib/notifications-stream.ts:
 * EventSource не умеет в Bearer-заголовки, поэтому SSE использует
 * @microsoft/fetch-event-source с тем же interceptor-pattern'ом.
 */

interface ListParams {
  onlyUnread?: boolean;
  limit?: number;
}

export async function listNotifications(
  params: ListParams = {},
): Promise<NotificationOut[]> {
  const { data } = await api.get<NotificationOut[]>(
    '/api/v1/notifications',
    {
      params: {
        only_unread: params.onlyUnread,
        limit: params.limit,
      },
    },
  );
  return data;
}

export async function getUnreadCount(): Promise<UnreadCount> {
  const { data } = await api.get<UnreadCount>(
    '/api/v1/notifications/unread-count',
  );
  return data;
}

export async function markRead(notificationId: string): Promise<void> {
  await api.post(`/api/v1/notifications/${notificationId}/read`);
}

/** Возвращает количество непрочитанных, которые были помечены прочитанными. */
export async function markAllRead(): Promise<UnreadCount> {
  const { data } = await api.post<UnreadCount>(
    '/api/v1/notifications/read-all',
  );
  return data;
}

export async function deleteNotification(
  notificationId: string,
): Promise<void> {
  await api.delete(`/api/v1/notifications/${notificationId}`);
}
