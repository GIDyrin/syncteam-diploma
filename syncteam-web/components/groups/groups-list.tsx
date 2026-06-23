'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Users } from 'lucide-react';

import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { listMyGroups } from '@/lib/api/groups';
import { useAuthStore } from '@/lib/stores/auth';
import { extractErrorMessage } from '@/lib/api/client';

/**
 * Список групп текущего пользователя — карточки в сетке.
 * Карточка кликабельна целиком, ведёт на /groups/[id].
 *
 * Состояния:
 *  - loading → 4 skeleton-карточки
 *  - empty → пустое состояние с подсказкой
 *  - error → красный блок с сообщением
 */
export function GroupsList() {
  const userId = useAuthStore((s) => s.user?.id);

  const query = useQuery({
    queryKey: ['groups'],
    queryFn: listMyGroups,
  });

  if (query.isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-36" />
        ))}
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-5 text-sm text-destructive">
        Не удалось загрузить группы: {extractErrorMessage(query.error)}
      </div>
    );
  }

  const groups = query.data ?? [];

  if (groups.length === 0) {
    return (
      <div className="border border-foreground/15 bg-canvas rounded-sm p-12 text-center">
        <div className="mx-auto size-12 border border-foreground/20 rounded-sm flex items-center justify-center mb-5 bg-foreground/5">
          <Users className="size-5 text-foreground/60" />
        </div>
        <h3 className="font-display text-xl mb-2 text-foreground">
          У вас пока нет групп
        </h3>
        <p className="text-[0.95rem] text-muted-foreground max-w-sm mx-auto leading-relaxed">
          Создайте первую группу, чтобы начать работу с командой —
          приглашайте участников, ставьте задачи, планируйте встречи.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {groups.map((group) => (
        <Link
          key={group.id}
          href={`/groups/${group.id}`}
          className="
            group relative
            border border-foreground/15 bg-canvas rounded-sm
            p-5 sm:p-6
            hover:border-foreground/40 hover:shadow-sm
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas
            transition-all
          "
        >
          {/* Стрелка-индикатор перехода в правом верхнем углу */}
          <ArrowUpRight
            className="
              absolute top-4 right-4 size-4 text-muted-foreground/40
              group-hover:text-[hsl(var(--terracotta))] group-hover:translate-x-0.5 group-hover:-translate-y-0.5
              transition-all
            "
            aria-hidden
          />

          <div className="mb-4 flex flex-wrap gap-1.5">
            {group.owner_id === userId && (
              <Badge variant="terracotta">Owner</Badge>
            )}
          </div>

          <h3 className="font-display text-xl leading-tight tracking-tight text-foreground mb-2 pr-6">
            {group.name}
          </h3>

          {group.description ? (
            <p className="text-sm leading-relaxed text-muted-foreground line-clamp-2">
              {group.description}
            </p>
          ) : (
            <p className="text-sm italic text-muted-foreground/60">
              Без описания
            </p>
          )}
        </Link>
      ))}
    </div>
  );
}
