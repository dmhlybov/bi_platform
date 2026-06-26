from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import and_, delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auth.dependencies import current_active_user
from backend.auth.permissions import require_admin, require_employee
from backend.database import get_async_session
from backend.models.cache import DatasetCache
from backend.models.data_source import DataSource, Dataset
from backend.models.dashboard import (
    ChartDefinition,
    Dashboard,
    DashboardAccess,
    DashboardChart,
    DashboardFilter,
    DashboardTag,
    DashboardTagAccess,
    UserChartPreference,
    UserDashboardSettings,
)
from backend.models.enums import AccessRole, UserType
from backend.models.user import User
from backend.shared.schemas.access import (
    DashboardAccessBulkCreate,
    DashboardAccessByTagCreate,
    DashboardAccessCreate,
    DashboardAccessRead,
    DashboardTagAccessCreate,
    DashboardTagAccessRead,
)
from backend.shared.schemas.chart import (
    DashboardChartCreate,
    DashboardChartUpdate,
    UserChartPreferenceRead,
    UserChartPreferenceUpdate,
)
from backend.shared.schemas.dashboard import (
    DashboardCreate,
    DashboardFilterCreate,
    DashboardFilterRead,
    DashboardRead,
    DashboardTagCreate,
    DashboardTagRead,
    DashboardUpdate,
    UserDashboardSettingsRead,
    UserDashboardSettingsUpdate,
)
from backend.shared.schemas.dataset import DatasetData
from backend.services.audit import log_action
from backend.services.datasets import fetch_dataset_rows
from backend.services.transforms import (
    apply_aggregation,
    apply_filter_groups,
    apply_filters,
)

router = APIRouter()


async def _get_dashboard(
    session: AsyncSession, dashboard_id: uuid.UUID, *, with_relations: bool = True
) -> Dashboard | None:
    stmt = select(Dashboard).where(Dashboard.id == dashboard_id)
    if with_relations:
        stmt = stmt.options(
            selectinload(Dashboard.dashboard_charts).selectinload(
                DashboardChart.chart_definition
            ),
            selectinload(Dashboard.filters),
            selectinload(Dashboard.dashboard_tags),
            selectinload(Dashboard.tag_accesses),
        )
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


async def _get_access(
    session: AsyncSession, dashboard_id: uuid.UUID, user_id: uuid.UUID
) -> DashboardAccess | None:
    result = await session.execute(
        select(DashboardAccess).where(
            and_(
                DashboardAccess.dashboard_id == dashboard_id,
                DashboardAccess.user_id == user_id,
            )
        )
    )
    return result.scalar_one_or_none()


async def _has_tag_view_access(
    session: AsyncSession, dashboard_id: uuid.UUID, user: User
) -> bool:
    if not user.tags:
        return False
    result = await session.execute(
        select(DashboardTagAccess).where(
            and_(
                DashboardTagAccess.dashboard_id == dashboard_id,
                DashboardTagAccess.tag.in_(user.tags),
                DashboardTagAccess.role == AccessRole.viewer,
            )
        )
    )
    return result.scalar_one_or_none() is not None


async def _get_tag_editor_access(
    session: AsyncSession, dashboard_id: uuid.UUID, user: User
) -> bool:
    if not user.tags:
        return False
    result = await session.execute(
        select(DashboardTagAccess).where(
            and_(
                DashboardTagAccess.dashboard_id == dashboard_id,
                DashboardTagAccess.tag.in_(user.tags),
                DashboardTagAccess.role == AccessRole.editor,
            )
        )
    )
    return result.scalar_one_or_none() is not None


async def _require_dashboard_view(
    session: AsyncSession, dashboard_id: uuid.UUID, user: User
) -> Dashboard:
    dashboard = await _get_dashboard(session, dashboard_id)
    if not dashboard:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found"
        )

    if user.is_admin:
        return dashboard

    access = await _get_access(session, dashboard_id, user.id)
    if access:
        return dashboard
    if await _has_tag_view_access(session, dashboard_id, user):
        return dashboard
    if await _get_tag_editor_access(session, dashboard_id, user):
        return dashboard
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")


async def _require_dashboard_edit(
    session: AsyncSession, dashboard_id: uuid.UUID, user: User
) -> Dashboard:
    dashboard = await _get_dashboard(session, dashboard_id)
    if not dashboard:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found"
        )

    if user.is_admin:
        return dashboard

    if user.user_type != UserType.employee:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Edit access denied"
        )

    access = await _get_access(session, dashboard_id, user.id)
    if access and access.role == AccessRole.editor:
        return dashboard
    if await _get_tag_editor_access(session, dashboard_id, user):
        return dashboard
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN, detail="Edit access denied"
    )


def _ensure_public_token(dashboard: Dashboard) -> None:
    if not dashboard.public_token:
        dashboard.public_token = secrets.token_urlsafe(32)


