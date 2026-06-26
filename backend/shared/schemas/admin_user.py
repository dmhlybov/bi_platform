from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import EmailStr

from backend.models.enums import UserType
from backend.shared.schemas.common import APIModel


class AdminUserCreate(APIModel):
    email: EmailStr
    password: str
    user_type: UserType = UserType.client
    bitrix_user_id: str | None = None
    is_admin: bool = False
    full_name: str | None = None
    tags: list[str] = []
    is_active: bool = True


class AdminUserUpdate(APIModel):
    email: EmailStr | None = None
    password: str | None = None
    user_type: UserType | None = None
    bitrix_user_id: str | None = None
    is_admin: bool | None = None
    full_name: str | None = None
    tags: list[str] | None = None
    is_active: bool | None = None


class AdminUserRead(APIModel):
    id: uuid.UUID
    email: EmailStr
    user_type: UserType
    bitrix_user_id: str | None = None
    is_admin: bool
    full_name: str | None = None
    tags: list[str] = []
    is_active: bool
    is_verified: bool
    last_login_at: datetime | None = None
