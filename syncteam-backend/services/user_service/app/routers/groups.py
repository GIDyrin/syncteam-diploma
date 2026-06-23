"""Группы, участники, создание приглашений (для owner-а)."""
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import (
    get_current_user,
    get_group_or_404,
    require_member,
    require_owner,
)
from app.events.publisher import publish_event
from app.models import Group, GroupMember, Invitation, InvitationStatus, User
from app.schemas import (
    GroupCreate,
    GroupMemberOut,
    GroupOut,
    GroupTransferOwnership,
    GroupUpdate,
    InvitationCreate,
    InvitationOut,
    UserPublic,
)


router = APIRouter(prefix="/groups", tags=["groups"])


# ===== CRUD групп =====

@router.post(
    "",
    response_model=GroupOut,
    status_code=status.HTTP_201_CREATED,
    summary="Создать новую группу (создатель = owner и участник)",
)
async def create_group(
    payload: GroupCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Group:
    group = Group(
        name=payload.name,
        description=payload.description,
        owner_id=current_user.id,
    )
    db.add(group)
    await db.flush()
    db.add(GroupMember(group_id=group.id, user_id=current_user.id))
    await db.commit()
    await db.refresh(group)
    await publish_event("group.created", {
        "group_id": str(group.id),
        "name": group.name,
        "owner_id": str(group.owner_id),
        "owner_email": current_user.email,
        "owner_name": current_user.name,
    })
    return group


@router.get(
    "",
    response_model=list[GroupOut],
    summary="Список групп, в которых я состою",
)
async def list_my_groups(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[Group]:
    result = await db.execute(
        select(Group)
        .join(GroupMember, GroupMember.group_id == Group.id)
        .where(GroupMember.user_id == current_user.id)
        .order_by(Group.created_at.desc())
    )
    return list(result.scalars().all())


@router.get("/{group_id}", response_model=GroupOut)
async def get_group(
    group_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Group:
    group = await get_group_or_404(group_id, db)
    await require_member(db, group, current_user.id)
    return group


@router.patch("/{group_id}", response_model=GroupOut)
async def update_group(
    group_id: UUID,
    payload: GroupUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Group:
    group = await get_group_or_404(group_id, db)
    require_owner(group, current_user.id)

    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(group, k, v)
    await db.commit()
    await db.refresh(group)
    return group


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_group(
    group_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    group = await get_group_or_404(group_id, db)
    require_owner(group, current_user.id)
    await db.delete(group)
    await db.commit()


@router.post(
    "/{group_id}/transfer-ownership",
    response_model=GroupOut,
    summary="Передать владение группой другому участнику",
    description=(
        "Только текущий owner может передать владение. Новый owner должен "
        "уже быть участником группы. Старый owner остаётся в группе как "
        "обычный участник — для выхода используй DELETE /groups/{id}/members/{user_id}."
    ),
)
async def transfer_ownership(
    group_id: UUID,
    payload: GroupTransferOwnership,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Group:
    group = await get_group_or_404(group_id, db)
    require_owner(group, current_user.id)

    if payload.new_owner_id == group.owner_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User is already the owner",
        )

    # Новый owner должен быть участником группы
    member_q = await db.execute(
        select(GroupMember).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == payload.new_owner_id,
        )
    )
    if member_q.scalar_one_or_none() is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New owner must be a member of the group first",
        )

    # Подтянем нового owner-а для уведомлений
    new_owner = await db.get(User, payload.new_owner_id)
    if new_owner is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    old_owner_id = group.owner_id
    group.owner_id = payload.new_owner_id
    await db.commit()
    await db.refresh(group)

    await publish_event("group.ownership_transferred", {
        "group_id": str(group.id),
        "group_name": group.name,
        "old_owner_id": str(old_owner_id),
        "new_owner_id": str(new_owner.id),
        "new_owner_name": new_owner.name,
        "new_owner_email": new_owner.email,
    })
    return group


# ===== Участники =====

@router.get("/{group_id}/members", response_model=list[GroupMemberOut])
async def list_members(
    group_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[GroupMemberOut]:
    group = await get_group_or_404(group_id, db)
    await require_member(db, group, current_user.id)

    result = await db.execute(
        select(GroupMember, User)
        .join(User, User.id == GroupMember.user_id)
        .where(GroupMember.group_id == group_id)
        .order_by(GroupMember.joined_at)
    )
    return [
        GroupMemberOut(
            user=UserPublic.model_validate(user),
            joined_at=member.joined_at,
            is_owner=(user.id == group.owner_id),
        )
        for member, user in result.all()
    ]


@router.delete(
    "/{group_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Исключить участника (owner) или выйти из группы (любой участник про себя)",
)
async def remove_member(
    group_id: UUID,
    user_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    group = await get_group_or_404(group_id, db)

    is_self = user_id == current_user.id
    is_owner = current_user.id == group.owner_id

    if not (is_self or is_owner):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only owner can remove other members",
        )
    if user_id == group.owner_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Owner cannot leave the group. Delete the group or transfer ownership instead.",
        )

    result = await db.execute(
        select(GroupMember).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == user_id,
        )
    )
    member = result.scalar_one_or_none()
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")

    await db.delete(member)
    await db.commit()


# ===== Приглашения (создание + список + отзыв) =====

@router.post(
    "/{group_id}/invitations",
    response_model=InvitationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Пригласить пользователя по email",
)
async def create_invitation(
    group_id: UUID,
    payload: InvitationCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Invitation:
    group = await get_group_or_404(group_id, db)
    require_owner(group, current_user.id)

    # Проверка: не приглашаем уже состоящего юзера (по email)
    user_q = await db.execute(select(User).where(User.email == payload.email))
    existing_user = user_q.scalar_one_or_none()
    if existing_user is not None:
        member_q = await db.execute(
            select(GroupMember).where(
                GroupMember.group_id == group_id,
                GroupMember.user_id == existing_user.id,
            )
        )
        if member_q.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="User with this email is already a member",
            )

    invitation = Invitation(
        group_id=group_id,
        email=payload.email,
        token=secrets.token_urlsafe(32),
        invited_by_id=current_user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=payload.expires_in_days),
    )
    db.add(invitation)
    await db.commit()
    await db.refresh(invitation)
    await publish_event("invitation.created", {
        "invitation_id": str(invitation.id),
        "group_id": str(invitation.group_id),
        "group_name": group.name,
        "email": invitation.email,
        # Если приглашённый уже зарегистрирован — кладём его user_id,
        # чтобы notification_service мог положить in-app уведомление
        # в дополнение к email. Если нет — null, и in-app пропускается
        # (юзер увидит email, заведёт аккаунт, accept по ссылке).
        "invitee_user_id": str(existing_user.id) if existing_user is not None else None,
        "token": invitation.token,
        "invited_by_id": str(invitation.invited_by_id),
        "invited_by_name": current_user.name,
        "expires_at": invitation.expires_at.isoformat(),
    })
    return invitation


@router.get(
    "/{group_id}/invitations",
    response_model=list[InvitationOut],
    summary="Список приглашений в группу (owner)",
)
async def list_invitations(
    group_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[Invitation]:
    group = await get_group_or_404(group_id, db)
    require_owner(group, current_user.id)

    result = await db.execute(
        select(Invitation)
        .where(Invitation.group_id == group_id)
        .order_by(Invitation.created_at.desc())
    )
    return list(result.scalars().all())


@router.delete(
    "/{group_id}/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Отозвать приглашение",
)
async def revoke_invitation(
    group_id: UUID,
    invitation_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    group = await get_group_or_404(group_id, db)
    require_owner(group, current_user.id)

    invitation = await db.get(Invitation, invitation_id)
    if invitation is None or invitation.group_id != group_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found")
    if invitation.status != InvitationStatus.pending:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot revoke invitation in status '{invitation.status}'",
        )
    invitation.status = InvitationStatus.revoked
    invitation.responded_at = datetime.now(timezone.utc)
    await db.commit()
