from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import noload, selectinload

from backend.auth.permissions import require_admin, require_employee
from backend.database import get_async_session
from backend.models.cache import DatasetCache
from backend.models.dashboard import (
    ChartDefinition,
    DashboardChart,
    UserChartPreference,
)
from backend.models.data_source import DataSource, Dataset
from backend.models.enums import DataSourceType, DatasetType
from backend.models.tags import Tag, dataset_tags
from backend.shared.schemas.dataset import (
    DatasetCreate,
    DatasetData,
    DatasetPreviewAdHocRequest,
    DatasetRead,
    DatasetRefreshRequest,
    DatasetUpdate,
)
from types import SimpleNamespace

from backend.services.audit import log_action
from backend.services.datasets import fetch_dataset_rows
from backend.services.sql import build_preview_sql, validate_select_query
from backend.services.templates import render_template_str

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


def _validate_dataset_type(
    source_type: DataSourceType, dataset_type: DatasetType
) -> None:
    valid_map = {
        DataSourceType.postgres: DatasetType.sql,
        DataSourceType.mysql: DatasetType.sql,
        DataSourceType.mssql: DatasetType.sql,
        DataSourceType.clickhouse: DatasetType.sql,
        DataSourceType.api: DatasetType.api,
        DataSourceType.excel: DatasetType.excel,
    }
    expected = valid_map.get(source_type)
    if expected and dataset_type != expected:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Dataset type must be {expected.value} for {source_type.value} sources",
        )


@router.post("/", response_model=DatasetRead, status_code=status.HTTP_201_CREATED)
async def create_dataset(
    payload: DatasetCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Dataset:
    source_result = await session.execute(
        select(DataSource).where(DataSource.id == payload.source_id)
    )
    source = source_result.scalar_one_or_none()
    if not source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )

    _validate_dataset_type(source.source_type, payload.dataset_type)

    if payload.dataset_type == DatasetType.sql:
        sql_value = (payload.definition or {}).get("sql")
        try:
            validate_select_query(sql_value or "")
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
            ) from exc

    dataset = Dataset(
        source_id=payload.source_id,
        dataset_type=payload.dataset_type,
        name=payload.name,
        definition=payload.definition or {},
        row_limit=payload.row_limit,
        updated_by_id=user.id,
    )
    dataset.tags = []  # initialize before add so collection is loaded after flush
    session.add(dataset)
    await session.flush()
    await _set_tags(session, dataset, payload.tag_ids)
    await log_action(
        session,
        actor_user_id=user.id,
        action="dataset.create",
        resource_type="dataset",
        resource_id=str(dataset.id),
        request=request,
        meta={"source_id": str(payload.source_id)},
    )
    await session.commit()
    result = await session.execute(
        select(Dataset)
        .options(selectinload(Dataset.updated_by), selectinload(Dataset.cache))
        .where(Dataset.id == dataset.id)
    )
    return result.scalar_one()


