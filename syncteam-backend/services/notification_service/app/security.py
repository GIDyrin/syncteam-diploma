"""JWT decode (issue токенов делает только user_service)."""
from uuid import UUID

from jose import JWTError, jwt

from app.config import settings


def decode_token(token: str) -> UUID | None:
    try:
        payload = jwt.decode(
            token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM]
        )
        sub = payload.get("sub")
        if sub is None:
            return None
        return UUID(sub)
    except (JWTError, ValueError):
        return None