@router.post("/", response_model=DashboardRead, status_code=status.HTTP_201_CREATED)
async def create_dashboard(
    payload: DashboardCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_employee),
) -> Dashboard:
    dashboard = Dashboard(
        name=payload.name,
        layout=payload.layout or {},
        created_by_id=user.id,
    )
    if payload.is_public:
        _ensure_public_token(dashboard)

    session.add(dashboard)
    await session.flush()

    access = DashboardAccess(
        dashboard_id=dashboard.id,
        user_id=user.id,
        role=AccessRole.editor,
    )
    session.add(access)

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.create",
        resource_type="dashboard",
        resource_id=str(dashboard.id),
        request=request,
    )

    await session.commit()
    # Re-load with relations so DashboardRead can serialize charts, filters, tags
    stmt = (
        select(Dashboard)
        .where(Dashboard.id == dashboard.id)
        .options(
            selectinload(Dashboard.dashboard_charts).selectinload(
                DashboardChart.chart_definition
            ),
            selectinload(Dashboard.filters),
            selectinload(Dashboard.dashboard_tags),
            selectinload(Dashboard.tag_accesses),
            selectinload(Dashboard.accesses),
        )
    )
    result = await session.execute(stmt)
    dashboard = result.scalar_one()
    return dashboard


@router.get("/", response_model=list[DashboardRead])
async def list_dashboards(
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
) -> list[Dashboard]:
    stmt = (
        select(Dashboard)
        .options(
            selectinload(Dashboard.dashboard_charts).selectinload(
                DashboardChart.chart_definition
            ),
            selectinload(Dashboard.filters),
            selectinload(Dashboard.dashboard_tags),
            selectinload(Dashboard.tag_accesses),
        )
        .order_by(Dashboard.created_at.desc())
    )

    if not user.is_admin:
        sub_user = select(DashboardAccess.dashboard_id).where(
            DashboardAccess.user_id == user.id
        )
        if user.tags:
            sub_tag = select(DashboardTagAccess.dashboard_id).where(
                DashboardTagAccess.tag.in_(user.tags)
            )
            stmt = stmt.where(
                or_(Dashboard.id.in_(sub_user), Dashboard.id.in_(sub_tag))
            )
        else:
            stmt = stmt.where(Dashboard.id.in_(sub_user))

    result = await session.execute(stmt)
    return list(result.scalars().unique().all())


@router.get("/public/{token}", response_model=DashboardRead)
async def get_public_dashboard(
    token: str,
    session: AsyncSession = Depends(get_async_session),
) -> Dashboard:
    stmt = (
        select(Dashboard)
        .where(Dashboard.public_token == token)
        .options(
            selectinload(Dashboard.dashboard_charts).selectinload(
                DashboardChart.chart_definition
            ),
            selectinload(Dashboard.filters),
            selectinload(Dashboard.dashboard_tags),
            selectinload(Dashboard.tag_accesses),
        )
    )
    result = await session.execute(stmt)
    dashboard = result.scalar_one_or_none()
    if not dashboard:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found"
        )
    return dashboard


@router.get("/public/{token}/charts/{chart_id}/data", response_model=DatasetData)
async def get_public_chart_data(
    token: str,
    chart_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
) -> DatasetData:
    stmt = (
        select(DashboardChart)
        .join(Dashboard, Dashboard.id == DashboardChart.dashboard_id)
        .where(Dashboard.public_token == token, DashboardChart.id == chart_id)
        .options(selectinload(DashboardChart.chart_definition))
    )
    result = await session.execute(stmt)
    dc = result.scalar_one_or_none()
    if not dc or not dc.chart_definition:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )
    cd = dc.chart_definition
    if not cd.dataset_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Chart has no dataset"
        )

    cache_result = await session.execute(
        select(DatasetCache).where(DatasetCache.dataset_id == cd.dataset_id)
    )
    cache = cache_result.scalar_one_or_none()
    cache_valid = cache and (
        cache.expires_at is None or cache.expires_at > datetime.now(timezone.utc)
    )

    if not cache_valid:
        dataset_result = await session.execute(
            select(Dataset).where(Dataset.id == cd.dataset_id)
        )
        dataset = dataset_result.scalar_one_or_none()
        if not dataset:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found"
            )
        source_result = await session.execute(
            select(DataSource).where(DataSource.id == dataset.source_id)
        )
        source = source_result.scalar_one_or_none()
        if not source:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
            )
        rows, columns = await fetch_dataset_rows(source, dataset, max_rows=None)
        payload = {"rows": rows, "columns": columns}
        refreshed_at = datetime.now(timezone.utc)
        expires_at = refreshed_at + timedelta(hours=24)
        if cache:
            cache.payload = payload
            cache.refreshed_at = refreshed_at
            cache.expires_at = expires_at
        else:
            cache = DatasetCache(
                dataset_id=dataset.id,
                payload=payload,
                refreshed_at=refreshed_at,
                expires_at=expires_at,
            )
            session.add(cache)
        dataset.columns = {"columns": columns}
        await session.commit()
    else:
        payload = cache.payload or {}

    filter_result = await session.execute(
        select(DashboardFilter).where(DashboardFilter.dashboard_id == dc.dashboard_id)
    )
    filter_defs = [item.definition or {} for item in filter_result.scalars().all()]

    rows = payload.get("rows", [])
    rows = apply_filter_groups(rows, filter_defs)
    rows = apply_filters(rows, dc.instance_filters or {})
    rows = apply_aggregation(rows, (cd.options or {}).get("aggregation"))
    columns = list(rows[0].keys()) if rows else []
    return DatasetData(
        dataset_id=cd.dataset_id,
        rows=rows,
        columns=columns,
        refreshed_at=cache.refreshed_at,
    )


