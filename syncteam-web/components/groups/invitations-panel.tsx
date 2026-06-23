'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Check, Loader2, Send, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FieldError } from '@/components/ui/field-error';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import {
  createInvitation,
  listInvitations,
  revokeInvitation,
} from '@/lib/api/groups';
import { extractErrorMessage } from '@/lib/api/client';
import type { InvitationOut, InvitationStatus } from '@/lib/types/api';

interface Props {
  groupId: string;
}

const inviteSchema = z.object({
  email: z.string().min(1, 'Введите email').email('Это не похоже на email'),
});
type InviteValues = z.infer<typeof inviteSchema>;

/**
 * Управление приглашениями группы (только для owner).
 *
 * Состоит из:
 *  - формы приглашения по email
 *  - таблицы pending+историй приглашений
 *
 * Каждое pending-приглашение можно:
 *  - скопировать ссылку (вид {origin}/invitations/{token})
 *  - отозвать (DELETE)
 */
export function InvitationsPanel({ groupId }: Props) {
  const queryClient = useQueryClient();
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: '' },
  });

  const query = useQuery({
    queryKey: ['groups', groupId, 'invitations'],
    queryFn: () => listInvitations(groupId),
  });

  const createMutation = useMutation({
    mutationFn: (values: InviteValues) =>
      createInvitation(groupId, { email: values.email, expires_in_days: 7 }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['groups', groupId, 'invitations'],
      });
      toast.success('Приглашение отправлено.');
      reset();
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) =>
      revokeInvitation(groupId, invitationId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['groups', groupId, 'invitations'],
      });
      toast.success('Приглашение отозвано.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  async function copyInviteLink(token: string) {
    const url = `${window.location.origin}/invitations/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(token);
      toast.success('Ссылка скопирована.');
      setTimeout(() => setCopiedToken(null), 2000);
    } catch {
      toast.error('Не удалось скопировать. Скопируйте вручную из адреса.');
    }
  }

  return (
    <div className="space-y-8">
      {/* Форма */}
      <form
        onSubmit={handleSubmit((v) => createMutation.mutate(v))}
        noValidate
        className="border border-foreground/15 bg-canvas rounded-sm p-5 sm:p-6"
      >
        <Label htmlFor="invite-email" className="mb-2 block">
          Пригласить по email
        </Label>
        <div className="flex flex-col sm:flex-row gap-3">
          <Input
            id="invite-email"
            type="email"
            autoComplete="off"
            placeholder="alice@example.com"
            aria-invalid={!!errors.email}
            disabled={createMutation.isPending}
            {...register('email')}
          />
          <Button
            type="submit"
            variant="terracotta"
            disabled={createMutation.isPending}
            className="sm:shrink-0"
          >
            {createMutation.isPending ? (
              <>
                <Loader2 className="animate-spin" />
                Отправка…
              </>
            ) : (
              <>
                <Send className="size-4" />
                Отправить
              </>
            )}
          </Button>
        </div>
        <FieldError message={errors.email?.message} className="mt-2" />
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground mt-3">
          Срок действия — 7 дней. Письмо со ссылкой придёт на указанный email.
        </p>
      </form>

      {/* История */}
      {query.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="border border-destructive/30 bg-destructive/5 rounded-sm p-5 text-sm text-destructive">
          {extractErrorMessage(query.error)}
        </div>
      ) : (query.data?.length ?? 0) === 0 ? (
        <p className="text-sm text-muted-foreground italic">
          Пока нет отправленных приглашений.
        </p>
      ) : (
        <div className="border border-foreground/15 bg-canvas rounded-sm divide-y divide-foreground/10">
          {query.data!.map((inv) => (
            <InvitationRow
              key={inv.id}
              invitation={inv}
              onCopy={() => copyInviteLink(inv.token)}
              onRevoke={() => revokeMutation.mutate(inv.id)}
              copied={copiedToken === inv.token}
              revoking={
                revokeMutation.isPending && revokeMutation.variables === inv.id
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface RowProps {
  invitation: InvitationOut;
  onCopy: () => void;
  onRevoke: () => void;
  copied: boolean;
  revoking: boolean;
}

function InvitationRow({
  invitation,
  onCopy,
  onRevoke,
  copied,
  revoking,
}: RowProps) {
  const isPending = invitation.status === 'pending';
  const isExpired =
    isPending && new Date(invitation.expires_at) < new Date();
  const effectiveStatus = isExpired ? 'expired' : invitation.status;

  return (
    <div className="flex items-center gap-4 px-5 py-3.5">
      <div className="flex-1 min-w-0">
        <div className="font-medium text-foreground truncate">
          {invitation.email}
        </div>
        <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
          до {formatDate(invitation.expires_at)}
        </div>
      </div>

      <Badge variant={statusVariant(effectiveStatus)}>
        {statusLabel(effectiveStatus)}
      </Badge>

      <div className="flex items-center gap-1">
        {isPending && !isExpired && (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={onCopy}
              title="Копировать ссылку"
            >
              {copied ? (
                <Check className="size-4 text-[hsl(var(--terracotta))]" />
              ) : (
                <Copy className="size-4" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (window.confirm('Отозвать приглашение?')) onRevoke();
              }}
              disabled={revoking}
              className="text-muted-foreground hover:text-destructive"
              title="Отозвать"
            >
              <X className="size-4" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function statusVariant(status: InvitationStatus | 'expired'): BadgeProps['variant'] {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'accepted':
      return 'success';
    case 'declined':
    case 'revoked':
      return 'muted';
    case 'expired':
      return 'muted';
    default:
      return 'default';
  }
}

function statusLabel(status: InvitationStatus | 'expired'): string {
  switch (status) {
    case 'pending':
      return 'Ожидает';
    case 'accepted':
      return 'Принято';
    case 'declined':
      return 'Отклонено';
    case 'revoked':
      return 'Отозвано';
    case 'expired':
      return 'Истекло';
    default:
      return status;
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
