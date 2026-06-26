from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import (
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.database import Base
from backend.models.enums import DataSourceType, DatasetType
from backend.models.user import User

if TYPE_CHECKING:
    from backend.models.cache import DatasetCache
    from backend.models.tags import Tag


class DataSource(Base):
    __tablename__ = "data_sources"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(255))
    source_type: Mapped[DataSourceType] = mapped_column(
        SAEnum(DataSourceType), default=DataSourceType.postgres
    )
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    secrets_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    datasets: Mapped[list[Dataset]] = relationship(
        back_populates="source", cascade="all, delete-orphan"
    )
    created_by: Mapped["User | None"] = relationship(
        "User", foreign_keys=[created_by_id], lazy="joined"
    )
    tags: Mapped[list["Tag"]] = relationship(
        "Tag", secondary="data_source_tags", lazy="selectin"
    )


class Dataset(Base):
    __tablename__ = "datasets"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id")
    )
    dataset_type: Mapped[DatasetType] = mapped_column(
        SAEnum(DatasetType), default=DatasetType.sql
    )
    name: Mapped[str] = mapped_column(String(255))
    definition: Mapped[dict] = mapped_column(JSON, default=dict)
    columns: Mapped[dict] = mapped_column(JSON, default=dict)
    row_limit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )

    source: Mapped[DataSource] = relationship(back_populates="datasets")
    updated_by: Mapped["User | None"] = relationship(
        "User", foreign_keys=[updated_by_id], lazy="joined"
    )
    cache: Mapped[DatasetCache | None] = relationship(
        "DatasetCache",
        back_populates="dataset",
        cascade="all, delete-orphan",
        uselist=False,
    )
    tags: Mapped[list["Tag"]] = relationship(
        "Tag", secondary="dataset_tags", lazy="selectin"
    )
