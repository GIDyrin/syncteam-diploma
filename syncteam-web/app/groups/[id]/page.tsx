'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Settings, Trash2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { AppShell } from '@/components/app/app-shell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { CalendarPanel } from '@/components/calendar/calendar-panel';
import { MembersList } from '@/components/groups/members-list';
import { InvitationsPanel } from '@/components/groups/invitations-panel';
import { TasksBoard } from '@/components/tasks/tasks-board';
import { deleteGroup, getGroup, listMembers } from '@/lib/api/groups';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';
import { cn } from '@/lib/utils';

type Tab = 'tasks' | 'calendar' | 'members' | 'invitations';

/**
 * Страница группы.
 * Tabs: Members (видно всем) + Invitations (только owner).
 * Шапка: название, описание, badges (роль), кнопка «удалить группу» (owner).
 */
export default function GroupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Next.js 15: params теперь Promise — нужно use()
  const { id: groupId } = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((s) => s.user?.id);

  // Таб может задаваться через ?tab=calendar — нужно для глубоких ссылок
  // из уведомлений («Иван ответил на событие» → переходим сразу в календарь).
  // На старте читаем из URL, потом синхронизируем при изменении параметров.
  const tabFromUrl = parseTab(searchParams.get('tab'));
  const [tab, setTab] = useState<Tab>(tabFromUrl ?? 'tasks');
  useEffect(() => {
    if (tabFromUrl && tabFromUrl !== tab) setTab(tabFromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabFromUrl]);

  const query = useQuery({
    queryKey: ['groups', groupId],
    queryFn: () => getGroup(groupId),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteGroup(groupId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      toast.success('Группа удалена.');
      router.push('/dashboard');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  if (query.isLoading) {
    return (
      <AppShell>
        <div className="container py-12 max-w-5xl space-y-6">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-12 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </AppShell>
    );
  }

  if (query.isError) {
    return (
      <AppShell>
        <div className="container py-12 max-w-3xl">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-6"
          >
            <ArrowLeft className="size-4" />
            К группам
          </Link>
          <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-5 text-sm text-destructive">
            {extractErrorMessage(query.error)}
          </div>
        </div>
      </AppShell>
    );
  }

  const group = query.data!;
  const isOwner = group.owner_id === currentUserId;

  return (
    <AppShell>
      <div className="container py-12 sm:py-14 max-w-5xl">
        {/* Breadcrumb-back */}
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground mb-7 transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          К группам
        </Link>

        {/* Header */}
        <header className="mb-10 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-5">
          <div className="flex-1 min-w-0">
            <div className="flex items-center flex-wrap gap-2 mb-3">
              {isOwner && <Badge variant="terracotta">Owner</Badge>}
            </div>
            <h1 className="font-display text-4xl sm:text-5xl leading-[1.05] tracking-tight text-foreground mb-3 break-words">
              {group.name}
            </h1>
            {group.description && (
              <p className="text-[0.95rem] leading-relaxed text-muted-foreground max-w-2xl whitespace-pre-wrap">
                {group.description}
              </p>
            )}
          </div>

          {isOwner && (
            <div className="flex items-center gap-2 shrink-0">
              <Button
                asChild
                variant="outline"
                size="sm"
                className="gap-1.5"
              >
                <Link href={`/groups/${groupId}/settings`}>
                  <Settings className="size-3.5" />
                  Настройки
                </Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (
                    window.confirm(
                      `Удалить группу «${group.name}» вместе со всеми задачами и событиями?`,
                    )
                  ) {
                    deleteMutation.mutate();
                  }
                }}
                disabled={deleteMutation.isPending}
                className="text-muted-foreground hover:text-destructive hover:border-destructive/50 gap-1.5"
              >
                {deleteMutation.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Trash2 className="size-3.5" />
                )}
                Удалить
              </Button>
            </div>
          )}
        </header>

        <div className="double-rule mb-8" />

        {/* Tabs */}
        <div className="border-b border-foreground/15 mb-8">
          <nav className="flex gap-6 flex-wrap" role="tablist">
            <TabButton
              active={tab === 'tasks'}
              onClick={() => setTab('tasks')}
            >
              Задачи
            </TabButton>
            <TabButton
              active={tab === 'calendar'}
              onClick={() => setTab('calendar')}
            >
              Календарь
            </TabButton>
            <TabButton
              active={tab === 'members'}
              onClick={() => setTab('members')}
            >
              Участники
            </TabButton>
            {isOwner && (
              <TabButton
                active={tab === 'invitations'}
                onClick={() => setTab('invitations')}
              >
                Приглашения
              </TabButton>
            )}
          </nav>
        </div>

        {/* Panels */}
        {tab === 'tasks' && (
          <TasksBoard groupId={groupId} isOwner={isOwner} />
        )}
        {tab === 'calendar' && (
          <CalendarTab groupId={groupId} isOwner={isOwner} />
        )}
        {tab === 'members' && (
          <MembersList groupId={groupId} isOwner={isOwner} />
        )}
        {tab === 'invitations' && isOwner && (
          <InvitationsPanel groupId={groupId} />
        )}
      </div>
    </AppShell>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'relative -mb-px py-3 px-1',
        'font-mono text-[11px] uppercase tracking-[0.18em]',
        'transition-colors',
        active
          ? 'text-foreground'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
      {active && (
        <span className="absolute inset-x-0 -bottom-px h-0.5 bg-[hsl(var(--terracotta))]" />
      )}
    </button>
  );
}

/**
 * Обёртка вокруг CalendarPanel — подгружает members группы.
 * Это нужно потому что events содержат только user_id, а на UI мы
 * показываем имя/аватар. Загружаем один раз и шарим внутри панели.
 */
function CalendarTab({
  groupId,
  isOwner,
}: {
  groupId: string;
  isOwner: boolean;
}) {
  const membersQuery = useQuery({
    queryKey: ['groups', groupId, 'members'],
    queryFn: () => listMembers(groupId),
  });

  if (membersQuery.isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  }

  if (membersQuery.isError) {
    return (
      <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-5 text-sm text-destructive">
        {extractErrorMessage(membersQuery.error)}
      </div>
    );
  }

  return (
    <CalendarPanel
      groupId={groupId}
      members={membersQuery.data ?? []}
      isOwner={isOwner}
    />
  );
}

/** Безопасный парсер таба из URL — отбрасываем мусор. */
function parseTab(value: string | null): Tab | null {
  if (
    value === 'tasks' ||
    value === 'calendar' ||
    value === 'members' ||
    value === 'invitations'
  ) {
    return value;
  }
  return null;
}
