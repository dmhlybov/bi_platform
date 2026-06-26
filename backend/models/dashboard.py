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
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.database import Base
from backend.models.enums import AccessRole, ChartType

if TYPE_CHECKING:
    from backend.models.tags import Tag


class Dashboard(Base):
    __tablename__ = "dashboards"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    layout: Mapped[dict] = mapped_column(JSON, default=dict)
    public_token: Mapped[str | None] = mapped_column(
        String(64), nullable=True, index=True
    )
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    dashboard_charts: Mapped[list["DashboardChart"]] = relationship(
        back_populates="dashboard", cascade="all, delete-orphan"
    )
    accesses: Mapped[list[DashboardAccess]] = relationship(
        back_populates="dashboard", cascade="all, delete-orphan"
    )
    dashboard_tags: Mapped[list["DashboardTag"]] = relationship(
        back_populates="dashboard", cascade="all, delete-orphan"
    )
    tag_accesses: Mapped[list[DashboardTagAccess]] = relationship(
        back_populates="dashboard", cascade="all, delete-orphan"
    )
    filters: Mapped[list[DashboardFilter]] = relationship(
        back_populates="dashboard", cascade="all, delete-orphan"
    )

    @property
    def tags(self) -> list[str]:
        """Labels/tags on the dashboard (for display, filtering). Not to be confused with tag_accesses (user tag access)."""
        return [t.tag for t in self.dashboard_tags]

    @property
    def charts(self) -> list[dict]:
        """Charts for API response - merges chart definition with dashboard overrides."""
        result = []
        for dc in self.dashboard_charts:
            cd = dc.chart_definition
            result.append(
                {
                    "id": dc.id,
                    "chart_id": dc.chart_id,
                    "display_name": dc.display_name,
                    "span": dc.span,
                    "instance_filters": dc.instance_filters or {},
                    "name": cd.name if cd else "",
                    "chart_type": cd.chart_type.value if cd else "line",
                    "dataset_id": cd.dataset_id if cd else None,
                    "mapping": cd.mapping or {},
                    "options": cd.options or {},
                    "config": cd.config or {},
                }
            )
        return result


class DashboardTag(Base):
    """Tag label on a dashboard (Общие → Теги дашборда). Not used for access."""

    __tablename__ = "dashboard_tags"
    __table_args__ = (UniqueConstraint("dashboard_id", "tag", name="uq_dashboard_tag"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    dashboard_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("dashboards.id")
    )
    tag: Mapped[str] = mapped_column(String(128))
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    dashboard: Mapped[Dashboard] = relationship(back_populates="dashboard_tags")


class DashboardAccess(Base):
    __tablename__ = "dashboard_access"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    dashboard_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("dashboards.id")
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    role: Mapped[AccessRole] = mapped_column(
        SAEnum(AccessRole), default=AccessRole.viewer
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    dashboard: Mapped[Dashboard] = relationship(back_populates="accesses")


class DashboardTagAccess(Base):
    __tablename__ = "dashboard_tag_access"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    dashboard_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("dashboards.id")
    )
    tag: Mapped[str] = mapped_column(String(128))
    role: Mapped[AccessRole] = mapped_column(
        SAEnum(AccessRole), default=AccessRole.viewer
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    dashboard: Mapped[Dashboard] = relationship(back_populates="tag_accesses")


class DashboardFilter(Base):
    __tablename__ = "dashboard_filters"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    dashboard_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("dashboards.id")
    )
    definition: Mapped[dict] = mapped_column(JSON, default=dict)

    dashboard: Mapped[Dashboard] = relationship(back_populates="filters")


class ChartDefinition(Base):
    """Standalone chart definition (admin-only). Can be reused in multiple dashboards."""

    __tablename__ = "chart_definitions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    dataset_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("datasets.id"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(255))
    chart_type: Mapped[ChartType] = mapped_column(
        SAEnum(ChartType), default=ChartType.line
    )
    mapping: Mapped[dict] = mapped_column(JSON, default=dict)
    options: Mapped[dict] = mapped_column(JSON, default=dict)
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    dashboard_charts: Mapped[list["DashboardChart"]] = relationship(
        back_populates="chart_definition", cascade="all, delete-orphan"
    )
    tags: Mapped[list["Tag"]] = relationship(
        "Tag", secondary="chart_definition_tags", lazy="selectin"
    )


class DashboardChart(Base):
    """Chart instance on a dashboard. Links dashboard to chart definition with per-dashboard overrides."""

    __tablename__ = "dashboard_charts"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    dashboard_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("dashboards.id", ondelete="CASCADE")
    )
    chart_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("chart_definitions.id", ondelete="CASCADE")
    )
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    display_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    span: Mapped[int | None] = mapped_column(nullable=True)  # 1, 2, or 3
    instance_filters: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    dashboard: Mapped[Dashboard] = relationship(back_populates="dashboard_charts")
    chart_definition: Mapped[ChartDefinition] = relationship(
        back_populates="dashboard_charts"
    )
    user_preferences: Mapped[list["UserChartPreference"]] = relationship(
        back_populates="dashboard_chart", cascade="all, delete-orphan"
    )


class UserDashboardSettings(Base):
    """Per-user personal name and description for a dashboard."""

    __tablename__ = "user_dashboard_settings"
    __table_args__ = (
        UniqueConstraint("user_id", "dashboard_id", name="uq_user_dashboard_settings"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    dashboard_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("dashboards.id", ondelete="CASCADE"),
        nullable=False,
    )
    personal_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    personal_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class UserChartPreference(Base):
    """Per-user display name and span for a chart instance on dashboard."""

    __tablename__ = "user_chart_preference"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "dashboard_chart_id", name="uq_user_chart_preference"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    dashboard_chart_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("dashboard_charts.id", ondelete="CASCADE"),
        nullable=False,
    )
    display_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    span: Mapped[int | None] = mapped_column(nullable=True)  # 1‑3: width in columns
    height: Mapped[int | None] = mapped_column(nullable=True)  # 1‑3: height in rows
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    dashboard_chart: Mapped[DashboardChart] = relationship(
        back_populates="user_preferences"
    )