@router.get("/{dashboard_id}", response_model=DashboardRead)
async def get_dashboard(
    dashboard_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> Dashboard:
    return await _require_dashboard_view(session, dashboard_id, user)


@router.patch("/{dashboard_id}", response_model=DashboardRead)
async def update_dashboard(
    dashboard_id: uuid.UUID,
    payload: DashboardUpdate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> Dashboard:
    dashboard = await _require_dashboard_edit(session, dashboard_id, user)

    if payload.name is not None:
        dashboard.name = payload.name
    if payload.description is not None:
        dashboard.description = payload.description
    if payload.layout is not None:
        dashboard.layout = payload.layout
    publishing = False
    if payload.is_public is not None:
        if payload.is_public:
            publishing = not dashboard.public_token
            _ensure_public_token(dashboard)
        else:
            dashboard.public_token = None

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.update",
        resource_type="dashboard",
        resource_id=str(dashboard.id),
        request=request,
    )
    if publishing:
        await log_action(
            session,
            actor_user_id=user.id,
            action="dashboard.publish",
            resource_type="dashboard",
            resource_id=str(dashboard.id),
            request=request,
            meta={"dashboard_id": str(dashboard.id), "user_id": str(user.id)},
        )
    await session.commit()
    # Re-load with all relations after commit — expire_on_commit=True expires everything,
    # partial refresh causes MissingGreenlet when Pydantic accesses dashboard_charts/filters
    stmt = (
        select(Dashboard)
        .where(Dashboard.id == dashboard_id)
        .options(
            selectinload(Dashboard.dashboard_charts).selectinload(
                DashboardChart.chart_definition
            ),
            selectinload(Dashboard.filters),
            selectinload(Dashboard.dashboard_tags),
            selectinload(Dashboard.tag_accesses),
            selectinload(Dashboard.accesses),
        )
    )
    result = await session.execute(stmt)
    return result.scalar_one()


@router.get("/{dashboard_id}/tags", response_model=list[DashboardTagRead])
async def list_dashboard_tags(
    dashboard_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[DashboardTag]:
    """List dashboard tag labels (Общие → Теги дашборда). Not user tag access."""
    await _require_dashboard_edit(session, dashboard_id, user)
    result = await session.execute(
        select(DashboardTag).where(DashboardTag.dashboard_id == dashboard_id)
    )
    return list(result.scalars().all())


@router.post(
    "/{dashboard_id}/tags",
    response_model=DashboardTagRead,
    status_code=status.HTTP_201_CREATED,
)
async def add_dashboard_tag(
    dashboard_id: uuid.UUID,
    payload: DashboardTagCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DashboardTag:
    """Add a tag label to the dashboard (Общие → Теги дашборда)."""
    await _require_dashboard_edit(session, dashboard_id, user)
    tag_clean = (payload.tag or "").strip().lower()
    if not tag_clean:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Tag is required"
        )
    result = await session.execute(
        select(DashboardTag).where(
            and_(
                DashboardTag.dashboard_id == dashboard_id,
                DashboardTag.tag == tag_clean,
            )
        )
    )
    if result.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Tag already exists"
        )
    dashboard_tag = DashboardTag(dashboard_id=dashboard_id, tag=tag_clean)
    session.add(dashboard_tag)
    await session.flush()
    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.tag.add",
        resource_type="dashboard_tag",
        resource_id=str(dashboard_tag.id),
        request=request,
        meta={"dashboard_id": str(dashboard_id), "tag": tag_clean},
    )
    await session.commit()
    await session.refresh(dashboard_tag)
    return dashboard_tag


