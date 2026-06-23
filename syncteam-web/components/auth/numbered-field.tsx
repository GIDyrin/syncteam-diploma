'use client';

import type { ReactNode } from 'react';

import { Label } from '@/components/ui/label';
import { FieldError } from '@/components/ui/field-error';
import { cn } from '@/lib/utils';

export function NumberedField({
  index,
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  /** Номер поля (выводится как "№ 01") */
  index: number;
  /** Заголовок поля — короткий, в caps */
  label: string;
  /** Опциональная подсказка справа от лейбла, italic-serif */
  hint?: string;
  /** Сообщение об ошибке (если есть) */
  error?: string;
  htmlFor: string;
  children: ReactNode;
  className?: string;
}) {
  const num = String(index).padStart(2, '0');
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <span className="text-[10px] stencil text-muted-foreground/80 tabular-nums shrink-0">
            № {num}
          </span>
          <Label htmlFor={htmlFor} className="truncate">
            {label}
          </Label>
        </div>
        {hint && (
          <span className="font-serif italic text-xs text-muted-foreground/70 shrink-0">
            {hint}
          </span>
        )}
      </div>
      {children}
      <FieldError message={error} />
    </div>
  );
}
