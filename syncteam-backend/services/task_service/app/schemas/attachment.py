from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class AttachmentOut(BaseModel):
    """
    Метаданные прикреплённого файла. Сам файл скачивается отдельным
    GET'ом по `download_url`. Бэкенд формирует URL так:
       {ATTACHMENT_URL_PREFIX}/{storage_name}
    Фронт может его склеивать с base или брать как абсолютный относительный.
    """

    id: UUID
    task_id: UUID
    uploader_id: UUID
    filename: str           # оригинальное имя для отображения
    content_type: str
    size_bytes: int
    download_url: str       # GET /api/v1/tasks/attachments/{storage_name}
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
