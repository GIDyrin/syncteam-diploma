'use client';

import { use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';

import { AppShell } from '@/components/app/app-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { TagsEditor } from '@/components/groups/tags-editor';
import { TransferOwnershipCard } from '@/components/groups/transfer-ownership-card';
import { WorkflowEditor } from '@/components/groups/workflow-editor';
import { getGroup } from '@/lib/api/groups';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';

/**
 * Настройки группы — только для owner'а (бэк это всё равно проверит,
 * но показывать страницу не-owner'у нет смысла).
 *
 * Разделы:
 *  - Workflow — статусы + переходы (Kanban-колонки)
 *  - Теги — категоризация задач
 *  - Опасная зона — передача ownership (потом сюда же удаление группы)
 *
 * Гард на не-owner'а: редиректим на основную страницу группы. Без
 * флэша — пока идёт getGroup, показываем skeleton; как только пришёл
 * ответ и стало ясно, что юзер не owner — replace на /groups/{id}.
 * (На случай если owner был только что сменён — после `transferOwnership`
 * мы и так делаем `router.replace`, но этот гард — fallback.)
 */
export default function GroupSettingsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: groupId } = use(params);
  const router = useRouter();
  const currentUserId = useAuthStore((s) => s.user?.id);

  const groupQuery = useQuery({
    queryKey: ['groups', groupId],
    queryFn: () => getGroup(groupId),
  });

  // Не-owner → редирект на страницу группы.
  if (groupQuery.data && groupQuery.data.owner_id !== currentUserId) {
    router.replace(`/groups/${groupId}`);
    return (
      <AppShell>
        <div className="container py-12 max-w-5xl space-y-6">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-12 w-2/3" />
        </div>
      </AppShell>
    );
  }

  if (groupQuery.isError) {
    return (
      <AppShell>
        <div className="container py-12 max-w-3xl">
          <Link
            href={`/groups/${groupId}`}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-6"
          >
            <ArrowLeft className="size-4" />
            К группе
          </Link>
          <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-5 text-sm text-destructive">
            {extractErrorMessage(groupQuery.error)}
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="container py-12 sm:py-14 max-w-5xl">
        {/* Breadcrumb-back */}
        <Link
          href={`/groups/${groupId}`}
          className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground mb-7 transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          {groupQuery.data ? `К группе «${groupQuery.data.name}»` : 'К группе'}
        </Link>

        <header className="mb-10">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground mb-3">
            <span className="size-1 bg-[hsl(var(--terracotta))]" />
            <span>Настройки группы</span>
          </div>
          <h1 className="font-display text-4xl sm:text-5xl leading-[1.05] tracking-tight text-foreground mb-3">
            {groupQuery.data?.name ?? 'Настройки'}
          </h1>
          <p className="text-[0.95rem] leading-relaxed text-muted-foreground max-w-2xl">
            Управление workflow задач, тегами и владением группой.
            Изменения применяются сразу.
          </p>
        </header>

        <div className="double-rule mb-10" />

        {groupQuery.isLoading || !groupQuery.data ? (
          <div className="space-y-4">
            <Skeleton className="h-32" />
            <Skeleton className="h-64" />
          </div>
        ) : (
          <div className="space-y-16">
            {/* Workflow */}
            <div>
              <SectionTitle
                kicker="Раздел A"
                title="Workflow"
                description="Колонки Kanban-доски и разрешённые переходы между ними."
              />
              <WorkflowEditor groupId={groupId} />
            </div>

            {/* Tags */}
            <div>
              <SectionTitle
                kicker="Раздел B"
                title="Теги"
                description="Категоризация задач — например по компонентам системы или приоритетам помимо стандартных."
              />
              <TagsEditor groupId={groupId} />
            </div>

            {/* Danger zone */}
            <div>
              <SectionTitle
                kicker="Опасная зона"
                title="Владение"
                description="Действия, которые невозможно отменить."
                accent="amber"
              />
              <TransferOwnershipCard group={groupQuery.data} />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

function SectionTitle({
  kicker,
  title,
  description,
  accent = 'terracotta',
}: {
  kicker: string;
  title: string;
  description: string;
  accent?: 'terracotta' | 'amber';
}) {
  // Опасная зона рисуется тем же типографическим ритмом, но с янтарной
  // акцентной точкой — даёт юзеру визуальный сигнал, что дальше идут
  // деструктивные действия. Без эмодзи и красных всплывашек —
  // соответствует консервативному стилю всего интерфейса.
  return (
    <div className="mb-5">
      <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground mb-2">
        <span
          className={
            accent === 'amber'
              ? 'size-1 bg-amber-700'
              : 'size-1 bg-[hsl(var(--terracotta))]'
          }
        />
        <span>{kicker}</span>
      </div>
      <h2 className="font-display text-2xl tracking-tight text-foreground mb-1.5">
        {title}
      </h2>
      <p className="text-[0.95rem] leading-relaxed text-muted-foreground max-w-2xl">
        {description}
      </p>
    </div>
  );
}
