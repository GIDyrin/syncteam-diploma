import { api } from './client';
import type {
  AccessTokenOnly,
  UserCreate,
  UserOut,
  UserUpdate,
} from '@/lib/types/api';

/**
 * Эндпойнты аутентификации.
 *
 * ВАЖНО: `login` использует OAuth2 form-data (`username`, `password`),
 * как требует FastAPI's `OAuth2PasswordRequestForm`. Поле называется
 * `username`, но в SyncTeam'е туда идёт `login` (не email).
 *
 * Refresh и logout не требуют тела — refresh-токен берётся из httpOnly cookie.
 */

/** Регистрация. Возвращает профиль, но НЕ логинит — нужен отдельный /login. */
export async function register(payload: UserCreate): Promise<UserOut> {
  const { data } = await api.post<UserOut>(
    '/api/v1/auth/register',
    payload,
    {
      headers: { 'Content-Type': 'application/json' },
    },
  );
  return data;
}

/** Логин по login+password. Сервер ставит refresh_token cookie. */
export async function login(
  loginName: string,
  password: string,
): Promise<AccessTokenOnly> {
  const form = new URLSearchParams();
  form.append('username', loginName);
  form.append('password', password);

  const { data } = await api.post<AccessTokenOnly>(
    '/api/v1/auth/login',
    form,
    {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    },
  );
  return data;
}

/** Logout — сервер сам сотрёт cookie и отзовёт refresh в Redis. */
export async function logout(): Promise<void> {
  await api.post('/api/v1/auth/logout');
}

/** Текущий пользователь — для bootstrap'а после refresh. */
export async function getCurrentUser(): Promise<UserOut> {
  const { data } = await api.get<UserOut>('/api/v1/users/me');
  return data;
}

/**
 * Загрузить аватар (multipart/form-data).
 * Бэк сам ресайзит в квадрат AVATAR_SIZE_PX и конвертирует в WebP.
 * Поддерживаемые форматы: JPEG / PNG / WEBP, до 5 MB.
 */
export async function uploadAvatar(file: File): Promise<UserOut> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post<UserOut>(
    '/api/v1/users/me/avatar',
    form,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
    },
  );
  return data;
}

/** Удалить аватар. Возвращает обновлённый профиль. */
export async function deleteAvatar(): Promise<UserOut> {
  const { data } = await api.delete<UserOut>('/api/v1/users/me/avatar');
  return data;
}

export async function updateProfile(payload: UserUpdate): Promise<UserOut> {
  const { data } = await api.patch<UserOut>('/api/v1/users/me', payload);
  return data;
}