@router.delete(
    "/{dashboard_id}/tags/{tag_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    response_model=None,
)
async def remove_dashboard_tag(
    dashboard_id: uuid.UUID,
    tag_id: int,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Response:
    """Remove a tag label from the dashboard (Общие → Теги дашборда)."""
    await _require_dashboard_edit(session, dashboard_id, user)
    result = await session.execute(
        select(DashboardTag).where(
            and_(
                DashboardTag.id == tag_id,
                DashboardTag.dashboard_id == dashboard_id,
            )
        )
    )
    dashboard_tag = result.scalar_one_or_none()
    if not dashboard_tag:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found"
        )
    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.tag.remove",
        resource_type="dashboard_tag",
        resource_id=str(dashboard_tag.id),
        request=request,
    )
    await session.delete(dashboard_tag)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{dashboard_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    response_model=None,
)
async def delete_dashboard(
    dashboard_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> Response:
    dashboard = await _require_dashboard_edit(session, dashboard_id, user)
    if not user.is_admin and dashboard.created_by_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the dashboard creator or admin can delete it",
        )
    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.delete",
        resource_type="dashboard",
        resource_id=str(dashboard.id),
        request=request,
    )
    await session.delete(dashboard)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{dashboard_id}/duplicate",
    response_model=DashboardRead,
    status_code=status.HTTP_201_CREATED,
)
async def duplicate_dashboard(
    dashboard_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_employee),
) -> Dashboard:
    """Создаёт полную копию дашборда (чарты, теги) с именем «Копия — {оригинал}»."""
    stmt = (
        select(Dashboard)
        .where(Dashboard.id == dashboard_id)
        .options(
            selectinload(Dashboard.dashboard_charts),
            selectinload(Dashboard.dashboard_tags),
        )
    )
    result = await session.execute(stmt)
    source = result.scalar_one_or_none()
    if source is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found"
        )

    new_dashboard = Dashboard(
        name=f"Копия — {source.name}",
        description=source.description,
        layout=source.layout or {},
        created_by_id=user.id,
    )
    session.add(new_dashboard)
    await session.flush()

    # Копируем чарты
    for dc in source.dashboard_charts:
        session.add(
            DashboardChart(
                dashboard_id=new_dashboard.id,
                chart_id=dc.chart_id,
                sort_order=dc.sort_order,
                display_name=dc.display_name,
                span=dc.span,
                instance_filters=dc.instance_filters or {},
            )
        )

    # Копируем теги
    for tag in source.dashboard_tags:
        session.add(DashboardTag(dashboard_id=new_dashboard.id, tag=tag.tag))

    # Добавляем создателя как editor
    session.add(
        DashboardAccess(
            dashboard_id=new_dashboard.id,
            user_id=user.id,
            role=AccessRole.editor,
        )
    )

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.duplicate",
        resource_type="dashboard",
        resource_id=str(new_dashboard.id),
        request=request,
        meta={"source_id": str(dashboard_id)},
    )
    await session.commit()

    stmt2 = (
        select(Dashboard)
        .where(Dashboard.id == new_dashboard.id)
        .options(
            selectinload(Dashboard.dashboard_charts).selectinload(
                DashboardChart.chart_definition
            ),
            selectinload(Dashboard.filters),
            selectinload(Dashboard.dashboard_tags),
            selectinload(Dashboard.tag_accesses),
            selectinload(Dashboard.accesses),
        )
    )
    result2 = await session.execute(stmt2)
    return result2.scalar_one()


@router.post(
    "/{dashboard_id}/charts",
    response_model=DashboardRead,
    status_code=status.HTTP_201_CREATED,
)
async def add_dashboard_chart(
    dashboard_id: uuid.UUID,
    payload: DashboardChartCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> Dashboard:
    """Add an existing chart to the dashboard."""
    await _require_dashboard_edit(session, dashboard_id, user)

    # Verify chart exists
    chart_result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == payload.chart_id)
    )
    if not chart_result.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )

    # Get max sort_order
    order_result = await session.execute(
        select(DashboardChart.sort_order)
        .where(DashboardChart.dashboard_id == dashboard_id)
        .order_by(DashboardChart.sort_order.desc())
        .limit(1)
    )
    max_order = order_result.scalar_one_or_none() or -1

    dc = DashboardChart(
        dashboard_id=dashboard_id,
        chart_id=payload.chart_id,
        sort_order=max_order + 1,
        display_name=payload.display_name,
        instance_filters=payload.instance_filters or {},
    )
    session.add(dc)
    await session.flush()

    # Update layout chart_order
    dashboard = await _get_dashboard(session, dashboard_id)
    layout = dashboard.layout or {}
    chart_order = list(layout.get("chart_order") or [])
    chart_order.append(str(dc.id))
    dashboard.layout = {**layout, "chart_order": chart_order}

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.chart.add",
        resource_type="dashboard_chart",
        resource_id=str(dc.id),
        request=request,
        meta={"dashboard_id": str(dashboard_id), "chart_id": str(payload.chart_id)},
    )
    await session.commit()
    return await _get_dashboard(session, dashboard_id)


@router.patch("/{dashboard_id}/charts/{chart_id}", response_model=DashboardRead)
async def update_dashboard_chart(
    dashboard_id: uuid.UUID,
    chart_id: uuid.UUID,
    payload: DashboardChartUpdate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> Dashboard:
    """Update chart instance on dashboard (display_name, instance_filters)."""
    await _require_dashboard_edit(session, dashboard_id, user)

    result = await session.execute(
        select(DashboardChart).where(
            and_(
                DashboardChart.id == chart_id,
                DashboardChart.dashboard_id == dashboard_id,
            )
        )
    )
    dc = result.scalar_one_or_none()
    if not dc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )

    if payload.display_name is not None:
        dc.display_name = payload.display_name
    if payload.instance_filters is not None:
        dc.instance_filters = payload.instance_filters

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.chart.update",
        resource_type="dashboard_chart",
        resource_id=str(dc.id),
        request=request,
    )
    await session.commit()
    return await _get_dashboard(session, dashboard_id)


