import { api } from './client';
import type { InvitationPublic } from '@/lib/types/api';

/**
 * Публичный API приглашений по токену.
 * GET без авторизации (нужен для публичной страницы /invitations/[token]).
 * accept/decline требуют залогиненого юзера, и его email должен совпасть.
 */

export async function getInvitationByToken(
  token: string,
): Promise<InvitationPublic> {
  const { data } = await api.get<InvitationPublic>(
    `/api/v1/invitations/${token}`,
  );
  return data;
}

export async function acceptInvitation(token: string): Promise<void> {
  await api.post(`/api/v1/invitations/${token}/accept`);
}

export async function declineInvitation(token: string): Promise<void> {
  await api.post(`/api/v1/invitations/${token}/decline`);
}
