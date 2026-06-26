from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi_users import exceptions as fastapi_users_exceptions
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.backend import get_jwt_strategy
from backend.auth.dependencies import get_user_manager
from backend.auth.permissions import require_admin
from backend.database import get_async_session
from backend.models.enums import UserType
from backend.models.user import User
from backend.shared.schemas.admin_user import (
    AdminUserCreate,
    AdminUserRead,
    AdminUserUpdate,
)
from backend.shared.schemas.user import UserCreate, UserRead, UserUpdate
from backend.services.audit import log_action

router = APIRouter()


@router.get("/tags", response_model=list[str])
async def list_all_tags(
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[str]:
    """Return distinct tag values from all users (for access-by-tag UI)."""
    result = await session.execute(select(User.tags))
    all_tags = []
    for (tags,) in result.all():
        if tags:
            all_tags.extend(tags)
    return sorted(set(all_tags))


@router.get("/", response_model=list[AdminUserRead])
async def list_users(
    user_type: UserType | None = None,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[User]:
    stmt = select(User).order_by(User.email)
    if user_type:
        stmt = stmt.where(User.user_type == user_type)
    result = await session.execute(stmt)
    return list(result.scalars().all())


@router.get("/{user_id}", response_model=AdminUserRead)
async def get_user(
    user_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> User:
    result = await session.execute(select(User).where(User.id == user_id))
    target_user = result.scalar_one_or_none()
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
    return target_user


@router.post("/{user_id}/login-as")
async def login_as_user(
    user_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> dict:
    """Администратор получает JWT для входа под указанным пользователем."""
    result = await session.execute(select(User).where(User.id == user_id))
    target_user = result.scalar_one_or_none()
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
    if not target_user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot log in as inactive user",
        )
    token = await get_jwt_strategy().write_token(target_user)
    await log_action(
        session,
        actor_user_id=user.id,
        action="user.login_as",
        resource_type="user",
        resource_id=str(target_user.id),
        request=request,
        meta={"target_email": target_user.email},
    )
    await session.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": UserRead.model_validate(target_user),
    }


@router.post("/", response_model=AdminUserRead, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: AdminUserCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
    user_manager=Depends(get_user_manager),
) -> User:
    if payload.user_type == UserType.client and payload.is_admin:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Client cannot be admin"
        )

    user_create = UserCreate(
        email=payload.email,
        password=payload.password,
        is_active=payload.is_active,
        user_type=payload.user_type,
        bitrix_user_id=payload.bitrix_user_id,
        is_admin=payload.is_admin,
        full_name=payload.full_name,
        tags=payload.tags,
    )
    try:
        created_user = await user_manager.create(
            user_create, safe=True, request=request
        )
    except fastapi_users_exceptions.UserAlreadyExists as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="User already exists"
        ) from exc

    if hasattr(created_user, "tags"):
        created_user.tags = list(payload.tags) if payload.tags else []
    await session.flush()

    await log_action(
        session,
        actor_user_id=user.id,
        action="user.create",
        resource_type="user",
        resource_id=str(created_user.id),
        request=request,
        meta={"user_type": created_user.user_type.value, "email": created_user.email},
    )
    await session.commit()
    return created_user


@router.patch("/{user_id}", response_model=AdminUserRead)
async def update_user(
    user_id: uuid.UUID,
    payload: AdminUserUpdate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
    user_manager=Depends(get_user_manager),
) -> User:
    try:
        target_user = await user_manager.get(user_id)
    except fastapi_users_exceptions.UserNotExists as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        ) from exc

    new_user_type = payload.user_type or target_user.user_type
    new_is_admin = (
        payload.is_admin if payload.is_admin is not None else target_user.is_admin
    )
    if new_user_type == UserType.client and new_is_admin:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Client cannot be admin"
        )

    update_data = payload.model_dump(exclude_unset=True)
    user_update = UserUpdate(**update_data)
    updated_user = await user_manager.update(
        user_update, target_user, safe=True, request=request
    )

    await log_action(
        session,
        actor_user_id=user.id,
        action="user.update",
        resource_type="user",
        resource_id=str(updated_user.id),
        request=request,
    )
    await session.commit()
    return updated_user