@router.get("/", response_model=list[DatasetRead])
async def list_datasets(
    source_id: uuid.UUID | None = None,
    tag_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[Dataset]:
    stmt = (
        select(Dataset)
        .options(selectinload(Dataset.updated_by), selectinload(Dataset.cache))
        .order_by(Dataset.created_at.desc())
    )
    if source_id:
        stmt = stmt.where(Dataset.source_id == source_id)
    if tag_id:
        stmt = stmt.where(
            Dataset.id.in_(
                select(dataset_tags.c.dataset_id).where(dataset_tags.c.tag_id == tag_id)
            )
        )
    result = await session.execute(stmt)
    return list(result.scalars().all())


@router.get("/{dataset_id}", response_model=DatasetRead)
async def get_dataset(
    dataset_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Dataset:
    result = await session.execute(
        select(Dataset)
        .options(selectinload(Dataset.updated_by), selectinload(Dataset.cache))
        .where(Dataset.id == dataset_id)
    )
    dataset = result.scalar_one_or_none()
    if not dataset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found"
        )
    return dataset


@router.patch("/{dataset_id}", response_model=DatasetRead)
async def update_dataset(
    dataset_id: uuid.UUID,
    payload: DatasetUpdate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Dataset:
    result = await session.execute(select(Dataset).where(Dataset.id == dataset_id))
    dataset = result.scalar_one_or_none()
    if not dataset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found"
        )

    dataset.updated_by_id = user.id
    if payload.name is not None:
        dataset.name = payload.name
    if "row_limit" in payload.model_fields_set:
        dataset.row_limit = payload.row_limit
    if payload.definition is not None:
        if dataset.dataset_type == DatasetType.sql and "sql" in payload.definition:
            try:
                validate_select_query(payload.definition.get("sql") or "")
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
                ) from exc
        dataset.definition = payload.definition
        await session.execute(
            delete(DatasetCache).where(DatasetCache.dataset_id == dataset_id)
        )
    await _set_tags(session, dataset, payload.tag_ids)

    await log_action(
        session,
        actor_user_id=user.id,
        action="dataset.update",
        resource_type="dataset",
        resource_id=str(dataset.id),
        request=request,
    )
    await session.commit()
    result = await session.execute(
        select(Dataset)
        .options(selectinload(Dataset.updated_by), selectinload(Dataset.cache))
        .where(Dataset.id == dataset.id)
    )
    return result.scalar_one()


@router.delete(
    "/{dataset_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    response_model=None,
)
async def delete_dataset(
    dataset_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Response:
    actor_user_id = user.id
    result = await session.execute(
        select(Dataset)
        .where(Dataset.id == dataset_id)
        .options(noload(Dataset.updated_by))
    )
    dataset = result.scalar_one_or_none()
    if not dataset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Dataset not found"
        )
    resource_id_str = str(dataset.id)

    await log_action(
        session,
        actor_user_id=actor_user_id,
        action="dataset.delete",
        resource_type="dataset",
        resource_id=resource_id_str,
        request=request,
    )
    chart_def_ids = select(ChartDefinition.id).where(
        ChartDefinition.dataset_id == dataset_id
    )
    dc_ids = select(DashboardChart.id).where(DashboardChart.chart_id.in_(chart_def_ids))
    await session.execute(
        delete(UserChartPreference).where(
            UserChartPreference.dashboard_chart_id.in_(dc_ids)
        )
    )
    await session.execute(
        delete(DashboardChart).where(DashboardChart.chart_id.in_(chart_def_ids))
    )
    await session.execute(
        delete(ChartDefinition).where(ChartDefinition.dataset_id == dataset_id)
    )
    await session.delete(dataset)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{dataset_id}/refresh", response_model=DatasetData)
async def refresh_dataset(
    dataset_id: uuid.UUID,
    request: Request,
    payload: DatasetRefreshRequest | None = None,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_employee),
) -> DatasetData:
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

    max_rows = payload.max_rows if payload else None
    rows, columns = await fetch_dataset_rows(source, dataset, max_rows=max_rows)

    cache_result = await session.execute(
        select(DatasetCache).where(DatasetCache.dataset_id == dataset.id)
    )
    cache = cache_result.scalar_one_or_none()
    payload_data = {"rows": rows, "columns": columns}
    refreshed_at = datetime.now(timezone.utc)
    expires_at = refreshed_at + timedelta(hours=24)

    if cache:
        cache.payload = payload_data
        cache.refreshed_at = refreshed_at
        cache.expires_at = expires_at
    else:
        cache = DatasetCache(
            dataset_id=dataset.id,
            payload=payload_data,
            refreshed_at=refreshed_at,
            expires_at=expires_at,
        )
        session.add(cache)

    dataset.columns = {"columns": columns}

    await log_action(
        session,
        actor_user_id=user.id,
        action="dataset.refresh",
        resource_type="dataset",
        resource_id=str(dataset.id),
        request=request,
        meta={"row_count": len(rows)},
    )
    await session.commit()

    return DatasetData(
        dataset_id=dataset.id,
        rows=rows,
        columns=columns,
        refreshed_at=cache.refreshed_at,
    )


