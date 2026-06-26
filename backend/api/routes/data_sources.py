from __future__ import annotations

import uuid

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Request,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import noload, selectinload

import asyncpg

from backend.auth.permissions import require_admin
from backend.database import custom_async_session_maker, get_async_session
from backend.models.dashboard import (
    ChartDefinition,
    DashboardChart,
    UserChartPreference,
)
from backend.models.cache import DatasetCache
from backend.models.data_source import DataSource, Dataset
from backend.models.enums import DataSourceType
from backend.models.tags import Tag, data_source_tags
from backend.shared.schemas.data_source import (
    DataSourceCreate,
    DataSourceRead,
    DataSourceUpdate,
    TableInfo,
)
from backend.shared.schemas.preview import DataPreview
from backend.services.audit import log_action
from backend.services.connection_test import test_connection
from backend.services.datasets import list_excel_sheets, preview_excel_file
from backend.services.files import save_upload_file
from backend.utils.crypto import encrypt_json, decrypt_json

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


@router.post("/", response_model=DataSourceRead, status_code=status.HTTP_201_CREATED)
async def create_data_source(
    payload: DataSourceCreate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DataSource:
    secrets_encrypted = None
    if payload.secrets:
        secrets_encrypted = encrypt_json(payload.secrets)

    data_source = DataSource(
        name=payload.name,
        source_type=payload.source_type,
        config=payload.config or {},
        secrets_encrypted=secrets_encrypted,
        created_by_id=user.id,
    )
    data_source.tags = []  # initialize before add so collection is loaded after flush
    session.add(data_source)
    await session.flush()
    await _set_tags(session, data_source, payload.tag_ids)
    await log_action(
        session,
        actor_user_id=user.id,
        action="data_source.create",
        resource_type="data_source",
        resource_id=str(data_source.id),
        request=request,
    )
    await session.commit()
    result = await session.execute(
        select(DataSource).where(DataSource.id == data_source.id)
    )
    return result.scalar_one()


@router.post(
    "/excel/upload", response_model=DataSourceRead, status_code=status.HTTP_201_CREATED
)
async def upload_excel_data_source(
    request: Request,
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DataSource:
    if not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="File is required"
        )

    MAX_EXCEL_SIZE = 50 * 1024 * 1024  # 50 MB
    contents = await file.read()
    if len(contents) > MAX_EXCEL_SIZE:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Файл слишком большой: {len(contents) // (1024 * 1024)} МБ. Максимум — 50 МБ.",
        )
    await file.seek(0)

    saved_path = await save_upload_file(file)

    data_source = DataSource(
        name=name or file.filename,
        source_type=DataSourceType.excel,
        config={"file_path": str(saved_path), "original_name": file.filename},
        created_by_id=user.id,
    )
    session.add(data_source)
    await session.flush()
    await log_action(
        session,
        actor_user_id=user.id,
        action="data_source.upload_excel",
        resource_type="data_source",
        resource_id=str(data_source.id),
        request=request,
        meta={"file_name": file.filename},
    )
    await session.commit()
    result = await session.execute(
        select(DataSource).where(DataSource.id == data_source.id)
    )
    return result.scalar_one()


@router.get("/", response_model=list[DataSourceRead])
async def list_data_sources(
    tag_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[DataSource]:
    stmt = (
        select(DataSource)
        .options(selectinload(DataSource.created_by))
        .order_by(DataSource.created_at.desc())
    )
    if tag_id:
        stmt = stmt.where(
            DataSource.id.in_(
                select(data_source_tags.c.data_source_id).where(
                    data_source_tags.c.tag_id == tag_id
                )
            )
        )
    result = await session.execute(stmt)
    return list(result.scalars().all())


@router.get("/{data_source_id}", response_model=DataSourceRead)
async def get_data_source(
    data_source_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DataSource:
    result = await session.execute(
        select(DataSource)
        .options(selectinload(DataSource.created_by))
        .where(DataSource.id == data_source_id)
    )
    data_source = result.scalar_one_or_none()
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )
    return data_source


@router.post("/{data_source_id}/test")
async def test_data_source(
    data_source_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> dict:
    """Проверить подключение к источнику данных. Возвращает {ok: true} или {ok: false, error: "..."}."""
    result = await session.execute(
        select(DataSource).where(DataSource.id == data_source_id)
    )
    data_source = result.scalar_one_or_none()
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )
    return await test_connection(data_source)


@router.get("/{data_source_id}/tables", response_model=list[TableInfo])
async def list_postgres_tables(
    data_source_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[TableInfo]:
    result = await session.execute(
        select(DataSource).where(DataSource.id == data_source_id)
    )
    data_source = result.scalar_one_or_none()
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )
    if data_source.source_type != DataSourceType.postgres:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Not a Postgres data source"
        )

    config = data_source.config or {}
    secrets = (
        decrypt_json(data_source.secrets_encrypted)
        if data_source.secrets_encrypted
        else {}
    )

    host = config.get("host")
    database = config.get("database")
    port = config.get("port") or 5432
    user_name = secrets.get("user")
    password = secrets.get("password")
    missing = [
        name
        for name, value in [
            ("host", host),
            ("database", database),
            ("user", user_name),
            ("password", password),
        ]
        if not value
    ]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Postgres config missing required fields: {', '.join(missing)}",
        )

    try:
        conn = await asyncpg.connect(
            user=user_name,
            password=password,
            host=host,
            port=port,
            database=database,
        )
    except Exception as exc:  # pragma: no cover - connection errors
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to connect to Postgres: {exc}",
        ) from exc

    try:
        rows = await conn.fetch(
            """
            SELECT table_schema, table_name
            FROM information_schema.tables
            WHERE table_type = 'BASE TABLE'
              AND table_schema NOT IN ('pg_catalog', 'information_schema')
            ORDER BY table_schema, table_name
            """
        )
    finally:
        await conn.close()

    return [
        TableInfo(schema=row["table_schema"], name=row["table_name"]) for row in rows
    ]


