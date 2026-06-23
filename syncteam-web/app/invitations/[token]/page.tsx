'use client';

import { use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LogoMark, Wordmark } from '@/components/brand/wordmark';
import { Skeleton } from '@/components/ui/skeleton';
import {
  acceptInvitation,
  declineInvitation,
  getInvitationByToken,
} from '@/lib/api/invitations';
import { extractErrorMessage } from '@/lib/api/client';
import { useAuthStore } from '@/lib/stores/auth';

/**
 * Публичная страница приёма приглашения.
 */
export default function InvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasBootstrapped = useAuthStore((s) => s.hasBootstrapped);

  const query = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => getInvitationByToken(token),
    retry: false,
  });

  const acceptMutation = useMutation({
    mutationFn: () => acceptInvitation(token),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invitation', token] });
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      toast.success('Приглашение принято.');
      // редиректим в группу — берём id из payload'а
      const groupId = query.data?.group_id;
      if (groupId) router.push(`/groups/${groupId}`);
      else router.push('/dashboard');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  const declineMutation = useMutation({
    mutationFn: () => declineInvitation(token),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invitation', token] });
      toast.success('Приглашение отклонено.');
    },
    onError: (err) => toast.error(extractErrorMessage(err)),
  });

  return (
    <div className="min-h-svh bg-graph-paper flex flex-col">
      <header className="border-b border-foreground/10 bg-canvas/95">
        <div className="container flex items-center justify-between h-16">
          <Link href="/" aria-label="На главную">
            <Wordmark size="md" />
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-xl">
          {query.isLoading || !hasBootstrapped ? (
            <LoadingSkeleton />
          ) : query.isError ? (
            <ErrorBlock message={extractErrorMessage(query.error)} />
          ) : (
            <InvitationCard
              data={query.data!}
              currentUserEmail={user?.email}
              isLoggedIn={!!accessToken}
              onAccept={() => acceptMutation.mutate()}
              onDecline={() => declineMutation.mutate()}
              accepting={acceptMutation.isPending}
              declining={declineMutation.isPending}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-6 border border-foreground/15 bg-canvas rounded-sm p-8">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-12 w-3/4" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}

function ErrorBlock({ message }: { message: string }) {
  return (
    <div className="border border-foreground/15 bg-canvas rounded-sm p-8 sm:p-10 text-center">
      <div className="size-12 mx-auto mb-5 border border-foreground/20 rounded-sm flex items-center justify-center bg-foreground/5">
        <X className="size-5 text-muted-foreground" />
      </div>
      <h1 className="font-display text-2xl mb-3 text-foreground">
        Приглашение не найдено
      </h1>
      <p className="text-sm text-muted-foreground mb-6">{message}</p>
      <Button asChild variant="outline">
        <Link href="/dashboard">К группам</Link>
      </Button>
    </div>
  );
}

interface CardProps {
  data: import('@/lib/types/api').InvitationPublic;
  currentUserEmail?: string;
  isLoggedIn: boolean;
  onAccept: () => void;
  onDecline: () => void;
  accepting: boolean;
  declining: boolean;
}

function InvitationCard({
  data,
  currentUserEmail,
  isLoggedIn,
  onAccept,
  onDecline,
  accepting,
  declining,
}: CardProps) {
  const emailMatches =
    currentUserEmail?.toLowerCase() === data.email.toLowerCase();

  // Финальные состояния — accept/decline уже произошли, или истекло, или отозвано
  const isTerminal =
    data.status !== 'pending' || data.is_expired;

  return (
    <div className="border border-foreground/15 bg-canvas rounded-sm p-8 sm:p-10">
      <div className="flex items-center gap-2 mb-6">
        <LogoMark size={20} className="text-[hsl(var(--terracotta))]" />
        <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
          Приглашение
        </span>
      </div>

      <h1 className="font-display text-3xl sm:text-4xl leading-[1.1] tracking-tight text-foreground mb-3">
        Вас зовут в группу
      </h1>
      <p className="font-display text-3xl sm:text-4xl text-[hsl(var(--terracotta))] mb-6 break-words">
        «{data.group_name}»
      </p>

      <dl className="space-y-2 mb-8 pt-5 border-t border-foreground/10 font-mono text-xs">
        <div className="flex">
          <dt className="w-28 uppercase tracking-[0.14em] text-muted-foreground shrink-0">
            Email
          </dt>
          <dd className="text-foreground tabular-nums break-all">
            {data.email}
          </dd>
        </div>
        <div className="flex">
          <dt className="w-28 uppercase tracking-[0.14em] text-muted-foreground shrink-0">
            Действует до
          </dt>
          <dd className="text-foreground tabular-nums">
            {new Date(data.expires_at).toLocaleString('ru-RU', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </dd>
        </div>
        <div className="flex">
          <dt className="w-28 uppercase tracking-[0.14em] text-muted-foreground shrink-0">
            Статус
          </dt>
          <dd>
            <Badge
              variant={
                data.is_expired
                  ? 'muted'
                  : data.status === 'pending'
                  ? 'warning'
                  : data.status === 'accepted'
                  ? 'success'
                  : 'muted'
              }
            >
              {statusLabel(data)}
            </Badge>
          </dd>
        </div>
      </dl>

      {/* Состояния */}
      {isTerminal ? (
        <TerminalState data={data} />
      ) : !isLoggedIn ? (
        <NotLoggedIn email={data.email} />
      ) : !emailMatches ? (
        <EmailMismatch
          invitedEmail={data.email}
          currentEmail={currentUserEmail ?? '—'}
        />
      ) : (
        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            variant="terracotta"
            size="lg"
            onClick={onAccept}
            disabled={accepting || declining}
            className="flex-1"
          >
            {accepting ? (
              <>
                <Loader2 className="animate-spin" />
                Принимаем…
              </>
            ) : (
              <>
                <Check className="size-4" />
                Принять
              </>
            )}
          </Button>
          <Button
            variant="outline"
            size="lg"
            onClick={() => {
              if (window.confirm('Отклонить приглашение?')) onDecline();
            }}
            disabled={accepting || declining}
            className="flex-1"
          >
            {declining ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                …
              </>
            ) : (
              <>Отклонить</>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}

function statusLabel(
  data: import('@/lib/types/api').InvitationPublic,
): string {
  if (data.is_expired && data.status === 'pending') return 'Истекло';
  switch (data.status) {
    case 'pending':
      return 'Ожидает ответа';
    case 'accepted':
      return 'Принято';
    case 'declined':
      return 'Отклонено';
    case 'revoked':
      return 'Отозвано';
    case 'expired':
      return 'Истекло';
    default:
      return data.status;
  }
}

function TerminalState({
  data,
}: {
  data: import('@/lib/types/api').InvitationPublic;
}) {
  let title = '';
  let body = '';
  if (data.status === 'accepted') {
    title = 'Приглашение уже принято';
    body = 'Вы уже состоите в этой группе. Откройте её в дашборде.';
  } else if (data.status === 'declined') {
    title = 'Приглашение было отклонено';
    body = 'Если это ошибка — попросите владельца группы прислать новое.';
  } else if (data.status === 'revoked') {
    title = 'Приглашение отозвано';
    body = 'Владелец группы отозвал это приглашение.';
  } else if (data.is_expired) {
    title = 'Срок приглашения истёк';
    body = 'Попросите владельца группы прислать новое приглашение.';
  }

  return (
    <div className="border-t border-foreground/10 pt-5">
      <p className="font-medium text-foreground mb-1">{title}</p>
      <p className="text-sm text-muted-foreground mb-5">{body}</p>
      <Button asChild variant="outline">
        <Link href="/dashboard">К группам</Link>
      </Button>
    </div>
  );
}

function NotLoggedIn({ email }: { email: string }) {
  return (
    <div className="border-t border-foreground/10 pt-5 space-y-4">
      <p className="text-sm leading-relaxed text-muted-foreground">
        Чтобы принять приглашение, войдите в SyncTeam с аккаунтом{' '}
        <span className="font-mono text-foreground">{email}</span> или
        зарегистрируйтесь, если ещё не сделали этого. Затем вернитесь по этой
        ссылке.
      </p>
      <div className="flex flex-col sm:flex-row gap-3">
        <Button asChild variant="terracotta" size="lg" className="flex-1">
          <Link href="/login">
            Войти
            <ArrowRight />
          </Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="flex-1">
          <Link href="/register">Создать аккаунт</Link>
        </Button>
      </div>
    </div>
  );
}

function EmailMismatch({
  invitedEmail,
  currentEmail,
}: {
  invitedEmail: string;
  currentEmail: string;
}) {
  return (
    <div className="border-t border-foreground/10 pt-5 space-y-3">
      <p className="font-medium text-foreground">
        Приглашение для другого аккаунта
      </p>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Оно было отправлено на{' '}
        <span className="font-mono text-foreground">{invitedEmail}</span>, а вы
        вошли как{' '}
        <span className="font-mono text-foreground">{currentEmail}</span>.
        Выйдите и войдите под нужным аккаунтом, чтобы продолжить.
      </p>
    </div>
  );
}
