'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, Crown } from 'lucide-react';
import { toast } from 'sonner';

import { Skeleton } from '@/components/ui/skeleton';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { listMembers, removeMember } from '@/lib/api/groups';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';

interface Props {
  groupId: string;
  isOwner: boolean;
}

/**
 * Список участников группы. Отображает аватар (initial), имя, login,
 * роль (owner/member), дату вступления.
 *
 * Действия:
 *  - owner может удалить любого участника, кроме себя
 *  - сам пользователь (не owner) может покинуть группу через DELETE на свой id
 *  - owner себя удалить не может — нужно сначала transfer-ownership
 *    (это ограничение бэка возвращается как 400)
 */
export function MembersList({ groupId, isOwner }: Props) {
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((s) => s.user?.id);

  const query = useQuery({
    queryKey: ['groups', groupId, 'members'],
    queryFn: () => listMembers(groupId),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => removeMember(groupId, userId),
    onSuccess: (_, userId) => {
      queryClient.invalidateQueries({ queryKey: ['groups', groupId, 'members'] });
      // Если удалили себя — фронт обновит список, но и /groups надо инвалидировать
      // (юзер больше не в этой группе)
      if (userId === currentUserId) {
        queryClient.invalidateQueries({ queryKey: ['groups'] });
      }
      toast.success('Участник удалён.');
    },
    onError: (err) => {
      toast.error(extractErrorMessage(err));
    },
  });

  if (query.isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-5 text-sm text-destructive">
        {extractErrorMessage(query.error)}
      </div>
    );
  }

  const members = query.data ?? [];

  return (
    <div className="border border-foreground/15 bg-canvas rounded-sm divide-y divide-foreground/10">
      {members.map(({ user, joined_at, is_owner }) => {
        const isMe = user.id === currentUserId;
        const canRemove = (isOwner && !is_owner) || (isMe && !is_owner);

        return (
          <div
            key={user.id}
            className="flex items-center gap-4 px-5 py-4"
          >
            <Avatar user={user} size="md" />

            <div className="flex-1 min-w-0">
              <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
                <span className="font-medium text-foreground truncate">
                  {user.name ?? user.login}
                </span>
                {isMe && (
                  <Badge variant="muted">Это вы</Badge>
                )}
                {is_owner && (
                  <Badge variant="terracotta">
                    <Crown className="size-3" />
                    Owner
                  </Badge>
                )}
              </div>
              <div className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                @{user.login} · вступил {formatJoinedDate(joined_at)}
              </div>
            </div>

            {canRemove && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  const message = isMe
                    ? 'Вы уверены, что хотите выйти из группы?'
                    : `Удалить участника «${user.name ?? user.login}»?`;
                  if (!window.confirm(message)) return;
                  removeMutation.mutate(user.id);
                }}
                disabled={removeMutation.isPending}
                className="text-muted-foreground hover:text-destructive"
                title={isMe ? 'Покинуть группу' : 'Удалить'}
              >
                <Trash2 className="size-4" />
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function formatJoinedDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