@router.delete(
    "/{dashboard_id}/charts/{chart_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    response_model=None,
)
async def remove_dashboard_chart(
    dashboard_id: uuid.UUID,
    chart_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> Response:
    """Remove chart from dashboard (does not delete the chart definition)."""
    await _require_dashboard_edit(session, dashboard_id, user)

    result = await session.execute(
        select(DashboardChart).where(
            and_(
                DashboardChart.id == chart_id,
                DashboardChart.dashboard_id == dashboard_id,
            )
        )
    )
    dc = result.scalar_one_or_none()
    if not dc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )

    # Update layout chart_order
    dashboard = await _get_dashboard(session, dashboard_id)
    layout = dashboard.layout or {}
    chart_order = [
        x for x in (layout.get("chart_order") or []) if str(x) != str(chart_id)
    ]
    dashboard.layout = {**layout, "chart_order": chart_order}

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.chart.remove",
        resource_type="dashboard_chart",
        resource_id=str(dc.id),
        request=request,
    )
    await session.delete(dc)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{dashboard_id}/chart-preferences", response_model=list[UserChartPreferenceRead]
)
async def list_chart_preferences(
    dashboard_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
) -> list[UserChartPreference]:
    await _require_dashboard_view(session, dashboard_id, user)
    stmt = (
        select(UserChartPreference)
        .join(
            DashboardChart, DashboardChart.id == UserChartPreference.dashboard_chart_id
        )
        .where(
            DashboardChart.dashboard_id == dashboard_id,
            UserChartPreference.user_id == user.id,
        )
    )
    result = await session.execute(stmt)
    prefs = result.scalars().unique().all()
    return [
        UserChartPreferenceRead(
            chart_id=p.dashboard_chart_id,
            display_name=p.display_name,
            span=p.span,
            height=p.height,
        )
        for p in prefs
    ]


@router.patch(
    "/{dashboard_id}/charts/{chart_id}/preference",
    response_model=UserChartPreferenceRead,
)
async def update_chart_preference(
    dashboard_id: uuid.UUID,
    chart_id: uuid.UUID,
    payload: UserChartPreferenceUpdate,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(current_active_user),
) -> UserChartPreferenceRead:
    await _require_dashboard_view(session, dashboard_id, user)
    dc_result = await session.execute(
        select(DashboardChart).where(
            and_(
                DashboardChart.id == chart_id,
                DashboardChart.dashboard_id == dashboard_id,
            )
        )
    )
    dc = dc_result.scalar_one_or_none()
    if not dc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )
    pref_result = await session.execute(
        select(UserChartPreference).where(
            UserChartPreference.user_id == user.id,
            UserChartPreference.dashboard_chart_id == chart_id,
        )
    )
    pref = pref_result.scalar_one_or_none()
    if pref is None:
        pref = UserChartPreference(user_id=user.id, dashboard_chart_id=chart_id)
        session.add(pref)
        await session.flush()
    if payload.display_name is not None:
        pref.display_name = payload.display_name
    if payload.span is not None:
        if payload.span not in (1, 2, 3):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="span must be 1, 2, or 3",
            )
        pref.span = payload.span
    if payload.height is not None:
        if payload.height not in (1, 2, 3):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="height must be 1, 2, or 3",
            )
        pref.height = payload.height
    await session.commit()
    await session.refresh(pref)
    return UserChartPreferenceRead(
        chart_id=pref.dashboard_chart_id,
        display_name=pref.display_name,
        span=pref.span,
        height=pref.height,
    )


