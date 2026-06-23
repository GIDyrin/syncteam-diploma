import { cn } from '@/lib/utils';

export function LogoMark({
  size = 24,
  className,
  ariaLabel = 'SyncTeam',
}: {
  size?: number;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-label={ariaLabel}
      role="img"
      className={className}
    >
      {/* Верхняя стрелка: горизонталь сверху, поворот вправо,
          спуск вдоль правой стороны, наконечник смотрит вниз */}
      <path
        d="M3 5 H19 V14"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      <path
        d="M15.5 12 L19 15.5 L22.5 12"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />

      {/* Нижняя стрелка: горизонталь снизу, поворот влево,
          подъём вдоль левой стороны, наконечник смотрит вверх */}
      <path
        d="M21 19 H5 V10"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      <path
        d="M8.5 12 L5 8.5 L1.5 12"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

/**
 * Фирменный wordmark: знак + название.
 * Шрифт — моноширинный, верхний регистр, разреженный трекинг —
 * как табличка-штамп на промышленном корпусе. Слэш в середине —
 * технический акцент, отсылает к синтаксису путей.
 */
export function Wordmark({
  className,
  size = 'md',
}: {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const cfg = {
    sm: { mark: 20, text: 'text-base', gap: 'gap-2.5' },
    md: { mark: 26, text: 'text-lg', gap: 'gap-3' },
    lg: { mark: 34, text: 'text-2xl', gap: 'gap-3.5' },
  }[size];

  return (
    <div className={cn('flex items-center', cfg.gap, className)}>
      <LogoMark
        size={cfg.mark}
        className="text-[hsl(var(--terracotta))]"
      />
      <span
        className={cn(
          'font-mono font-medium tracking-[0.04em] text-foreground leading-none',
          cfg.text,
        )}
      >
        SYNC<span className="text-[hsl(var(--terracotta))]">/</span>TEAM
      </span>
    </div>
  );
}

/**
 * Только знак, без текста — для маленьких мест (favicon-области, бейджи).
 */
export function BrandMark({
  size = 16,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <LogoMark
      size={size}
      className={cn('text-[hsl(var(--terracotta))]', className)}
    />
  );
}
