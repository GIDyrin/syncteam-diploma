import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Объединяет классы Tailwind, разруливая конфликты через tailwind-merge.
 * Стандартный helper для shadcn/ui-паттерна.
 *
 * @example
 *   cn('px-4', condition && 'px-2') // → 'px-2' (последний выигрывает)
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
