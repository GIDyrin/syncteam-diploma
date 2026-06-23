'use client';

import { create } from 'zustand';

/**
 * Хранилище пользовательской настройки размера текста.
 */

export type TextScale = 'normal' | 'large' | 'xl';

const SCALE_VALUES: Record<TextScale, number> = {
  normal: 1,
  large: 1.12,   // ~19px base
  xl: 1.25,      // ~21px base
};

const STORAGE_KEY = 'syncteam:textScale';

interface State {
  scale: TextScale;
  setScale: (scale: TextScale) => void;
}

export const useTextScaleStore = create<State>((set) => ({
  scale: 'normal',
  setScale: (scale) => {
    set({ scale });
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, scale);
        applyTextScale(scale);
      } catch {
        /* ignore */
      }
    }
  },
}));

/** Применяет масштаб к <html> через CSS-переменную. */
export function applyTextScale(scale: TextScale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty(
    '--text-scale',
    String(SCALE_VALUES[scale]),
  );
}

/** Читает сохранённое значение из localStorage. */
export function readSavedTextScale(): TextScale {
  if (typeof window === 'undefined') return 'normal';
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'large' || raw === 'xl' || raw === 'normal') return raw;
  } catch {
    /* ignore */
  }
  return 'normal';
}
