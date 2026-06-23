'use client';

import { Check, Type } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTextScaleStore, type TextScale } from '@/lib/stores/text-scale';
import { cn } from '@/lib/utils';

const OPTIONS: { value: TextScale; label: string; sample: string }[] = [
  { value: 'normal', label: 'Обычный', sample: 'Aa' },
  { value: 'large', label: 'Крупнее', sample: 'Aa' },
  { value: 'xl', label: 'Максимум', sample: 'Aa' },
];

/**
 * Переключатель размера текста — dropdown в шапке.
 */
export function TextScaleToggle() {
  const scale = useTextScaleStore((s) => s.scale);
  const setScale = useTextScaleStore((s) => s.setScale);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        title="Размер текста"
        aria-label="Размер текста"
        className="
          inline-flex items-center justify-center size-9 rounded-sm
          text-muted-foreground hover:text-foreground hover:bg-foreground/5
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas
          transition-colors
        "
      >
        <Type className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[12rem]">
        <DropdownMenuLabel>Размер текста</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {OPTIONS.map((opt) => {
          const isActive = scale === opt.value;
          return (
            <DropdownMenuItem
              key={opt.value}
              onClick={() => setScale(opt.value)}
              className={cn(
                'justify-between gap-3',
                isActive && 'bg-foreground/5',
              )}
            >
              <span className="flex items-center gap-3">
                <span
                  className="font-semibold text-foreground"
                  style={{
                    fontSize:
                      opt.value === 'normal'
                        ? '14px'
                        : opt.value === 'large'
                        ? '17px'
                        : '20px',
                  }}
                  aria-hidden
                >
                  {opt.sample}
                </span>
                <span>{opt.label}</span>
              </span>
              {isActive && (
                <Check className="size-3.5 text-[hsl(var(--terracotta))]" />
              )}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
