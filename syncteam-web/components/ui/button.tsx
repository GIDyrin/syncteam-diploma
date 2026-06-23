'use client';

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';


const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm ' +
    'transition-all duration-150 ease-out ' +
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ' +
    'disabled:pointer-events-none disabled:opacity-50 ' +
    '[&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground text-sm font-medium ' +
          'hover:bg-primary/90 active:translate-y-px',
        terracotta:
          'bg-[hsl(var(--terracotta))] text-white ' +
          'font-mono uppercase tracking-[0.14em] text-[13px] font-semibold ' +
          'shadow-[0_1px_0_0_hsl(var(--terracotta-ink))] ' +
          'hover:bg-[hsl(var(--terracotta-ink))] ' +
          'active:translate-y-px active:shadow-none',
        destructive:
          'bg-destructive text-destructive-foreground text-sm font-medium ' +
          'hover:bg-destructive/90',
        outline:
          'border border-foreground/30 bg-transparent text-sm font-medium ' +
          'hover:bg-foreground/5 hover:border-foreground/50',
        secondary:
          'bg-secondary text-secondary-foreground text-sm font-medium ' +
          'hover:bg-secondary/70',
        ghost:
          'text-sm font-medium hover:bg-foreground/5',
        link:
          'text-foreground underline-offset-4 hover:underline ' +
          'decoration-foreground/30 hover:decoration-foreground text-sm font-medium',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-9 px-3 text-xs',
        lg: 'h-12 px-6',
        icon: 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
