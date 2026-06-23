'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { ArrowRight, Crown, Loader2, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { listMembers, transferOwnership } from '@/lib/api/groups';
import { extractErrorMessage } from '@/lib/api/client';
import type { GroupOut } from '@/lib/types/api';
import { cn } from '@/lib/utils';

interface Props {
  group: GroupOut;
}

export function TransferOwnershipCard({ group }: Props) {
  const [open, setOpen] = useState(false);

  const membersQuery = useQuery({
    queryKey: ['groups', group.id, 'members'],
    queryFn: () => listMembers(group.id),
  });

  const candidates = (membersQuery.data ?? []).filter(
    (m) => m.user.id !== group.owner_id,
  );

  return (
    <section className="border border-amber-700/30 bg-amber-700/5 rounded-sm p-5">
      <div className="flex items-start gap-3">
        <ShieldAlert
          className="size-4 mt-0.5 shrink-0 text-amber-700"
          aria-hidden
        />
        <div className="flex-1 min-w-0">
          <h3 className="font-medium text-foreground mb-1">
            Передать владение группой
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground mb-4">
            После передачи вы станете обычным участником и потеряете доступ
            к настройкам, приглашениям и удалению группы. Это действие
            необратимо — отменить его сможет только новый владелец.
          </p>

          {membersQuery.isLoading ? (
            <Skeleton className="h-10 w-40" />
          ) : candidates.length === 0 ? (
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Нет других участников группы — некому передать.
            </p>
          ) : (
            <Button
              variant="outline"
              onClick={() => setOpen(true)}
              className="gap-1.5 border-amber-700/40 text-amber-900 hover:bg-amber-700/10"
            >
              <Crown className="size-3.5" />
              Передать владение…
            </Button>
          )}
        </div>
      </div>

      <TransferDialog
        open={open}
        onOpenChange={setOpen}
        group={group}
        candidates={candidates}
      />
    </section>
  );
}

function TransferDialog({
  open,
  onOpenChange,
  group,
  candidates,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  group: GroupOut;
  candidates: { user: { id: string; login: string; name: string | null; avatar_url: string | null } }[];
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');

  // Сбрасываем форму при каждом открытии — иначе при повторном
  // открытии остаётся прошлый выбор, что сбивает с толку.
  useEffect(() => {
    if (open) {
      setSelectedUserId(null);
      setConfirmText('');
    }
  }, [open]);

  const mutation = useMutation({
    mutationFn: () =>
      transferOwnership(group.id, { new_owner_id: selectedUserId! }),
    onSuccess: () => {
      // Инвалидируем всё что касается этой группы — UI должен
      // перерисоваться с новой ролью.
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      queryClient.invalidateQueries({ queryKey: ['groups', group.id] });
      toast.success('Владение передано.');
      onOpenChange(false);
      // /settings больше недоступна — уходим обратно на страницу группы.
      router.replace(`/groups/${group.id}`);
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const confirmExpected = group.name;
  const confirmMatches = confirmText.trim() === confirmExpected;
  const canSubmit = !!selectedUserId && confirmMatches && !mutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-amber-800 mb-2">
            <ShieldAlert className="size-3.5" />
            <span>Опасная зона</span>
          </div>
          <DialogTitle>Передать владение группой</DialogTitle>
          <DialogDescription>
            Выберите нового владельца и подтвердите действие, введя
            название группы. После этого вы потеряете права owner-а.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Кандидаты */}
          <div className="space-y-2">
            <Label>Новый владелец</Label>
            <div className="flex flex-col gap-1.5 max-h-[14rem] overflow-y-auto">
              {candidates.map(({ user }) => {
                const isSelected = selectedUserId === user.id;
                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => setSelectedUserId(user.id)}
                    aria-pressed={isSelected}
                    disabled={mutation.isPending}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2.5 rounded-sm border text-sm text-left',
                      'transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
                      isSelected
                        ? 'border-[hsl(var(--terracotta))] bg-[hsl(var(--terracotta))]/8'
                        : 'border-foreground/15 bg-canvas hover:border-foreground/40',
                    )}
                  >
                    <Avatar user={user} size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate text-foreground">
                        {user.name ?? user.login}
                      </div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground truncate">
                        @{user.login}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Type-to-confirm */}
          <div className="space-y-2">
            <Label htmlFor="confirm-name">
              Чтобы подтвердить, введите{' '}
              <span className="font-mono text-foreground">
                {confirmExpected}
              </span>
            </Label>
            <Input
              id="confirm-name"
              type="text"
              autoComplete="off"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              disabled={mutation.isPending || !selectedUserId}
              placeholder={confirmExpected}
              className="font-mono"
            />
            {confirmText.length > 0 && !confirmMatches && (
              <FieldError message="Название не совпадает" />
            )}
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Отмена
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => mutation.mutate()}
            disabled={!canSubmit}
            className="gap-1.5"
          >
            {mutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Передача…
              </>
            ) : (
              <>
                <Crown className="size-4" />
                Передать владение
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
