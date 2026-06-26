import uuid
from datetime import datetime
from typing import Any

from pydantic import Field, model_validator
from sqlalchemy import inspect
from sqlalchemy.exc import NoInspectionAvailable

from backend.models.enums import DatasetType
from backend.shared.schemas.common import APIModel
from backend.shared.schemas.data_source import DataSourceCreatorRead
from backend.shared.schemas.tag import TagRead


class DatasetBase(APIModel):
    source_id: uuid.UUID
    dataset_type: DatasetType
    name: str
    definition: dict = Field(default_factory=dict)
    row_limit: int | None = Field(default=None, ge=1, le=100000)


class DatasetCreate(DatasetBase):
    tag_ids: list[uuid.UUID] | None = None


class DatasetUpdate(APIModel):
    name: str | None = None
    definition: dict | None = None
    row_limit: int | None = Field(default=None, ge=1, le=100000)
    tag_ids: list[uuid.UUID] | None = None


class DatasetRead(DatasetBase):
    id: uuid.UUID
    columns: dict = Field(default_factory=dict)
    created_at: datetime | None = None
    updated_by_id: uuid.UUID | None = None
    updated_by: DataSourceCreatorRead | None = None
    cache_refreshed_at: datetime | None = None
    cache_expires_at: datetime | None = None
    tags: list[TagRead] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def _extract_cache(cls, v: Any) -> Any:
        try:
            state = inspect(v)
        except NoInspectionAvailable:
            return v

        # Проверяем, что у ORM-модели вообще есть mapped-атрибут cache
        if "cache" not in state.mapper.attrs:
            return v

        # Главное: не трогаем v.cache, если relationship не загружен.
        # Иначе SQLAlchemy попытается сделать lazy load внутри Pydantic.
        if "cache" in state.unloaded:
            return v

        cache = v.cache
        if cache is None:
            return v

        object.__setattr__(v, "cache_refreshed_at", cache.refreshed_at)
        object.__setattr__(v, "cache_expires_at", cache.expires_at)

        return v


class DatasetRefreshRequest(APIModel):
    max_rows: int | None = Field(default=None, ge=1)


class DatasetPreviewAdHocRequest(APIModel):
    """Превью без сохранения датасета: источник + определение. Поддержка батчей: offset + max_rows."""

    source_id: uuid.UUID
    definition: dict = Field(default_factory=dict)
    max_rows: int = Field(default=50, ge=1, le=500)
    offset: int = Field(default=0, ge=0)


class DatasetData(APIModel):
    dataset_id: uuid.UUID
    rows: list[dict]
    columns: list[str]
    refreshed_at: datetime | None = None
    has_more: bool = False