@router.get("/{dashboard_id}/charts/{chart_id}/data", response_model=DatasetData)
async def get_chart_data(
    dashboard_id: uuid.UUID,
    chart_id: uuid.UUID,
    request: Request,
    refresh: bool = False,
    max_rows: int | None = None,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> DatasetData:
    await _require_dashboard_view(session, dashboard_id, user)

    if not user.is_admin:
        direct_access = await _get_access(session, dashboard_id, user.id)
        is_editor = user.user_type == UserType.employee and (
            (direct_access and direct_access.role == AccessRole.editor)
            or await _get_tag_editor_access(session, dashboard_id, user)
        )
        if not is_editor:
            max_rows = min(max_rows, 10000) if max_rows is not None else 10000

    result = await session.execute(
        select(DashboardChart)
        .where(
            and_(
                DashboardChart.id == chart_id,
                DashboardChart.dashboard_id == dashboard_id,
            )
        )
        .options(selectinload(DashboardChart.chart_definition))
    )
    dc = result.scalar_one_or_none()
    if not dc or not dc.chart_definition:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )
    cd = dc.chart_definition
    if not cd.dataset_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Chart has no dataset"
        )

    filter_result = await session.execute(
        select(DashboardFilter).where(DashboardFilter.dashboard_id == dashboard_id)
    )
    filter_defs = [item.definition or {} for item in filter_result.scalars().all()]

    if refresh:
        await _require_dashboard_edit(session, dashboard_id, user)
        dataset_result = await session.execute(
            select(Dataset).where(Dataset.id == cd.dataset_id)
        )
        dataset = dataset_result.scalar_one_or_none()
        if not dataset:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found"
            )
        source_result = await session.execute(
            select(DataSource).where(DataSource.id == dataset.source_id)
        )
        source = source_result.scalar_one_or_none()
        if not source:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
            )

        rows, columns = await fetch_dataset_rows(source, dataset, max_rows=max_rows)
        cache_result = await session.execute(
            select(DatasetCache).where(DatasetCache.dataset_id == dataset.id)
        )
        cache = cache_result.scalar_one_or_none()
        payload = {"rows": rows, "columns": columns}
        refreshed_at = datetime.now(timezone.utc)
        expires_at = refreshed_at + timedelta(hours=24)

        if cache:
            cache.payload = payload
            cache.refreshed_at = refreshed_at
            cache.expires_at = expires_at
        else:
            cache = DatasetCache(
                dataset_id=dataset.id,
                payload=payload,
                refreshed_at=refreshed_at,
                expires_at=expires_at,
            )
            session.add(cache)

        dataset.columns = {"columns": columns}
        await log_action(
            session,
            actor_user_id=user.id,
            action="chart.refresh",
            resource_type="dashboard_chart",
            resource_id=str(dc.id),
            request=request,
            meta={"dataset_id": str(dataset.id), "row_count": len(rows)},
        )
        await session.commit()

        rows_view = apply_filter_groups(rows, filter_defs)
        rows_view = apply_filters(rows_view, dc.instance_filters or {})
        rows_view = apply_aggregation(rows_view, (cd.options or {}).get("aggregation"))
        columns_view = list(rows_view[0].keys()) if rows_view else []

        return DatasetData(
            dataset_id=dataset.id,
            rows=rows_view,
            columns=columns_view,
            refreshed_at=cache.refreshed_at,
        )

    cache_result = await session.execute(
        select(DatasetCache).where(DatasetCache.dataset_id == cd.dataset_id)
    )
    cache = cache_result.scalar_one_or_none()
    cache_valid = cache and (
        cache.expires_at is None or cache.expires_at > datetime.now(timezone.utc)
    )

    if not cache_valid:
        # Кэша нет или устарел — подгружаем данные датасета и создаём кэш, чтобы график отобразился
        dataset_result = await session.execute(
            select(Dataset).where(Dataset.id == cd.dataset_id)
        )
        dataset = dataset_result.scalar_one_or_none()
        if not dataset:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found"
            )
        source_result = await session.execute(
            select(DataSource).where(DataSource.id == dataset.source_id)
        )
        source = source_result.scalar_one_or_none()
        if not source:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
            )
        rows, columns = await fetch_dataset_rows(source, dataset, max_rows=max_rows)
        payload = {"rows": rows, "columns": columns}
        refreshed_at = datetime.now(timezone.utc)
        expires_at = refreshed_at + timedelta(hours=24)
        if cache:
            cache.payload = payload
            cache.refreshed_at = refreshed_at
            cache.expires_at = expires_at
        else:
            cache = DatasetCache(
                dataset_id=dataset.id,
                payload=payload,
                refreshed_at=refreshed_at,
                expires_at=expires_at,
            )
            session.add(cache)
        dataset.columns = {"columns": columns}
        await session.commit()
    else:
        payload = cache.payload or {}

    rows = payload.get("rows", [])
    rows = apply_filter_groups(rows, filter_defs)
    rows = apply_filters(rows, dc.instance_filters or {})
    rows = apply_aggregation(rows, (cd.options or {}).get("aggregation"))
    columns = list(rows[0].keys()) if rows else []
    return DatasetData(
        dataset_id=cd.dataset_id,
        rows=rows,
        columns=columns,
        refreshed_at=cache.refreshed_at,
    )


@router.post(
    "/{dashboard_id}/filters",
    response_model=DashboardFilterRead,
    status_code=status.HTTP_201_CREATED,
)
async def add_dashboard_filter(
    dashboard_id: uuid.UUID,
    payload: DashboardFilterCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> DashboardFilter:
    await _require_dashboard_edit(session, dashboard_id, user)

    dashboard_filter = DashboardFilter(
        dashboard_id=dashboard_id, definition=payload.definition or {}
    )
    session.add(dashboard_filter)
    await session.flush()

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.filter.create",
        resource_type="dashboard_filter",
        resource_id=str(dashboard_filter.id),
        request=request,
        meta={"dashboard_id": str(dashboard_id)},
    )
    await session.commit()
    await session.refresh(dashboard_filter)
    return dashboard_filter


@router.delete(
    "/{dashboard_id}/filters/{filter_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    response_model=None,
)
async def delete_dashboard_filter(
    dashboard_id: uuid.UUID,
    filter_id: int,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> Response:
    await _require_dashboard_edit(session, dashboard_id, user)

    result = await session.execute(
        select(DashboardFilter).where(
            and_(
                DashboardFilter.id == filter_id,
                DashboardFilter.dashboard_id == dashboard_id,
            )
        )
    )
    dashboard_filter = result.scalar_one_or_none()
    if not dashboard_filter:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Filter not found"
        )

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.filter.delete",
        resource_type="dashboard_filter",
        resource_id=str(dashboard_filter.id),
        request=request,
    )
    await session.delete(dashboard_filter)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{dashboard_id}/access", response_model=list[DashboardAccessRead])
