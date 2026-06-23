"""Прикрепление файлов к задачам: валидация → сохранение на диск → метаданные в БД."""
import os
from pathlib import PurePath
from uuid import UUID, uuid4

import aiofiles
from fastapi import HTTPException, UploadFile, status

from app.config import settings


# Whitelist МОЖНО считать и из env, но для курсача проще зашить —
# на защите видно сразу что и как можно загружать.
ALLOWED_CONTENT_TYPES: set[str] = {
    # Изображения
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/svg+xml",
    # PDF
    "application/pdf",
    # Текст
    "text/plain",
    "text/csv",
    "text/markdown",
    # Office (новые форматы)
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",  # .docx
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",        # .xlsx
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",  # .pptx
    # Old office
    "application/msword",
    "application/vnd.ms-excel",
    # Архивы
    "application/zip",
    "application/x-7z-compressed",
    "application/x-rar-compressed",
    "application/x-tar",
    "application/gzip",
    # JSON
    "application/json",
}

# Разрешённые расширения — берутся из имени файла как fallback,
# если content-type вдруг "application/octet-stream" (некоторые
# браузеры так делают для неизвестных типов).
ALLOWED_EXTENSIONS: set[str] = {
    ".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg",
    ".pdf",
    ".txt", ".csv", ".md",
    ".docx", ".xlsx", ".pptx", ".doc", ".xls",
    ".zip", ".7z", ".rar", ".tar", ".gz",
    ".json",
}


def _safe_extension(filename: str) -> str:
    """
    Извлекает расширение из имени файла. Возвращает '' если расширения нет.
    Защита от path traversal: PurePath берёт только последнюю компоненту,
    `..` или `/` в имени файла не сработают как путь.
    """
    base = PurePath(filename).name
    suffix = PurePath(base).suffix.lower()
    return suffix


async def save_attachment(
    file: UploadFile,
    task_id: UUID,
    uploader_id: UUID,
) -> tuple[UUID, str, int, str]:
    """
    Принимает UploadFile, валидирует, сохраняет на диск.

    Возвращает кортеж (attachment_id, storage_name, size_bytes, content_type)
    — этого достаточно чтобы вызывающий код создал запись в БД.

    Сам не пишет в БД, чтобы можно было использовать в одной транзакции
    с другими операциями.
    """
    # ===== Валидация content-type =====
    content_type = (file.content_type or "").lower()
    extension = _safe_extension(file.filename or "")

    # Разрешаем если совпадает content-type ИЛИ расширение из whitelist'а.
    # Так браузерный «application/octet-stream» не блокирует загрузку
    # легитимного `.docx` файла.
    type_ok = content_type in ALLOWED_CONTENT_TYPES
    ext_ok = extension in ALLOWED_EXTENSIONS

    if not type_ok and not ext_ok:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=(
                "Unsupported file type. "
                "Если вы уверены, что файл корректный, переименуйте его с "
                "правильным расширением (.pdf, .docx, .png и т.д.)."
            ),
        )

    # ===== Чтение и валидация размера =====
    contents = await file.read()
    max_bytes = settings.ATTACHMENT_MAX_SIZE_MB * 1024 * 1024
    if len(contents) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File must be ≤ {settings.ATTACHMENT_MAX_SIZE_MB} MB",
        )
    if len(contents) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Empty file",
        )

    # ===== Сохранение на диск =====
    attachment_id = uuid4()
    # Используем расширение если есть, иначе .bin
    storage_name = f"{attachment_id}{extension or '.bin'}"
    path = settings.ATTACHMENT_DIR / storage_name

    async with aiofiles.open(path, "wb") as f:
        await f.write(contents)

    return attachment_id, storage_name, len(contents), content_type or "application/octet-stream"


def delete_attachment_file(storage_name: str) -> bool:
    """Удаляет файл с диска. Возвращает True если был удалён."""
    # Защита от path traversal на всякий случай (storage_name мы сами
    # генерируем, но лучше перестраховаться)
    if "/" in storage_name or ".." in storage_name or "\\" in storage_name:
        return False

    path = settings.ATTACHMENT_DIR / storage_name
    if path.exists() and path.is_file():
        try:
            path.unlink()
            return True
        except OSError:
            return False
    return False
