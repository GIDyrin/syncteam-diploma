import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

/**
 * Badge — компактные тэги для статусов, ролей, метаданных.
 * Все варианты в monospace и uppercase, как технические маркировки.
 */
const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 ' +
    'font-mono text-[10px] uppercase tracking-[0.14em] font-medium ' +
    'transition-colors',
  {
    variants: {
      variant: {
        default:
          'border-foreground/20 bg-foreground/5 text-foreground/80',
        terracotta:
          'border-[hsl(var(--terracotta))]/30 bg-[hsl(var(--terracotta))]/8 text-[hsl(var(--terracotta-ink))]',
        outline: 'border-foreground/30 bg-transparent text-foreground/80',
        muted:
          'border-foreground/15 bg-transparent text-muted-foreground',
        success:
          'border-emerald-700/30 bg-emerald-700/8 text-emerald-800',
        warning:
          'border-amber-700/30 bg-amber-700/8 text-amber-800',
        destructive:
          'border-destructive/30 bg-destructive/8 text-destructive',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
