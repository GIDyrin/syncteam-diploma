"""Хелперы для тегов."""
from uuid import UUID

from fastapi import HTTPException, status as http_status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Tag


async def fetch_tags_for_group(
    db: AsyncSession,
    group_id: UUID,
    tag_ids: list[UUID],
) -> list[Tag]:
    """Возвращает Tag-объекты, принадлежащие группе. 400 если хоть один не найден или чужой."""
    if not tag_ids:
        return []

    # set чтобы убрать дубликаты
    unique = list({t for t in tag_ids})
    result = await db.execute(select(Tag).where(Tag.id.in_(unique)))
    tags = list(result.scalars().all())

    if len(tags) != len(unique) or any(t.group_id != group_id for t in tags):
        raise HTTPException(
            status_code=http_status.HTTP_400_BAD_REQUEST,
            detail="One or more tag_ids do not exist or belong to a different group",
        )
    return tags
