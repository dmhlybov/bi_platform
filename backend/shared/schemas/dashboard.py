from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import Field

from backend.shared.schemas.chart import DashboardChartRead
from backend.shared.schemas.common import APIModel


class DashboardBase(APIModel):
    name: str
    description: str | None = None
    layout: dict = Field(default_factory=dict)
    is_public: bool = False


class DashboardCreate(DashboardBase):
    pass


class DashboardUpdate(APIModel):
    name: str | None = None
    description: str | None = None
    layout: dict | None = None
    is_public: bool | None = None


class DashboardFilterCreate(APIModel):
    definition: dict = Field(default_factory=dict)


class DashboardFilterRead(APIModel):
    id: int
    definition: dict = Field(default_factory=dict)


class DashboardTagRead(APIModel):
    id: int
    tag: str


class DashboardTagCreate(APIModel):
    tag: str


class UserDashboardSettingsRead(APIModel):
    personal_name: str | None = None
    personal_description: str | None = None


class UserDashboardSettingsUpdate(APIModel):
    personal_name: str | None = None
    personal_description: str | None = None


class DashboardRead(APIModel):
    id: uuid.UUID
    name: str
    description: str | None = None
    layout: dict
    public_token: str | None = None
    created_by_id: uuid.UUID | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    charts: list[DashboardChartRead] = Field(default_factory=list)
    filters: list[DashboardFilterRead] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
