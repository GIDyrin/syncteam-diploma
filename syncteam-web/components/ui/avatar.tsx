'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Универсальный аватар.
 *
 * Если у пользователя есть `avatar_url` — рендерит `<img>` с fallback'ом
 * на инициал, если изображение не загрузилось (404 / ошибка сети).
 * Если URL'а нет — сразу показывает инициал в моноширинной типографике
 * на нейтральном фоне.
 *
 * URL аватара backend отдаёт как `/api/v1/users/avatars/<uuid>.webp` —
 * это путь от gateway'я, поэтому ему не нужен base URL: браузер пойдёт
 * по тому же origin, что и текущая страница (через nginx → user_service).
 */
type AvatarUserShape = {
  id: string;
  login: string;
  name?: string | null;
  avatar_url?: string | null;
};

interface AvatarProps {
  user: AvatarUserShape;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeMap = {
  sm: { px: 32, text: 'text-xs' },
  md: { px: 40, text: 'text-sm' },
  lg: { px: 56, text: 'text-lg' },
  xl: { px: 96, text: 'text-3xl' },
} as const;

export function Avatar({ user, size = 'md', className }: AvatarProps) {
  const [errored, setErrored] = useState(false);
  const cfg = sizeMap[size];
  const initial = (user.name ?? user.login).charAt(0).toUpperCase();

  const showImage = user.avatar_url && !errored;

  return (
    <div
      className={cn(
        'shrink-0 inline-flex items-center justify-center overflow-hidden',
        'border border-foreground/20 bg-foreground/5 rounded-sm',
        'font-mono font-semibold tracking-wide text-foreground/85',
        cfg.text,
        className,
      )}
      style={{ width: cfg.px, height: cfg.px }}
      aria-hidden
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={user.avatar_url!}
          alt=""
          width={cfg.px}
          height={cfg.px}
          loading="lazy"
          onError={() => setErrored(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
}
