"""Комментарии к задачам."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import (
    get_current_user_id,
    task_with_member_access,
)
from app.models import Comment
from app.schemas import CommentCreate, CommentOut


router = APIRouter(prefix="/tasks/{task_id}/comments", tags=["comments"])


@router.get("", response_model=list[CommentOut])
async def list_comments(
    task_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> list[Comment]:
    await task_with_member_access(task_id, request, db, user_id)
    result = await db.execute(
        select(Comment).where(Comment.task_id == task_id).order_by(Comment.created_at)
    )
    return list(result.scalars().all())


@router.post("", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
async def add_comment(
    task_id: UUID,
    payload: CommentCreate,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Comment:
    await task_with_member_access(task_id, request, db, user_id)
    comment = Comment(task_id=task_id, author_id=user_id, body=payload.body)
    db.add(comment)
    await db.commit()
    await db.refresh(comment)
    return comment


@router.delete(
    "/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить комментарий (автор комментария или owner группы)",
)
async def delete_comment(
    task_id: UUID,
    comment_id: UUID,
    request: Request,
    user_id: UUID = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    _task, group = await task_with_member_access(task_id, request, db, user_id)
    comment = await db.get(Comment, comment_id)
    if comment is None or comment.task_id != task_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")

    is_author = comment.author_id == user_id
    is_owner = str(group["owner_id"]) == str(user_id)
    if not (is_author or is_owner):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only comment author or group owner can delete this comment",
        )
    await db.delete(comment)
    await db.commit()
