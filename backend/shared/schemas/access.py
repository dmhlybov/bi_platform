from __future__ import annotations

import uuid
from datetime import datetime

from backend.models.enums import AccessRole
from backend.shared.schemas.common import APIModel


class DashboardAccessCreate(APIModel):
    user_id: uuid.UUID
    role: AccessRole = AccessRole.viewer


class DashboardAccessBulkCreate(APIModel):
    user_ids: list[uuid.UUID]
    role: AccessRole = AccessRole.viewer


class DashboardAccessByTagCreate(APIModel):
    tag: str
    role: AccessRole = AccessRole.viewer


class DashboardAccessRead(APIModel):
    id: int
    user_id: uuid.UUID
    role: AccessRole
    created_at: datetime | None = None


class DashboardTagAccessCreate(APIModel):
    tag: str
    role: AccessRole = AccessRole.viewer


class DashboardTagAccessRead(APIModel):
    id: int
    tag: str
    role: AccessRole
    created_at: datetime | None = None
