"""Tags CRUD (admin only)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.permissions import require_admin
from backend.database import get_async_session
from backend.models.tags import Tag
from backend.shared.schemas.tag import TagCreate, TagRead, TagUpdate

router = APIRouter()


@router.get("/", response_model=list[TagRead])
async def list_tags(
    search: str | None = None,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[Tag]:
    stmt = select(Tag).order_by(Tag.name)
    if search:
        stmt = stmt.where(Tag.name.ilike(f"%{search}%"))
    result = await session.execute(stmt)
    return list(result.scalars().all())


@router.post("/", response_model=TagRead, status_code=status.HTTP_201_CREATED)
async def create_tag(
    payload: TagCreate,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Tag:
    existing = await session.execute(select(Tag).where(Tag.name == payload.name))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Tag '{payload.name}' already exists",
        )
    tag = Tag(id=uuid.uuid4(), name=payload.name, color=payload.color)
    session.add(tag)
    await session.commit()
    await session.refresh(tag)
    return tag


@router.patch("/{tag_id}", response_model=TagRead)
async def update_tag(
    tag_id: uuid.UUID,
    payload: TagUpdate,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Tag:
    result = await session.execute(select(Tag).where(Tag.id == tag_id))
    tag = result.scalar_one_or_none()
    if not tag:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found"
        )
    if payload.name is not None:
        tag.name = payload.name
    if payload.color is not None:
        tag.color = payload.color
    await session.commit()
    await session.refresh(tag)
    return tag


@router.delete(
    "/{tag_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def delete_tag(
    tag_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Response:
    result = await session.execute(select(Tag).where(Tag.id == tag_id))
    tag = result.scalar_one_or_none()
    if not tag:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found"
        )
    await session.delete(tag)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
