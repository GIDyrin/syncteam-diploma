'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { Toaster } from 'sonner';
import axios from 'axios';

import { useAuthStore } from '@/lib/stores/auth';
import { useNotificationsStream } from '@/lib/notifications-stream';
import {
  applyTextScale,
  readSavedTextScale,
  useTextScaleStore,
} from '@/lib/stores/text-scale';
import type { AccessTokenOnly, UserOut } from '@/lib/types/api';

/**
 * Bootstrap-обработчик: при первой загрузке приложения пробуем тихо
 * получить access-токен через /auth/refresh (он использует httpOnly cookie).
 * Если получилось — сразу подтягиваем профиль. Если нет — пользователь
 * не залогинен, идём дальше.
 *
 * Делаем "сырым" axios (не через client.ts), чтобы не зависеть от
 * accessToken'а в interceptor'е и не попадать в петлю.
 */
function useAuthBootstrap() {
  const setAccessToken = useAuthStore((s) => s.setAccessToken);
  const setUser = useAuthStore((s) => s.setUser);
  const markBootstrapped = useAuthStore((s) => s.markBootstrapped);
  const hasRun = useRef(false);

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;

    const baseURL =
      process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8080';

    (async () => {
      try {
        const refreshResp = await axios.post<AccessTokenOnly>(
          `${baseURL}/api/v1/auth/refresh`,
          null,
          { withCredentials: true },
        );
        setAccessToken(
          refreshResp.data.access_token,
          refreshResp.data.expires_in,
        );

        const meResp = await axios.get<UserOut>(
          `${baseURL}/api/v1/users/me`,
          {
            withCredentials: true,
            headers: {
              Authorization: `Bearer ${refreshResp.data.access_token}`,
            },
          },
        );
        setUser(meResp.data);
      } catch {
        // нет cookie / она просрочена — это нормально для гостя
      } finally {
        markBootstrapped();
      }
    })();
  }, [setAccessToken, setUser, markBootstrapped]);
}

function Bootstrap({ children }: { children: ReactNode }) {
  useAuthBootstrap();
  useNotificationsStream();

  // Hydrate text-scale из localStorage на старте.
  // useEffect — потому что localStorage недоступен на SSR.
  useEffect(() => {
    const saved = readSavedTextScale();
    applyTextScale(saved);
    if (saved !== 'normal') {
      // обновим store, чтобы UI-переключатель показал правильное значение,
      // но без повторной записи в localStorage (там уже есть)
      useTextScaleStore.setState({ scale: saved });
    }
  }, []);

  return <>{children}</>;
}

export function Providers({ children }: { children: ReactNode }) {
  // QueryClient в state — чтобы не пересоздавался на каждый рендер
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            retry: (failureCount, error) => {
              // не ретраим 4xx (включая 401) — это бессмысленно
              if (axios.isAxiosError(error) && error.response) {
                const s = error.response.status;
                if (s >= 400 && s < 500) return false;
              }
              return failureCount < 2;
            },
            refetchOnWindowFocus: false,
          },
          mutations: {
            retry: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <Bootstrap>{children}</Bootstrap>
      <Toaster
        position="top-right"
        toastOptions={{
          classNames: {
            toast:
              'font-sans border border-foreground/10 shadow-lg !bg-card !text-card-foreground',
            description: 'text-muted-foreground',
            actionButton: '!bg-primary !text-primary-foreground',
          },
        }}
      />
    </QueryClientProvider>
  );
}
