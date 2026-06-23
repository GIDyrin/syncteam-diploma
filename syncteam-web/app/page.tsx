'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

import { LogoMark } from '@/components/brand/wordmark';
import { useAuthStore } from '@/lib/stores/auth';

/**
 * Корневой / — редирект, ждёт bootstrap. Показываем только лого
 * с пульсацией, чтобы не было flash'а пустоты при reload'е.
 */
export default function RootPage() {
  const router = useRouter();
  const hasBootstrapped = useAuthStore((s) => s.hasBootstrapped);
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    if (!hasBootstrapped) return;
    router.replace(accessToken ? '/dashboard' : '/login');
  }, [hasBootstrapped, accessToken, router]);

  return (
    <div className="min-h-svh flex items-center justify-center bg-graph-paper">
      <LogoMark
        size={36}
        className="text-[hsl(var(--terracotta))] animate-pulse"
      />
    </div>
  );
}
