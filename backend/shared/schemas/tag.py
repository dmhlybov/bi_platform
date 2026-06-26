from __future__ import annotations

import uuid
from datetime import datetime

from backend.shared.schemas.common import APIModel


class TagRead(APIModel):
    id: uuid.UUID
    name: str
    color: str | None = None
    created_at: datetime | None = None


class TagCreate(APIModel):
    name: str
    color: str | None = None


class TagUpdate(APIModel):
    name: str | None = None
    color: str | None = None
