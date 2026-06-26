import uuid
from datetime import datetime

from pydantic import Field

from backend.models.enums import DataSourceType
from backend.shared.schemas.common import APIModel
from backend.shared.schemas.tag import TagRead


class DataSourceCreatorRead(APIModel):
    """Краткая информация о пользователе, создавшем источник."""

    id: uuid.UUID
    email: str
    full_name: str | None = None


class DataSourceBase(APIModel):
    name: str
    source_type: DataSourceType
    config: dict = Field(default_factory=dict)


class DataSourceCreate(DataSourceBase):
    secrets: dict | None = None
    tag_ids: list[uuid.UUID] | None = None


class DataSourceUpdate(APIModel):
    name: str | None = None
    config: dict | None = None
    secrets: dict | None = None
    tag_ids: list[uuid.UUID] | None = None


class DataSourceRead(DataSourceBase):
    id: uuid.UUID
    created_by_id: uuid.UUID | None = None
    created_at: datetime | None = None
    created_by: DataSourceCreatorRead | None = None
    tags: list[TagRead] = Field(default_factory=list)


class TableInfo(APIModel):
    schema: str
    name: str
