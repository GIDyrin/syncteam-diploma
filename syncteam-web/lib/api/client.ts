import axios, {
  AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios';

import { useAuthStore } from '@/lib/stores/auth';
import type { AccessTokenOnly, ApiError } from '@/lib/types/api';

/**
 * Axios-клиент для разговора с API gateway.
 *
 * Архитектура:
 *  - Все запросы идут через `/api/v1/*` — gateway сам маршрутизирует
 *    на user_service / task_service / calendar_service / notification_service
 *  - withCredentials: true — отправляем httpOnly cookie с refresh-токеном
 *    (cookie выставляется на путь /api/v1/auth)
 *  - request interceptor: подтягивает access-токен из Zustand
 *  - response interceptor: на 401 пытается /auth/refresh, потом ретраит
 *
 * NB: refresh-вызов делается ОДИН раз на серию параллельных 401 —
 * остальные ждут результата через `refreshPromise`.
 */

const BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8080';

export const api: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  withCredentials: true, // для refresh_token cookie
  headers: {
    Accept: 'application/json',
  },
});

// ===== Request: Bearer access token =====

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = useAuthStore.getState().accessToken;
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ===== Response: 401 → refresh → retry =====

interface RetryableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

let refreshPromise: Promise<string | null> | null = null;

async function performRefresh(): Promise<string | null> {
  try {
    // ВАЖНО: используем raw axios, не наш `api` — иначе попадём в петлю
    // при ошибке refresh'а (401 → refresh → 401 → refresh → ...).
    const { data } = await axios.post<AccessTokenOnly>(
      `${BASE_URL}/api/v1/auth/refresh`,
      null,
      { withCredentials: true },
    );
    useAuthStore.getState().setAccessToken(data.access_token, data.expires_in);
    return data.access_token;
  } catch {
    useAuthStore.getState().clear();
    return null;
  }
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiError>) => {
    const original = error.config as RetryableConfig | undefined;

    // Не пытаемся рефрешить, если:
    //  - это сам /auth/refresh упал
    //  - это login/register/logout
    //  - уже была попытка ретрая
    const url = original?.url ?? '';
    const isAuthEndpoint =
      url.includes('/auth/refresh') ||
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/logout');

    if (
      error.response?.status === 401 &&
      original &&
      !original._retry &&
      !isAuthEndpoint
    ) {
      original._retry = true;

      // Сериализуем все одновременные refresh'ы в одну попытку
      refreshPromise ??= performRefresh().finally(() => {
        refreshPromise = null;
      });
      const newToken = await refreshPromise;

      if (newToken) {
        if (original.headers) {
          original.headers.Authorization = `Bearer ${newToken}`;
        }
        return api(original);
      }
    }

    return Promise.reject(error);
  },
);

/**
 * Достаёт человекочитаемое сообщение из FastAPI-ошибки.
 * FastAPI возвращает либо `detail: string`, либо массив validation errors.
 */
export function extractErrorMessage(error: unknown): string {
  if (axios.isAxiosError<ApiError>(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      return detail.map((e) => e.msg).join('; ');
    }
    if (error.message) return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Неизвестная ошибка';
}