async def list_dashboard_access(
    dashboard_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> list[DashboardAccess]:
    await _require_dashboard_edit(session, dashboard_id, user)
    result = await session.execute(
        select(DashboardAccess).where(DashboardAccess.dashboard_id == dashboard_id)
    )
    return list(result.scalars().all())


@router.post("/{dashboard_id}/access", response_model=DashboardAccessRead)
async def grant_dashboard_access(
    dashboard_id: uuid.UUID,
    payload: DashboardAccessCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DashboardAccess:
    dashboard_result = await session.execute(
        select(Dashboard.id).where(Dashboard.id == dashboard_id)
    )
    if not dashboard_result.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found"
        )
    user_result = await session.execute(select(User).where(User.id == payload.user_id))
    target_user = user_result.scalar_one_or_none()
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
    if target_user.user_type == UserType.client and payload.role != AccessRole.viewer:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Clients can only have viewer access",
        )

    result = await session.execute(
        select(DashboardAccess).where(
            and_(
                DashboardAccess.dashboard_id == dashboard_id,
                DashboardAccess.user_id == payload.user_id,
            )
        )
    )
    access = result.scalar_one_or_none()

    if access:
        access.role = payload.role
    else:
        access = DashboardAccess(
            dashboard_id=dashboard_id,
            user_id=payload.user_id,
            role=payload.role,
        )
        session.add(access)
        await session.flush()

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.access.upsert",
        resource_type="dashboard_access",
        resource_id=str(access.id),
        request=request,
        meta={"dashboard_id": str(dashboard_id), "user_id": str(payload.user_id)},
    )
    await session.commit()
    await session.refresh(access)
    return access


@router.post("/{dashboard_id}/access/by-tag", response_model=list[DashboardAccessRead])
async def grant_dashboard_access_by_tag(
    dashboard_id: uuid.UUID,
    payload: DashboardAccessByTagCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[DashboardAccess]:
    """Grant dashboard access to all users that have the given tag."""
    await _require_dashboard_edit(session, dashboard_id, user)
    tag_clean = (payload.tag or "").strip().lower()
    if not tag_clean:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Tag is required"
        )

    stmt_users = select(User).where(User.tags.contains([tag_clean]))
    result_users = await session.execute(stmt_users)
    users_with_tag = list(result_users.scalars().all())
    created: list[DashboardAccess] = []
    for target_user in users_with_tag:
        role = (
            AccessRole.viewer
            if target_user.user_type == UserType.client
            else payload.role
        )
        result = await session.execute(
            select(DashboardAccess).where(
                and_(
                    DashboardAccess.dashboard_id == dashboard_id,
                    DashboardAccess.user_id == target_user.id,
                )
            )
        )
        access = result.scalar_one_or_none()
        if access:
            access.role = role
        else:
            access = DashboardAccess(
                dashboard_id=dashboard_id,
                user_id=target_user.id,
                role=role,
            )
            session.add(access)
            await session.flush()
        created.append(access)
        await log_action(
            session,
            actor_user_id=user.id,
            action="dashboard.access.upsert",
            resource_type="dashboard_access",
            resource_id=str(access.id),
            request=request,
            meta={
                "dashboard_id": str(dashboard_id),
                "user_id": str(target_user.id),
                "by_tag": tag_clean,
            },
        )
    # Also upsert DashboardTagAccess so the tag appears in "Доступ по тэгам" UI
    tag_access_result = await session.execute(
        select(DashboardTagAccess).where(
            and_(
                DashboardTagAccess.dashboard_id == dashboard_id,
                DashboardTagAccess.tag == tag_clean,
            )
        )
    )
    tag_access = tag_access_result.scalar_one_or_none()
    if tag_access:
        tag_access.role = payload.role
    else:
        tag_access = DashboardTagAccess(
            dashboard_id=dashboard_id,
            tag=tag_clean,
            role=payload.role,
        )
        session.add(tag_access)
    await session.commit()
    for acc in created:
        await session.refresh(acc)
    return created


@router.post("/{dashboard_id}/access/bulk", response_model=list[DashboardAccessRead])
async def grant_dashboard_access_bulk(
    dashboard_id: uuid.UUID,
    payload: DashboardAccessBulkCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[DashboardAccess]:
    await _require_dashboard_edit(session, dashboard_id, user)
    created: list[DashboardAccess] = []
    for uid in payload.user_ids:
        user_result = await session.execute(select(User).where(User.id == uid))
        target_user = user_result.scalar_one_or_none()
        if not target_user:
            continue
        role = (
            AccessRole.viewer
            if target_user.user_type == UserType.client
            else payload.role
        )
        result = await session.execute(
            select(DashboardAccess).where(
                and_(
                    DashboardAccess.dashboard_id == dashboard_id,
                    DashboardAccess.user_id == uid,
                )
            )
        )
        access = result.scalar_one_or_none()
        if access:
            access.role = role
        else:
            access = DashboardAccess(
                dashboard_id=dashboard_id,
                user_id=uid,
                role=role,
            )
            session.add(access)
            await session.flush()
        created.append(access)
        await log_action(
            session,
            actor_user_id=user.id,
            action="dashboard.access.upsert",
            resource_type="dashboard_access",
            resource_id=str(access.id),
            request=request,
            meta={"dashboard_id": str(dashboard_id), "user_id": str(uid)},
        )
    await session.commit()
    for a in created:
        await session.refresh(a)
    return created


@router.delete(
    "/{dashboard_id}/access/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    response_model=None,
)
async def revoke_dashboard_access(
    dashboard_id: uuid.UUID,
    user_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Response:
    dashboard_result = await session.execute(
        select(Dashboard.id).where(Dashboard.id == dashboard_id)
    )
    if not dashboard_result.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found"
        )
    result = await session.execute(
        select(DashboardAccess).where(
            and_(
                DashboardAccess.dashboard_id == dashboard_id,
                DashboardAccess.user_id == user_id,
            )
        )
    )
    access = result.scalar_one_or_none()
    if not access:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Access not found"
        )

    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.access.delete",
        resource_type="dashboard_access",
        resource_id=str(access.id),
        request=request,
    )
    await session.delete(access)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{dashboard_id}/access/tags", response_model=list[DashboardTagAccessRead])
