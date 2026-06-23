'use client';

import { useEffect } from 'react';
import { fetchEventSource } from '@microsoft/fetch-event-source';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { useAuthStore } from '@/lib/stores/auth';
import type { NotificationOut } from '@/lib/types/api';

/**
 * Хук для подписки на SSE-стрим уведомлений.
 *
 * Архитектура:
 *  - Использует @microsoft/fetch-event-source вместо нативного EventSource —
 *    последний не поддерживает кастомные заголовки, и Bearer-токен прицепить
 *    нельзя. fetch-event-source строит SSE поверх fetch() и пробрасывает headers.
 *  - Подписка живёт пока есть accessToken. На logout — AbortController.abort().
 *  - При смене токена (refresh-flow прислал новый) — старая подписка
 *    отменяется через cleanup useEffect'а, новая открывается с новым токеном.
 *  - При сетевых ошибках fetch-event-source сам переподключается с
 *    линейным backoff'ом — нам ничего настраивать не надо.
 *
 * События с бэка:
 *  - `unread_count` — JSON `{unread: N}`, отправляется при коннекте и
 *    после изменений. Обновляем react-query кеш счётчика.
 *  - `notification` — JSON-объект NotificationOut. Кладём в начало списка
 *    в кеше + показываем toast.
 */
export function useNotificationsStream() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!accessToken) return;

    const ctrl = new AbortController();

    fetchEventSource('/api/v1/notifications/stream', {
      signal: ctrl.signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      // openWhenHidden=true — не закрывать стрим когда вкладка скрыта.
      // По умолчанию fetch-event-source закрывает на visibilitychange,
      // но для уведомлений мы хотим получать апдейты даже фоном
      // (тогда при переключении на вкладку badge сразу актуальный).
      openWhenHidden: true,

      async onopen(response) {
        if (response.ok) return;
        // 401 — токен протух. Не пытаемся заново — пусть refresh-flow
        // через axios обновит токен, useEffect переоткроет stream.
        // Любые другие ошибки логируем и закрываем — пусть переподключится.
        if (response.status === 401) {
          ctrl.abort();
          return;
        }
        // 4xx (кроме 401) — клиентская ошибка, заново коннектиться смысла нет
        if (response.status >= 400 && response.status < 500) {
          ctrl.abort();
          return;
        }
        // 5xx — fetch-event-source сам переподключится
      },

      onmessage(msg) {
        if (msg.event === 'unread_count') {
          try {
            const parsed = JSON.parse(msg.data) as { unread: number };
            queryClient.setQueryData(
              ['notifications', 'unread-count'],
              parsed,
            );
          } catch {
            /* ignore malformed */
          }
          return;
        }

        if (msg.event === 'notification') {
          try {
            const notif = JSON.parse(msg.data) as NotificationOut;

            // Кладём в начало кешированного списка.
            // Если кеш пустой (юзер не открывал dropdown) — пропускаем,
            // следующий fetch и так подтянет актуальные данные.
            queryClient.setQueryData<NotificationOut[]>(
              ['notifications', 'list'],
              (prev) => (prev ? [notif, ...prev] : prev),
            );

            // Инкрементим счётчик. Если кеш пустой — следующий запрос
            // через REST подтянет актуальное число.
            queryClient.setQueryData<{ unread: number }>(
              ['notifications', 'unread-count'],
              (prev) => ({ unread: (prev?.unread ?? 0) + 1 }),
            );

            // Toast — для real-time feedback'а. Без description чтобы
            // не загромождать экран длинными body.
            toast(notif.title, {
              description: notif.body,
            });
          } catch {
            /* ignore malformed */
          }
          return;
        }
      },

      onerror(err) {
        // По умолчанию fetch-event-source ретраит после ошибки.
        // Если эту функцию throw'ить — переподключение остановится.
        // Мы НЕ throw'им — пусть пытается. Лог в консоль для дебага.
        // eslint-disable-next-line no-console
        console.warn('[notifications/sse] error', err);
      },
    }).catch((err) => {
      if (err.name === 'AbortError') return;
      // eslint-disable-next-line no-console
      console.warn('[notifications/sse] failed', err);
    });

    return () => {
      ctrl.abort();
    };
  }, [accessToken, queryClient]);
}
