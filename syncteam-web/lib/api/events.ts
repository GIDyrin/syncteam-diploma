import { api } from './client';
import type {
  AvailabilitySlot,
  EventCreate,
  EventFromTask,
  EventOut,
  EventUpdate,
  RsvpStatus,
} from '@/lib/types/api';

/**
 * calendar_service эндпойнты.
 *
 * Все требуют Bearer-токен. Доступ:
 *  - просмотр / список → любой member группы
 *  - создание события → любой member, creator автоматически = текущий user
 *  - изменение / удаление → creator события или owner группы
 *  - RSVP → только invited user
 */

interface ListEventsParams {
  groupId: string;
  /** ISO-строка. Если задана — вернутся события, у которых end_time > from. */
  from?: string;
  /** ISO-строка. Если задана — вернутся события, у которых start_time < to. */
  to?: string;
}

export async function listEvents(
  params: ListEventsParams,
): Promise<EventOut[]> {
  const { data } = await api.get<EventOut[]>('/api/v1/events', {
    params: {
      group_id: params.groupId,
      from: params.from,
      to: params.to,
    },
  });
  return data;
}

export async function getEvent(eventId: string): Promise<EventOut> {
  const { data } = await api.get<EventOut>(`/api/v1/events/${eventId}`);
  return data;
}

export async function createEvent(payload: EventCreate): Promise<EventOut> {
  const { data } = await api.post<EventOut>('/api/v1/events', payload);
  return data;
}

export async function createEventFromTask(
  payload: EventFromTask,
): Promise<EventOut> {
  const { data } = await api.post<EventOut>(
    '/api/v1/events/from-task',
    payload,
  );
  return data;
}

export async function updateEvent(
  eventId: string,
  payload: EventUpdate,
): Promise<EventOut> {
  const { data } = await api.patch<EventOut>(
    `/api/v1/events/${eventId}`,
    payload,
  );
  return data;
}

export async function deleteEvent(eventId: string): Promise<void> {
  await api.delete(`/api/v1/events/${eventId}`);
}

/** Поставить/изменить свой RSVP на событие, в которое тебя пригласили. */
export async function setRsvp(
  eventId: string,
  status: RsvpStatus,
): Promise<EventOut> {
  const { data } = await api.post<EventOut>(
    `/api/v1/events/${eventId}/rsvp`,
    { response_status: status },
  );
  return data;
}

/**
 * Проверить доступность участников в окне времени.
 * Используется при создании события — показать конфликты, если у кого-то
 * из приглашённых уже есть событие в этом окне.
 *
 * `excludeEventId` — при редактировании существующего события исключаем
 * его из проверки (иначе оно конфликтует само с собой).
 */
export async function checkAvailability(params: {
  groupId: string;
  userIds: string[];
  from: string;
  to: string;
  excludeEventId?: string;
}): Promise<AvailabilitySlot> {
  const { data } = await api.get<AvailabilitySlot>(
    '/api/v1/events/availability',
    {
      params: {
        group_id: params.groupId,
        user_ids: params.userIds,
        from: params.from,
        to: params.to,
        exclude_event_id: params.excludeEventId,
      },
      // axios сам сериализует массив user_ids как user_ids=a&user_ids=b — это
      // дефолт «brackets: false» в axios v1, что корректно для FastAPI's `Query(...)`.
      paramsSerializer: {
        indexes: null,
      },
    },
  );
  return data;
}
