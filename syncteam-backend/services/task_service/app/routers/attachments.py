"""Прикрепление файлов к задачам."""
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.deps import (
    get_current_user_id,
    task_with_member_access,
)
from app.models import Attachment
from app.schemas import AttachmentOut
from app.services.attachment import delete_attachment_file, save_attachment


router = APIRouter(prefix="/tasks", tags=["attachments"])


def _to_out(att: Attachment) -> AttachmentOut:
    """Преобразует ORM-объект в pydantic-схему с собранным download_url."""
    return AttachmentOut(
        id=att.id,
        task_id=att.task_id,
        uploader_id=att.uploader_id,
        filename=att.filename,
        content_type=att.content_type,
        size_bytes=att.size_bytes,
        download_url=f"{settings.ATTACHMENT_URL_PREFIX}/{att.storage_name}",
        created_at=att.created_at,
    )


# ===== Список =====

@router.get(
    "/{task_id}/attachments",
    response_model=list[AttachmentOut],
    summary="Список прикреплённых файлов задачи",
)
async def list_attachments(
    task_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> list[AttachmentOut]:
    await task_with_member_access(task_id, request, db, user_id)

    result = await db.execute(
        select(Attachment)
        .where(Attachment.task_id == task_id)
        .order_by(Attachment.created_at)
    )
    return [_to_out(a) for a in result.scalars().all()]


# ===== Загрузка =====

@router.post(
    "/{task_id}/attachments",
    response_model=AttachmentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Прикрепить файл к задаче",
)
async def upload_attachment(
    task_id: UUID,
    request: Request,
    file: UploadFile = File(...),
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> AttachmentOut:
    # Проверка членства + что задача существует
    await task_with_member_access(task_id, request, db, user_id)

    # Лимит «количество вложений на задачу»
    count_result = await db.execute(
        select(func.count())
        .select_from(Attachment)
        .where(Attachment.task_id == task_id)
    )
    current_count = count_result.scalar_one()
    if current_count >= settings.ATTACHMENT_MAX_PER_TASK:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Task already has the maximum of "
                f"{settings.ATTACHMENT_MAX_PER_TASK} attachments. "
                "Удалите ненужные файлы перед загрузкой новых."
            ),
        )

    # Сохранение файла на диск + создание записи в БД.
    # Если БД упадёт после save_attachment — на диске останется orphan-файл,
    # это неприятно но не критично (можно вычистить отдельным джобом).
    attachment_id, storage_name, size_bytes, content_type = await save_attachment(
        file=file,
        task_id=task_id,
        uploader_id=user_id,
    )

    attachment = Attachment(
        id=attachment_id,
        task_id=task_id,
        uploader_id=user_id,
        filename=file.filename or storage_name,
        storage_name=storage_name,
        content_type=content_type,
        size_bytes=size_bytes,
    )
    db.add(attachment)
    await db.commit()
    await db.refresh(attachment)

    return _to_out(attachment)


# ===== Удаление =====

@router.delete(
    "/{task_id}/attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить вложение (uploader или owner группы)",
)
async def delete_attachment(
    task_id: UUID,
    attachment_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    _task, group = await task_with_member_access(task_id, request, db, user_id)

    attachment = await db.get(Attachment, attachment_id)
    if attachment is None or attachment.task_id != task_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found"
        )

    is_uploader = attachment.uploader_id == user_id
    is_owner = str(group["owner_id"]) == str(user_id)
    if not (is_uploader or is_owner):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only uploader or group owner can delete this attachment",
        )

    storage_name = attachment.storage_name
    await db.delete(attachment)
    await db.commit()

    # Файл удаляем после коммита БД. Если файл уже отсутствует — это не ошибка
    # (может быть удалён вручную). Главное — БД-консистентность.
    delete_attachment_file(storage_name)


# ===== Раздача файла =====
# Маршрут плоский: /tasks/attachments/{storage_name}, без task_id —
# storage_name уникален (UUID-based), и так удобнее формировать URL.
# Доступ: проверяем что юзер — member группы, в которой лежит эта задача.

@router.get(
    "/attachments/{storage_name}",
    summary="Скачать файл (member группы)",
    include_in_schema=False,  # внутренняя ручка, в Swagger не нужна
)
async def get_attachment_file(
    storage_name: str,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    # Защита от path traversal
    if "/" in storage_name or ".." in storage_name or "\\" in storage_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename"
        )

    # Найдём запись чтобы (а) проверить что файл «легальный» (не палево
    # с диска через рандомный URL) и (б) узнать task_id для проверки прав.
    result = await db.execute(
        select(Attachment).where(Attachment.storage_name == storage_name)
    )
    attachment = result.scalar_one_or_none()
    if attachment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found"
        )

    # Проверяем что текущий юзер — member группы задачи.
    # task_with_member_access вернёт 403 если нет доступа, или 404 если
    # задача удалена (что странно — вложение должно было удалиться по cascade).
    await task_with_member_access(attachment.task_id, request, db, user_id)

    path = settings.ATTACHMENT_DIR / storage_name
    if not path.is_file():
        # Файл пропал с диска (раннее удаление? битый volume?).
        # Возвращаем 404 — это лучше чем 500.
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File missing from storage",
        )

    # Content-Disposition: inline — это позволяет картинкам отображаться
    # прямо в `<img src>`, а PDF — открываться в браузерной вьюшке.
    # Для скачивания фронт ставит на ссылку атрибут `download="filename"` —
    # браузер примет это как сигнал «при клике сохрани, не открывай».
    headers = {
        "Content-Disposition": f'inline; filename="{attachment.filename}"',
    }
    return FileResponse(
        path,
        media_type=attachment.content_type,
        headers=headers,
    )
