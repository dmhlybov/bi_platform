from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import Field

from backend.models.enums import ChartType
from backend.shared.schemas.common import APIModel
from backend.shared.schemas.tag import TagRead


class ChartBase(APIModel):
    name: str
    chart_type: ChartType
    dataset_id: uuid.UUID | None = None
    mapping: dict = Field(default_factory=dict)
    options: dict = Field(default_factory=dict)
    config: dict = Field(default_factory=dict)


class ChartCreate(ChartBase):
    tag_ids: list[uuid.UUID] | None = None


class ChartUpdate(APIModel):
    name: str | None = None
    chart_type: ChartType | None = None
    dataset_id: uuid.UUID | None = None
    mapping: dict | None = None
    options: dict | None = None
    config: dict | None = None
    tag_ids: list[uuid.UUID] | None = None


class ChartRead(ChartBase):
    id: uuid.UUID
    created_at: datetime | None = None
    tags: list[TagRead] = Field(default_factory=list)


class ChartPreviewAdHoc(APIModel):
    dataset_id: uuid.UUID
    chart_type: str = "line"
    mapping: dict = Field(default_factory=dict)
    options: dict = Field(default_factory=dict)
    config: dict = Field(default_factory=dict)


class DashboardChartCreate(APIModel):
    chart_id: uuid.UUID
    display_name: str | None = None
    instance_filters: dict = Field(default_factory=dict)


class DashboardChartUpdate(APIModel):
    display_name: str | None = None
    instance_filters: dict | None = None


class DashboardChartRead(APIModel):
    id: uuid.UUID
    chart_id: uuid.UUID
    display_name: str | None = None
    span: int | None = None
    instance_filters: dict = Field(default_factory=dict)
    name: str = ""
    chart_type: str = "line"
    dataset_id: uuid.UUID | None = None
    mapping: dict = Field(default_factory=dict)
    options: dict = Field(default_factory=dict)
    config: dict = Field(default_factory=dict)


class UserChartPreferenceRead(APIModel):
    chart_id: uuid.UUID
    display_name: str | None = None
    span: int | None = None
    height: int | None = None


class UserChartPreferenceUpdate(APIModel):
    display_name: str | None = None
    span: int | None = None
    height: int | None = None
