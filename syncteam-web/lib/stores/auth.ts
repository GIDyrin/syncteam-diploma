import { create } from 'zustand';

import type { UserOut } from '@/lib/types/api';

/**
 * Auth store. Только in-memory — никакого localStorage.
 *
 * Архитектурное решение из ТЗ:
 *  - Access-токен живёт в памяти (Zustand) → недоступен для XSS
 *  - Refresh-токен живёт в httpOnly cookie на стороне backend → недоступен для JS
 *  - При перезагрузке страницы access теряется → бутстрап через /auth/refresh
 *
 * `expiresAt` храним как timestamp в ms — пригодится для проактивного
 * refresh'а (за минуту до истечения), но в MVP полагаемся на 401 → refresh.
 */
interface AuthState {
  accessToken: string | null;
  expiresAt: number | null;
  user: UserOut | null;
  hasBootstrapped: boolean;

  setAccessToken: (token: string, expiresIn: number) => void;
  setUser: (user: UserOut | null) => void;
  markBootstrapped: () => void;
  clear: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  expiresAt: null,
  user: null,
  hasBootstrapped: false,

  setAccessToken: (token, expiresIn) =>
    set({
      accessToken: token,
      expiresAt: Date.now() + expiresIn * 1000,
    }),

  setUser: (user) => set({ user }),

  markBootstrapped: () => set({ hasBootstrapped: true }),

  clear: () =>
    set({
      accessToken: null,
      expiresAt: null,
      user: null,
      hasBootstrapped: true, // bootstrap всё равно прошёл, просто без сессии
    }),
}));

// Селекторы — чтобы компоненты не пересчитывались на каждое изменение стора
export const selectIsAuthed = (state: AuthState) =>
  state.accessToken !== null && state.user !== null;
