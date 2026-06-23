'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /**
   * Если true, textarea сам растёт по содержимому. Используется для
   * длинных описаний (форма задачи), где фиксированный высоты + scroll
   * — это плохой UX.
   */
  autoGrow?: boolean;
  /** Максимальная высота при autoGrow, в px. По умолчанию 600. */
  maxHeight?: number;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, autoGrow, maxHeight = 600, onChange, ...props }, ref) => {
    const innerRef = React.useRef<HTMLTextAreaElement | null>(null);

    // Forward ref handling — мерджим внешний ref с нашим innerRef
    React.useImperativeHandle(
      ref,
      () => innerRef.current as HTMLTextAreaElement,
    );

    /**
     * Авто-рост: на каждом изменении (и при первом mount'е, для предзаполненных
     * значений) измеряем scrollHeight и применяем как height.
     * Высота ограничена maxHeight — после этого включается обычный scroll.
     */
    const recalc = React.useCallback(() => {
      if (!autoGrow) return;
      const el = innerRef.current;
      if (!el) return;
      el.style.height = 'auto';
      const next = Math.min(el.scrollHeight, maxHeight);
      el.style.height = `${next}px`;
    }, [autoGrow, maxHeight]);

    // Пересчёт при mount'е (для значений из react-hook-form's reset)
    // и когда меняется defaultValue / value
    React.useEffect(() => {
      recalc();
    }, [recalc, props.value, props.defaultValue]);

    return (
      <textarea
        ref={innerRef}
        onChange={(e) => {
          recalc();
          onChange?.(e);
        }}
        className={cn(
          'flex min-h-[80px] w-full rounded-sm border border-input bg-canvas px-3.5 py-2.5',
          'text-[0.95rem] leading-relaxed',
          'transition-colors',
          'placeholder:text-muted-foreground/55',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas focus-visible:border-foreground',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'aria-[invalid=true]:border-destructive',
          // если autoGrow — отключаем ручной resize-grip (он конфликтует с авто)
          autoGrow ? 'resize-none' : 'resize-y',
          className,
        )}
        style={autoGrow ? { overflow: 'hidden' } : undefined}
        {...props}
      />
    );
  },
);
Textarea.displayName = 'Textarea';

export { Textarea };