async def list_dashboard_tag_access(
    dashboard_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[DashboardTagAccess]:
    await _require_dashboard_edit(session, dashboard_id, user)
    result = await session.execute(
        select(DashboardTagAccess).where(
            DashboardTagAccess.dashboard_id == dashboard_id
        )
    )
    return list(result.scalars().all())


@router.post("/{dashboard_id}/access/tags", response_model=DashboardTagAccessRead)
async def grant_dashboard_tag_access(
    dashboard_id: uuid.UUID,
    payload: DashboardTagAccessCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DashboardTagAccess:
    await _require_dashboard_edit(session, dashboard_id, user)
    tag_clean = (payload.tag or "").strip().lower()
    if not tag_clean:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Tag is required"
        )
    result = await session.execute(
        select(DashboardTagAccess).where(
            and_(
                DashboardTagAccess.dashboard_id == dashboard_id,
                DashboardTagAccess.tag == tag_clean,
            )
        )
    )
    existing = result.scalar_one_or_none()
    if existing:
        existing.role = payload.role
        await session.commit()
        await session.refresh(existing)
        return existing
    access = DashboardTagAccess(
        dashboard_id=dashboard_id,
        tag=tag_clean,
        role=payload.role,
    )
    session.add(access)
    await session.flush()
    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.tag_access.upsert",
        resource_type="dashboard_tag_access",
        resource_id=str(access.id),
        request=request,
        meta={"dashboard_id": str(dashboard_id), "tag": tag_clean},
    )
    await session.commit()
    await session.refresh(access)
    return access


@router.delete(
    "/{dashboard_id}/access/tags/{tag_access_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    response_model=None,
)
async def revoke_dashboard_tag_access(
    dashboard_id: uuid.UUID,
    tag_access_id: int,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Response:
    await _require_dashboard_edit(session, dashboard_id, user)
    result = await session.execute(
        select(DashboardTagAccess).where(
            and_(
                DashboardTagAccess.id == tag_access_id,
                DashboardTagAccess.dashboard_id == dashboard_id,
            )
        )
    )
    tag_access = result.scalar_one_or_none()
    if not tag_access:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tag access not found"
        )
    tag_value = tag_access.tag
    # Remove dashboard access from all users that have this tag
    stmt_user_ids = select(User.id).where(User.tags.contains([tag_value]))
    result_user_ids = await session.execute(stmt_user_ids)
    user_ids_with_tag = [row[0] for row in result_user_ids.all()]
    if user_ids_with_tag:
        await session.execute(
            delete(DashboardAccess).where(
                and_(
                    DashboardAccess.dashboard_id == dashboard_id,
                    DashboardAccess.user_id.in_(user_ids_with_tag),
                )
            )
        )
    await log_action(
        session,
        actor_user_id=user.id,
        action="dashboard.tag_access.delete",
        resource_type="dashboard_tag_access",
        resource_id=str(tag_access.id),
        request=request,
    )
    await session.delete(tag_access)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{dashboard_id}/my-settings", response_model=UserDashboardSettingsRead)
async def get_my_dashboard_settings(
    dashboard_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> UserDashboardSettingsRead:
    """Get current user's personal settings for this dashboard."""
    await _require_dashboard_view(session, dashboard_id, user)
    result = await session.execute(
        select(UserDashboardSettings).where(
            and_(
                UserDashboardSettings.user_id == user.id,
                UserDashboardSettings.dashboard_id == dashboard_id,
            )
        )
    )
    settings = result.scalar_one_or_none()
    if not settings:
        return UserDashboardSettingsRead()
    return settings


@router.patch("/{dashboard_id}/my-settings", response_model=UserDashboardSettingsRead)
async def patch_my_dashboard_settings(
    dashboard_id: uuid.UUID,
    payload: UserDashboardSettingsUpdate,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(current_active_user),
) -> UserDashboardSettings:
    """Upsert current user's personal name/description for this dashboard."""
    await _require_dashboard_view(session, dashboard_id, user)
    result = await session.execute(
        select(UserDashboardSettings).where(
            and_(
                UserDashboardSettings.user_id == user.id,
                UserDashboardSettings.dashboard_id == dashboard_id,
            )
        )
    )
    settings = result.scalar_one_or_none()
    if not settings:
        settings = UserDashboardSettings(
            user_id=user.id,
            dashboard_id=dashboard_id,
        )
        session.add(settings)
    if payload.personal_name is not None:
        settings.personal_name = payload.personal_name or None
    if payload.personal_description is not None:
        settings.personal_description = payload.personal_description or None
    await session.commit()
    await session.refresh(settings)
    return settings
