'use client';

import { AppShell } from '@/components/app/app-shell';
import { CreateGroupDialog } from '@/components/groups/create-group-dialog';
import { GroupsList } from '@/components/groups/groups-list';
import { useAuthStore } from '@/lib/stores/auth';

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);

  return (
    <AppShell>
      <div className="container py-12 sm:py-16 max-w-6xl">
        <header className="mb-10 sm:mb-12 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6">
          <div>
            <h1 className="font-display text-4xl sm:text-5xl leading-[1.1] tracking-tight text-foreground mb-3">
              Здравствуйте,{' '}
              <span className="text-[hsl(var(--terracotta))]">
                {user?.name ?? user?.login ?? 'друг'}
              </span>
              .
            </h1>
            <p className="text-[0.95rem] leading-relaxed text-muted-foreground max-w-xl">
              Ваши группы, задачи и календарь — в одном месте. Выберите
              группу или создайте новую.
            </p>
          </div>

          <CreateGroupDialog />
        </header>

        <div className="double-rule mb-8" />

        <section className="mb-6 flex items-center justify-between">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.22em] text-foreground/70">
            Мои группы
          </h2>
        </section>

        <GroupsList />
      </div>
    </AppShell>
  );
}
