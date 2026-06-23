from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models.invitation import InvitationStatus


class InvitationCreate(BaseModel):
    email: EmailStr
    expires_in_days: int = Field(default=7, ge=1, le=30)


class InvitationOut(BaseModel):
    """Полное представление — для owner-а."""
    id: UUID
    group_id: UUID
    email: EmailStr
    token: str
    status: InvitationStatus
    expires_at: datetime
    created_at: datetime
    responded_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class InvitationPublic(BaseModel):
    """Что видит приглашаемый, переходя по ссылке."""
    group_id: UUID
    group_name: str
    email: EmailStr
    status: InvitationStatus
    expires_at: datetime
    is_expired: bool
