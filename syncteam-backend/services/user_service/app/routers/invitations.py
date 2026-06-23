"""Публичные ручки приглашений: просмотр по токену, принятие, отклонение."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import get_current_user
from app.events.publisher import publish_event
from app.models import Group, GroupMember, Invitation, InvitationStatus, User
from app.schemas import InvitationPublic


router = APIRouter(prefix="/invitations", tags=["invitations"])


async def _get_invitation_by_token(db: AsyncSession, token: str) -> Invitation:
    result = await db.execute(select(Invitation).where(Invitation.token == token))
    invitation = result.scalar_one_or_none()
    if invitation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found")
    return invitation


def _check_actionable(invitation: Invitation) -> None:
    """Бросает 400 если приглашение нельзя принять/отклонить."""
    now = datetime.now(timezone.utc)
    expires_at = invitation.expires_at
    # На случай naive datetime из БД — приведём к UTC-aware
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if invitation.status != InvitationStatus.pending:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invitation is '{invitation.status}', cannot be processed",
        )
    if expires_at < now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invitation has expired",
        )


@router.get(
    "/{token}",
    response_model=InvitationPublic,
    summary="Информация о приглашении (публично, без авторизации)",
)
async def get_invitation_public(
    token: str,
    db: AsyncSession = Depends(get_db),
) -> InvitationPublic:
    invitation = await _get_invitation_by_token(db, token)
    group = await db.get(Group, invitation.group_id)
    if group is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group no longer exists")

    expires_at = invitation.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    return InvitationPublic(
        group_id=group.id,
        group_name=group.name,
        email=invitation.email,
        status=invitation.status,
        expires_at=invitation.expires_at,
        is_expired=expires_at < datetime.now(timezone.utc),
    )


@router.post(
    "/{token}/accept",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Принять приглашение (email юзера должен совпадать с email приглашения)",
)
async def accept_invitation(
    token: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    invitation = await _get_invitation_by_token(db, token)
    _check_actionable(invitation)

    if invitation.email.lower() != current_user.email.lower():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invitation was sent to a different email",
        )

    # Идемпотентность: если уже участник — просто помечаем accepted
    member_q = await db.execute(
        select(GroupMember).where(
            GroupMember.group_id == invitation.group_id,
            GroupMember.user_id == current_user.id,
        )
    )
    was_added = False
    if member_q.scalar_one_or_none() is None:
        db.add(GroupMember(group_id=invitation.group_id, user_id=current_user.id))
        was_added = True

    invitation.status = InvitationStatus.accepted
    invitation.responded_at = datetime.now(timezone.utc)
    await db.commit()

    if was_added:
        group = await db.get(Group, invitation.group_id)
        if group is not None:
            await publish_event("group.member_added", {
                "group_id": str(group.id),
                "group_name": group.name,
                "owner_id": str(group.owner_id),
                "user_id": str(current_user.id),
                "user_email": current_user.email,
                "user_name": current_user.name,
                "invitation_id": str(invitation.id),
            })


@router.post(
    "/{token}/decline",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Отклонить приглашение",
)
async def decline_invitation(
    token: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    invitation = await _get_invitation_by_token(db, token)
    _check_actionable(invitation)

    if invitation.email.lower() != current_user.email.lower():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invitation was sent to a different email",
        )

    invitation.status = InvitationStatus.declined
    invitation.responded_at = datetime.now(timezone.utc)
    await db.commit()