@router.post("/preview-ad-hoc", response_model=DatasetData)
async def preview_dataset_ad_hoc(
    payload: DatasetPreviewAdHocRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DatasetData:
    """Превью данных без сохранения датасета (для формы «Создать датасет»)."""
    source_result = await session.execute(
        select(DataSource).where(DataSource.id == payload.source_id)
    )
    source = source_result.scalar_one_or_none()
    if not source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )

    ad_hoc = SimpleNamespace(definition=payload.definition or {})
    sql_override = None
    _sql_types = (
        DataSourceType.postgres,
        DataSourceType.mysql,
        DataSourceType.mssql,
        DataSourceType.clickhouse,
    )
    if source.source_type in _sql_types:
        sql_value = (payload.definition or {}).get("sql")
        if not sql_value:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="SQL is required"
            )
        try:
            sql_override = build_preview_sql(
                render_template_str(sql_value),
                payload.max_rows,
                payload.offset,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
            ) from exc

    rows, columns = await fetch_dataset_rows(
        source,
        ad_hoc,
        max_rows=payload.max_rows,
        sql_override=sql_override,
        offset=payload.offset,
    )

    await log_action(
        session,
        actor_user_id=user.id,
        action="dataset.preview_ad_hoc",
        resource_type="data_source",
        resource_id=str(source.id),
        request=request,
        meta={"row_count": len(rows)},
    )
    await session.commit()

    has_more = len(rows) == payload.max_rows
    return DatasetData(
        dataset_id=payload.source_id,
        rows=rows,
        columns=columns,
        refreshed_at=None,
        has_more=has_more,
    )


@router.post("/{dataset_id}/preview", response_model=DatasetData)
async def preview_dataset(
    dataset_id: uuid.UUID,
    request: Request,
    payload: DatasetRefreshRequest | None = None,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_employee),
) -> DatasetData:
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

    # Explicit payload.max_rows takes priority; fall back to dataset.row_limit; None = no limit
    max_rows = (
        payload.max_rows if payload and payload.max_rows else None
    ) or dataset.row_limit
    sql_override = None
    if dataset.dataset_type == DatasetType.sql:
        sql_value = (dataset.definition or {}).get("sql")
        if not sql_value:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="SQL is required"
            )
        try:
            if max_rows:
                sql_override = build_preview_sql(
                    render_template_str(sql_value), max_rows
                )
            else:
                sql_override = render_template_str(sql_value)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)
            ) from exc

    rows, columns = await fetch_dataset_rows(
        source,
        dataset,
        max_rows=max_rows,
        sql_override=sql_override,
    )

    # Если превью вернуло 0 строк — колонок нет; подставляем из датасета или кэша
    if (
        not columns
        and dataset.columns
        and isinstance(dataset.columns.get("columns"), list)
    ):
        columns = dataset.columns["columns"]
    if not columns:
        cache_result = await session.execute(
            select(DatasetCache).where(DatasetCache.dataset_id == dataset.id)
        )
        cache = cache_result.scalar_one_or_none()
        if cache and cache.payload and isinstance(cache.payload.get("columns"), list):
            columns = cache.payload["columns"]

    await log_action(
        session,
        actor_user_id=user.id,
        action="dataset.preview",
        resource_type="dataset",
        resource_id=str(dataset.id),
        request=request,
        meta={"row_count": len(rows)},
    )
    await session.commit()

    return DatasetData(
        dataset_id=dataset.id, rows=rows, columns=columns, refreshed_at=None
    )


@router.get("/{dataset_id}/cache", response_model=DatasetData)
async def get_dataset_cache(
    dataset_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_employee),
) -> DatasetData:
    cache_result = await session.execute(
        select(DatasetCache).where(DatasetCache.dataset_id == dataset_id)
    )
    cache = cache_result.scalar_one_or_none()
    if not cache:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Cache not found"
        )
    if cache.expires_at is not None and cache.expires_at <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Cache expired"
        )

    payload = cache.payload or {}
    return DatasetData(
        dataset_id=dataset_id,
        rows=payload.get("rows", []),
        columns=payload.get("columns", []),
        refreshed_at=cache.refreshed_at,
    )
