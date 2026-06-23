"""Обработка аватаров: валидация → ресайз (Pillow) → сохранение на диск."""
import io
from uuid import UUID

import aiofiles
from fastapi import HTTPException, UploadFile, status
from PIL import Image, UnidentifiedImageError

from app.config import settings


ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}


async def save_avatar(file: UploadFile, user_id: UUID) -> str:
    """
    Принимает UploadFile, валидирует, ресайзит до квадрата AVATAR_SIZE_PX
    и сохраняет как WEBP. Возвращает публичный URL вида
    /api/v1/users/avatars/<user_id>.webp
    """
    # Валидация content-type
    if file.content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported file type. Allowed: {', '.join(ALLOWED_CONTENT_TYPES)}",
        )

    # Чтение и валидация размера
    contents = await file.read()
    max_bytes = settings.AVATAR_MAX_SIZE_MB * 1024 * 1024
    if len(contents) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Avatar must be ≤ {settings.AVATAR_MAX_SIZE_MB} MB",
        )

    # Открытие через Pillow + ресайз
    try:
        img = Image.open(io.BytesIO(contents))
        img.verify()
        # После verify() поток нужно открыть заново
        img = Image.open(io.BytesIO(contents))
    except (UnidentifiedImageError, Exception):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image file",
        )

    # Конвертация в RGB (на случай RGBA / palette)
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGB")

    # Кроп по центру до квадрата + ресайз
    img = _crop_to_square(img)
    size = settings.AVATAR_SIZE_PX
    img = img.resize((size, size), Image.Resampling.LANCZOS)

    # Сохранение
    filename = f"{user_id}.webp"
    path = settings.AVATAR_DIR / filename

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="WEBP", quality=85, method=6)
    buf.seek(0)

    async with aiofiles.open(path, "wb") as f:
        await f.write(buf.read())

    return f"{settings.AVATAR_URL_PREFIX}/{filename}"


def delete_avatar(user_id: UUID) -> bool:
    """Удаляет файл аватара. Возвращает True если был удалён."""
    path = settings.AVATAR_DIR / f"{user_id}.webp"
    if path.exists():
        path.unlink()
        return True
    return False


def _crop_to_square(img: Image.Image) -> Image.Image:
    w, h = img.size
    if w == h:
        return img
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    return img.crop((left, top, left + side, top + side))
