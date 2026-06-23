'use client';

import { AlertTriangle } from 'lucide-react';

import { cn } from '@/lib/utils';

interface FieldErrorProps {
  message?: string;
  className?: string;
}

export function FieldError({ message, className }: FieldErrorProps) {
  if (!message) return null;
  return (
    <p
      className={cn(
        'flex items-start gap-1.5 font-mono text-xs text-destructive animate-fade-in pt-0.5',
        className,
      )}
      role="alert"
    >
      <AlertTriangle className="size-3 mt-0.5 shrink-0" aria-hidden />
      <span>{message}</span>
    </p>
  );
}
