"""Standalone charts API (admin only)."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.permissions import require_admin
from backend.database import get_async_session
from backend.models.cache import DatasetCache
from backend.models.dashboard import ChartDefinition
from backend.models.data_source import DataSource, Dataset
from backend.models.tags import Tag, chart_definition_tags
from backend.models.user import User
from backend.services.audit import log_action
from backend.services.datasets import fetch_dataset_rows
from backend.services.transforms import apply_aggregation
from backend.shared.schemas.chart import (
    ChartCreate,
    ChartPreviewAdHoc,
    ChartRead,
    ChartUpdate,
)
from backend.shared.schemas.dataset import DatasetData

router = APIRouter()


async def _set_tags(
    session: AsyncSession, obj, tag_ids: list[uuid.UUID] | None
) -> None:
    if tag_ids is None:
        return
    if not tag_ids:
        obj.tags = []
        return
    result = await session.execute(select(Tag).where(Tag.id.in_(tag_ids)))
    obj.tags = list(result.scalars().all())


@router.get("/", response_model=list[ChartRead])
async def list_charts(
    tag_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> list[ChartDefinition]:
    stmt = select(ChartDefinition).order_by(ChartDefinition.created_at.desc())
    if tag_id:
        stmt = stmt.where(
            ChartDefinition.id.in_(
                select(chart_definition_tags.c.chart_definition_id).where(
                    chart_definition_tags.c.tag_id == tag_id
                )
            )
        )
    result = await session.execute(stmt)
    return list(result.scalars().all())


@router.post("/", response_model=ChartRead, status_code=status.HTTP_201_CREATED)
async def create_chart(
    payload: ChartCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> ChartDefinition:
    chart = ChartDefinition(
        dataset_id=payload.dataset_id,
        name=payload.name,
        chart_type=payload.chart_type,
        mapping=payload.mapping or {},
        options=payload.options or {},
        config=payload.config or {},
    )
    chart.tags = []  # initialize before add so collection is loaded after flush
    session.add(chart)
    await session.flush()
    await _set_tags(session, chart, payload.tag_ids)

    await log_action(
        session,
        actor_user_id=user.id,
        action="chart.create",
        resource_type="chart",
        resource_id=str(chart.id),
        request=request,
    )
    await session.commit()
    result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == chart.id)
    )
    return result.scalar_one()


@router.get("/{chart_id}", response_model=ChartRead)
async def get_chart(
    chart_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> ChartDefinition:
    result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == chart_id)
    )
    chart = result.scalar_one_or_none()
    if not chart:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )
    return chart


@router.patch("/{chart_id}", response_model=ChartRead)
async def update_chart(
    chart_id: uuid.UUID,
    payload: ChartUpdate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> ChartDefinition:
    result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == chart_id)
    )
    chart = result.scalar_one_or_none()
    if not chart:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )

    if payload.name is not None:
        chart.name = payload.name
    if payload.chart_type is not None:
        chart.chart_type = payload.chart_type
    if payload.dataset_id is not None:
        chart.dataset_id = payload.dataset_id
    if payload.mapping is not None:
        chart.mapping = payload.mapping
    if payload.options is not None:
        chart.options = payload.options
    if payload.config is not None:
        chart.config = payload.config
    await _set_tags(session, chart, payload.tag_ids)

    await log_action(
        session,
        actor_user_id=user.id,
        action="chart.update",
        resource_type="chart",
        resource_id=str(chart.id),
        request=request,
    )
    await session.commit()
    result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == chart.id)
    )
    return result.scalar_one()


@router.delete(
    "/{chart_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def delete_chart(
    chart_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> Response:
    result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == chart_id)
    )
    chart = result.scalar_one_or_none()
    if not chart:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )

    await log_action(
        session,
        actor_user_id=user.id,
        action="chart.delete",
        resource_type="chart",
        resource_id=str(chart.id),
        request=request,
    )
    await session.delete(chart)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{chart_id}/duplicate",
    response_model=ChartRead,
    status_code=status.HTTP_201_CREATED,
)
async def duplicate_chart(
    chart_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> ChartDefinition:
    result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == chart_id)
    )
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )

    copy = ChartDefinition(
        dataset_id=source.dataset_id,
        name=f"Копия — {source.name}",
        chart_type=source.chart_type,
        mapping=dict(source.mapping or {}),
        options=dict(source.options or {}),
        config=dict(source.config or {}),
    )
    session.add(copy)
    await session.flush()
    await log_action(
        session,
        actor_user_id=user.id,
        action="chart.duplicate",
        resource_type="chart",
        resource_id=str(copy.id),
        request=request,
        meta={"source_id": str(source.id)},
    )
    await session.commit()
    result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == copy.id)
    )
    return result.scalar_one()


@router.post("/preview-ad-hoc", response_model=DatasetData)
async def preview_chart_ad_hoc(
    payload: ChartPreviewAdHoc,
    max_rows: int | None = None,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> DatasetData:
    """Preview chart data without saving (for live preview in create/edit form)."""
    dataset_id = payload.dataset_id
    dataset_result = await session.execute(
        select(Dataset).where(Dataset.id == dataset_id)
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

    cache_result = await session.execute(
        select(DatasetCache).where(DatasetCache.dataset_id == dataset_id)
    )
    cache = cache_result.scalar_one_or_none()

    cache_valid = (
        cache
        and cache.payload
        and (cache.expires_at is None or cache.expires_at > datetime.now(timezone.utc))
    )
    if cache_valid:
        rows = list(cache.payload.get("rows", []))
    else:
        rows, columns = await fetch_dataset_rows(source, dataset, max_rows=max_rows)
        payload_dict = {"rows": rows, "columns": columns}
        refreshed_at = datetime.now(timezone.utc)
        expires_at = refreshed_at + timedelta(hours=24)
        if cache:
            cache.payload = payload_dict
            cache.refreshed_at = refreshed_at
            cache.expires_at = expires_at
        else:
            cache = DatasetCache(
                dataset_id=dataset.id,
                payload=payload_dict,
                refreshed_at=refreshed_at,
                expires_at=expires_at,
            )
            session.add(cache)
        dataset.columns = {"columns": columns}
        await session.commit()

    rows = apply_aggregation(rows, (payload.options or {}).get("aggregation"))
    columns = list(rows[0].keys()) if rows else []
    return DatasetData(
        dataset_id=dataset_id,
        rows=rows,
        columns=columns,
        refreshed_at=cache.refreshed_at if cache else datetime.now(timezone.utc),  # type: ignore[arg-type]
    )


@router.get("/{chart_id}/preview", response_model=DatasetData)
async def get_chart_preview(
    chart_id: uuid.UUID,
    max_rows: int | None = None,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(require_admin),
) -> DatasetData:
    """Preview chart data (for Charts page)."""
    result = await session.execute(
        select(ChartDefinition).where(ChartDefinition.id == chart_id)
    )
    chart = result.scalar_one_or_none()
    if not chart:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Chart not found"
        )
    if not chart.dataset_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Chart has no dataset"
        )

    cache_result = await session.execute(
        select(DatasetCache).where(DatasetCache.dataset_id == chart.dataset_id)
    )
    cache = cache_result.scalar_one_or_none()

    cache_valid = cache and (
        cache.expires_at is None or cache.expires_at > datetime.now(timezone.utc)
    )
    if not cache_valid:
        dataset_result = await session.execute(
            select(Dataset).where(Dataset.id == chart.dataset_id)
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
    rows = apply_aggregation(rows, (chart.options or {}).get("aggregation"))
    columns = list(rows[0].keys()) if rows else []
    return DatasetData(
        dataset_id=chart.dataset_id,
        rows=rows,
        columns=columns,
        refreshed_at=cache.refreshed_at,  # type: ignore[arg-type]
    )
