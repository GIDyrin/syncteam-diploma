import { api } from './client';
import type {
  GroupCreate,
  GroupMemberOut,
  GroupOut,
  GroupTransferOwnership,
  GroupUpdate,
  InvitationCreate,
  InvitationOut,
} from '@/lib/types/api';

/**
 * Эндпойнты групп user_service'а.
 *
 * Все require auth (Bearer token из Zustand). RBAC проверяется на бэке:
 *  - просмотр / список → любой member
 *  - изменение / приглашения → только owner
 */

export async function listMyGroups(): Promise<GroupOut[]> {
  const { data } = await api.get<GroupOut[]>('/api/v1/groups');
  return data;
}

export async function createGroup(payload: GroupCreate): Promise<GroupOut> {
  const { data } = await api.post<GroupOut>('/api/v1/groups', payload);
  return data;
}

export async function getGroup(groupId: string): Promise<GroupOut> {
  const { data } = await api.get<GroupOut>(`/api/v1/groups/${groupId}`);
  return data;
}

export async function updateGroup(
  groupId: string,
  payload: GroupUpdate,
): Promise<GroupOut> {
  const { data } = await api.patch<GroupOut>(
    `/api/v1/groups/${groupId}`,
    payload,
  );
  return data;
}

export async function deleteGroup(groupId: string): Promise<void> {
  await api.delete(`/api/v1/groups/${groupId}`);
}

export async function transferOwnership(
  groupId: string,
  payload: GroupTransferOwnership,
): Promise<GroupOut> {
  const { data } = await api.post<GroupOut>(
    `/api/v1/groups/${groupId}/transfer-ownership`,
    payload,
  );
  return data;
}

// ===== Members =====

export async function listMembers(groupId: string): Promise<GroupMemberOut[]> {
  const { data } = await api.get<GroupMemberOut[]>(
    `/api/v1/groups/${groupId}/members`,
  );
  return data;
}

export async function removeMember(
  groupId: string,
  userId: string,
): Promise<void> {
  await api.delete(`/api/v1/groups/${groupId}/members/${userId}`);
}

// ===== Invitations (для owner-а) =====

export async function createInvitation(
  groupId: string,
  payload: InvitationCreate,
): Promise<InvitationOut> {
  const { data } = await api.post<InvitationOut>(
    `/api/v1/groups/${groupId}/invitations`,
    payload,
  );
  return data;
}

export async function listInvitations(
  groupId: string,
): Promise<InvitationOut[]> {
  const { data } = await api.get<InvitationOut[]>(
    `/api/v1/groups/${groupId}/invitations`,
  );
  return data;
}

export async function revokeInvitation(
  groupId: string,
  invitationId: string,
): Promise<void> {
  await api.delete(
    `/api/v1/groups/${groupId}/invitations/${invitationId}`,
  );
}
