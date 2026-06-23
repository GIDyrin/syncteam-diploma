'use client';

import { ReactNode, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ChevronRight, LogOut } from 'lucide-react';
import { toast } from 'sonner';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { LogoMark, Wordmark } from '@/components/brand/wordmark';
import { NotificationsBell } from '@/components/app/notifications-bell';
import { TextScaleToggle } from '@/components/app/text-scale-toggle';
import { useAuthStore } from '@/lib/stores/auth';
import { logout as logoutRequest } from '@/lib/api/auth';

/**
 * App shell — общий layout для всех авторизованных страниц.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasBootstrapped = useAuthStore((s) => s.hasBootstrapped);
  const clear = useAuthStore((s) => s.clear);

  useEffect(() => {
    if (hasBootstrapped && !accessToken) {
      router.replace('/login');
    }
  }, [hasBootstrapped, accessToken, router]);

  async function handleLogout() {
    try {
      await logoutRequest();
    } catch {
      /* ok */
    }
    clear();
    toast.success('Вы вышли из аккаунта.');
    router.replace('/login');
  }

  if (!hasBootstrapped || !accessToken) {
    return (
      <div className="min-h-svh flex items-center justify-center bg-graph-paper">
        <LogoMark
          size={28}
          className="text-[hsl(var(--terracotta))] animate-pulse"
        />
      </div>
    );
  }

  return (
    <div className="min-h-svh bg-graph-paper">
      <header className="border-b border-foreground/10 bg-canvas/95 sticky top-0 z-30">
        <div className="container flex items-center justify-between h-16">
          <Link
            href="/dashboard"
            aria-label="К дашборду"
            className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          >
            <Wordmark size="md" />
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <NotificationsBell />
            <TextScaleToggle />

            {user && (
              <Link
                href="/profile"
                className="
                  group flex items-center gap-2.5
                  pl-1.5 pr-2.5 sm:pr-3 py-1
                  border border-foreground/15 rounded-sm
                  bg-canvas hover:bg-foreground/5 hover:border-foreground/35
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas
                  transition-colors
                "
                title="Открыть профиль"
              >
                <Avatar user={user} size="sm" />
                <span className="hidden sm:inline text-sm font-medium text-foreground">
                  {user.name ?? user.login}
                </span>
                <ChevronRight
                  className="
                    size-3.5 text-muted-foreground/60
                    group-hover:text-[hsl(var(--terracotta))] group-hover:translate-x-0.5
                    transition-all
                  "
                  aria-hidden
                />
              </Link>
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              className="gap-1.5"
              title="Выйти"
            >
              <LogOut className="size-3.5" />
              <span className="hidden sm:inline">Выйти</span>
            </Button>
          </div>
        </div>
      </header>

      <main>{children}</main>
    </div>
  );
}