@router.get("/{data_source_id}/excel/sheets", response_model=list[str])
async def get_excel_sheets(
    data_source_id: uuid.UUID,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[str]:
    result = await session.execute(
        select(DataSource).where(DataSource.id == data_source_id)
    )
    data_source = result.scalar_one_or_none()
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )
    if data_source.source_type != DataSourceType.excel:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Not an Excel data source"
        )

    file_path = (data_source.config or {}).get("file_path")
    if not file_path:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Excel file path missing"
        )

    return await list_excel_sheets(file_path)


@router.get("/{data_source_id}/excel/preview", response_model=DataPreview)
async def preview_excel(
    data_source_id: uuid.UUID,
    request: Request,
    sheet_name: str | None = None,
    max_rows: int = 50,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DataPreview:
    result = await session.execute(
        select(DataSource).where(DataSource.id == data_source_id)
    )
    data_source = result.scalar_one_or_none()
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )
    if data_source.source_type != DataSourceType.excel:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Not an Excel data source"
        )

    file_path = (data_source.config or {}).get("file_path")
    if not file_path:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Excel file path missing"
        )

    rows, columns = await preview_excel_file(
        file_path, sheet_name=sheet_name, max_rows=max_rows
    )

    await log_action(
        session,
        actor_user_id=user.id,
        action="data_source.excel.preview",
        resource_type="data_source",
        resource_id=str(data_source.id),
        request=request,
        meta={"row_count": len(rows), "sheet_name": sheet_name or "0"},
    )
    await session.commit()

    return DataPreview(source_id=data_source.id, rows=rows, columns=columns)


@router.patch("/{data_source_id}", response_model=DataSourceRead)
async def update_data_source(
    data_source_id: uuid.UUID,
    payload: DataSourceUpdate,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> DataSource:
    result = await session.execute(
        select(DataSource).where(DataSource.id == data_source_id)
    )
    data_source = result.scalar_one_or_none()
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )

    if payload.name is not None:
        data_source.name = payload.name
    if payload.config is not None:
        data_source.config = payload.config
    if payload.secrets is not None:
        data_source.secrets_encrypted = encrypt_json(payload.secrets)
    await _set_tags(session, data_source, payload.tag_ids)

    if payload.config is not None or payload.secrets is not None:
        dataset_ids = (
            (
                await session.execute(
                    select(Dataset.id).where(Dataset.source_id == data_source_id)
                )
            )
            .scalars()
            .all()
        )
        if dataset_ids:
            await session.execute(
                delete(DatasetCache).where(DatasetCache.dataset_id.in_(dataset_ids))
            )

    await log_action(
        session,
        actor_user_id=user.id,
        action="data_source.update",
        resource_type="data_source",
        resource_id=str(data_source.id),
        request=request,
    )
    await session.commit()
    result = await session.execute(
        select(DataSource).where(DataSource.id == data_source.id)
    )
    return result.scalar_one()


@router.delete(
    "/{data_source_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    response_model=None,
)
async def delete_data_source(
    data_source_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> Response:
    actor_user_id = user.id
    result = await session.execute(
        select(DataSource.id).where(DataSource.id == data_source_id)
    )
    row = result.one_or_none()
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Data source not found"
        )
    resource_id_str = str(row[0])

    await log_action(
        session,
        actor_user_id=actor_user_id,
        action="data_source.delete",
        resource_type="data_source",
        resource_id=resource_id_str,
        request=request,
    )
    await session.commit()

    async with custom_async_session_maker() as del_session:
        dataset_ids_subq = select(Dataset.id).where(Dataset.source_id == data_source_id)
        chart_def_ids_subq = select(ChartDefinition.id).where(
            ChartDefinition.dataset_id.in_(dataset_ids_subq)
        )
        dc_ids_subq = select(DashboardChart.id).where(
            DashboardChart.chart_id.in_(chart_def_ids_subq)
        )
        await del_session.execute(
            delete(UserChartPreference).where(
                UserChartPreference.dashboard_chart_id.in_(dc_ids_subq)
            )
        )
        await del_session.execute(
            delete(DashboardChart).where(
                DashboardChart.chart_id.in_(chart_def_ids_subq)
            )
        )
        await del_session.execute(
            delete(ChartDefinition).where(
                ChartDefinition.dataset_id.in_(dataset_ids_subq)
            )
        )
        del_result = await del_session.execute(
            select(DataSource)
            .options(noload(DataSource.created_by))
            .where(DataSource.id == data_source_id)
        )
        data_source = del_result.scalar_one_or_none()
        if data_source:
            await del_session.delete(data_source)
            await del_session.commit()

    return Response(status_code=status.HTTP_204_NO_CONTENT)
