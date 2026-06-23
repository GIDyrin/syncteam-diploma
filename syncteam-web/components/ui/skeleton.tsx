import { cn } from '@/lib/utils';

/**
 * Skeleton placeholder для loading states.
 * Использует pulse-анимацию tailwind вместо shimmer — менее отвлекающе.
 */
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-sm bg-foreground/8',
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
