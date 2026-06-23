from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Attachment(Base):
    """
    Файл, прикреплённый к задаче.

    Метаданные хранятся в БД, сам файл лежит на диске под именем
    `{id}{ext}` в директории settings.ATTACHMENT_DIR. URL для скачивания
    собирается через ATTACHMENT_URL_PREFIX, по образцу аватаров в
    user_service.
    """

    __tablename__ = "attachments"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    task_id: Mapped[UUID] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"),
        index=True,
    )
    uploader_id: Mapped[UUID] = mapped_column(index=True)

    # Оригинальное имя файла как загрузил юзер (для отображения)
    filename: Mapped[str] = mapped_column(String(255))
    # Имя на диске = {id}{ext}, не пересекается с filename
    storage_name: Mapped[str] = mapped_column(String(80))
    content_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(BigInteger)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
