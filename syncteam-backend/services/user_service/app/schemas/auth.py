from uuid import UUID

from pydantic import BaseModel


class Token(BaseModel):
    """Полный набор токенов, выдаётся при login и refresh."""
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int  # секунд (для access)
    refresh_expires_in: int  # секунд (для refresh)


class AccessTokenOnly(BaseModel):
    """Используется при /auth/refresh — refresh не ротейтим в MVP."""
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenPayload(BaseModel):
    sub: UUID  # user_id
    exp: int
