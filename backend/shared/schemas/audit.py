from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import Field

from backend.shared.schemas.common import APIModel


class AuditLogRead(APIModel):
    id: uuid.UUID
    actor_user_id: uuid.UUID | None = None
    action: str
    resource_type: str | None = None
    resource_id: str | None = None
    meta: dict = Field(default_factory=dict)
    ip_address: str | None = None
    user_agent: str | None = None
    created_at: datetime | None = None
