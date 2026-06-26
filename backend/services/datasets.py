from __future__ import annotations

from typing import Any
import json

import asyncpg
import httpx
import pandas as pd
from fastapi import HTTPException, status
import anyio

from backend.models.data_source import DataSource, Dataset
from backend.models.enums import DataSourceType
from backend.services.templates import render_template_value
from backend.utils.crypto import decrypt_json


def _sanitize_value(v: Any) -> Any:
    if isinstance(v, float) and (v != v or v == float("inf") or v == float("-inf")):
        return None
    return v


def _sanitize_rows(rows: list[dict]) -> list[dict]:
    return [{k: _sanitize_value(v) for k, v in row.items()} for row in rows]


def _require_keys(payload: dict[str, Any], keys: list[str], label: str) -> None:
    missing = [key for key in keys if not payload.get(key)]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{label} missing required fields: {', '.join(missing)}",
        )


def _extract_secrets(source: DataSource) -> dict[str, Any]:
    if not source.secrets_encrypted:
        return {}
    return decrypt_json(source.secrets_encrypted)


def _normalize_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return json.loads(json.dumps(rows, default=str))


async def _fetch_postgres(
    source: DataSource,
    dataset: Dataset,
    *,
    max_rows: int | None = None,
    sql_override: str | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    config = source.config or {}
    secrets = _extract_secrets(source)
    _require_keys(config, ["host", "database"], "Postgres config")
    _require_keys(secrets, ["user", "password"], "Postgres secrets")

    sql = sql_override or (dataset.definition or {}).get("sql")
    if not sql:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="SQL is required"
        )

    port = config.get("port") or 5432
    conn = await asyncpg.connect(
        user=secrets["user"],
        password=secrets["password"],
        host=config["host"],
        port=port,
        database=config["database"],
    )
    try:
        await conn.execute("BEGIN READ ONLY")
        try:
            await conn.execute("SET LOCAL statement_timeout = '30000'")
            rows = await conn.fetch(sql)
        finally:
            await conn.execute("ROLLBACK")
    except asyncpg.PostgresError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Postgres query failed: {exc}",
        ) from exc
    finally:
        await conn.close()

    if max_rows:
        rows = rows[:max_rows]

    data = [dict(row) for row in rows]
    data = _normalize_rows(data)
    columns = list(rows[0].keys()) if rows else []
    return data, columns


async def _fetch_api(
    source: DataSource,
    dataset: Dataset,
    *,
    definition: dict | None = None,
    max_rows: int | None = None,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], list[str]]:
    config = source.config or {}
    secrets = _extract_secrets(source)
    _require_keys(config, ["base_url"], "API config")

    definition = definition or dataset.definition or {}
    method = str(definition.get("method", "GET")).upper()
    path = str(definition.get("path", ""))
    params = definition.get("params") or {}
    headers = {}

    for header_source in (
        config.get("headers"),
        secrets.get("headers"),
        definition.get("headers"),
    ):
        if isinstance(header_source, dict):
            headers.update(header_source)

    token = secrets.get("token")
    if token and "authorization" not in {key.lower() for key in headers.keys()}:
        headers["Authorization"] = f"Bearer {token}"

    base_url = str(config["base_url"]).rstrip("/")
    url = f"{base_url}/{path.lstrip('/')}" if path else base_url

    async with httpx.AsyncClient(timeout=30) as client:
        try:
            response = await client.request(
                method,
                url,
                params=params,
                headers=headers,
                json=definition.get("json"),
                data=definition.get("data"),
            )
            response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            detail = exc.response.text.strip() or exc.response.reason_phrase
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"API request failed: {detail}",
            ) from exc
        except httpx.RequestError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"API request error: {exc}",
            ) from exc

        try:
            payload = response.json()
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="API response is not valid JSON",
            ) from exc

    if isinstance(payload, dict):
        data = (
            payload.get("data") if isinstance(payload.get("data"), list) else [payload]
        )
    elif isinstance(payload, list):
        data = payload
    else:
        data = [payload]

    if offset:
        data = data[offset:]
    if max_rows:
        data = data[:max_rows]

    if data and not isinstance(data[0], dict):
        data = [{"value": item} for item in data]

    data = _normalize_rows(data)
    columns = list(data[0].keys()) if data else []
    return data, columns


def _read_excel(
    file_path: str,
    sheet_name: str | int | None = None,
    max_rows: int | None = None,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], list[str]]:
    # skiprows skips data rows while keeping the header (row 0)
    skip = list(range(1, offset + 1)) if offset else None
    df = pd.read_excel(
        file_path, sheet_name=sheet_name or 0, skiprows=skip, nrows=max_rows or None
    )
    df = df.where(pd.notnull(df), None)
    rows = df.to_dict(orient="records")
    columns = [str(col) for col in df.columns]
    return _normalize_rows(rows), columns


def _list_excel_sheets(file_path: str) -> list[str]:
    with pd.ExcelFile(file_path) as excel:
        return list(excel.sheet_names)


async def list_excel_sheets(file_path: str) -> list[str]:
    return await anyio.to_thread.run_sync(_list_excel_sheets, file_path)


async def preview_excel_file(
    file_path: str,
    *,
    sheet_name: str | int | None = None,
    max_rows: int | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    return await anyio.to_thread.run_sync(_read_excel, file_path, sheet_name, max_rows)


async def _fetch_excel(
    source: DataSource,
    dataset: Dataset,
    *,
    definition: dict | None = None,
    max_rows: int | None = None,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], list[str]]:
    config = source.config or {}
    _require_keys(config, ["file_path"], "Excel config")
    definition = definition or dataset.definition or {}
    sheet_name = definition.get("sheet_name")

    try:
        return await anyio.to_thread.run_sync(
            _read_excel, config["file_path"], sheet_name, max_rows, offset
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to parse Excel file: {exc}",
        ) from exc


async def _fetch_mysql(
    source: DataSource,
    dataset: Dataset,
    *,
    max_rows: int | None = None,
    sql_override: str | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    import asyncmy  # type: ignore[import]

    config = source.config or {}
    secrets = _extract_secrets(source)
    _require_keys(config, ["host", "database"], "MySQL config")
    _require_keys(secrets, ["user", "password"], "MySQL secrets")

    sql = sql_override or (dataset.definition or {}).get("sql")
    if not sql:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="SQL is required"
        )

    port = int(config.get("port") or 3306)
    try:
        conn = await asyncmy.connect(
            host=config["host"],
            port=port,
            db=config["database"],
            user=secrets["user"],
            password=secrets["password"],
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"MySQL connection failed: {exc}",
        ) from exc

    try:
        async with conn.cursor() as cursor:
            # 30-секундный таймаут на уровне сессии MySQL
            await cursor.execute("SET SESSION max_execution_time=30000")
            await cursor.execute(sql)
            rows_raw = await cursor.fetchall()
            col_names = [d[0] for d in cursor.description] if cursor.description else []
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"MySQL query failed: {exc}",
        ) from exc
    finally:
        conn.close()

    rows = [dict(zip(col_names, row)) for row in rows_raw]
    if max_rows:
        rows = rows[:max_rows]
    data = _normalize_rows(rows)
    columns = list(data[0].keys()) if data else col_names
    return data, columns


def _query_mssql(
    host: str,
    port: int,
    database: str,
    user: str,
    password: str,
    sql: str,
    max_rows: int | None,
) -> tuple[list[dict[str, Any]], list[str]]:
    import pymssql  # type: ignore[import]

    conn = pymssql.connect(
        server=host,
        port=str(port),
        database=database,
        user=user,
        password=password,
        login_timeout=10,
        timeout=30,  # 30-секундный таймаут на выполнение запроса
    )
    try:
        with conn.cursor(as_dict=True) as cursor:
            cursor.execute(sql)
            rows = cursor.fetchmany(max_rows) if max_rows else cursor.fetchall()
    finally:
        conn.close()

    data = _normalize_rows(list(rows))
    columns = list(data[0].keys()) if data else []
    return data, columns


async def _fetch_mssql(
    source: DataSource,
    dataset: Dataset,
    *,
    max_rows: int | None = None,
    sql_override: str | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    config = source.config or {}
    secrets = _extract_secrets(source)
    _require_keys(config, ["host", "database"], "MS SQL config")
    _require_keys(secrets, ["user", "password"], "MS SQL secrets")

    sql = sql_override or (dataset.definition or {}).get("sql")
    if not sql:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="SQL is required"
        )

    host = config["host"]
    port = int(config.get("port") or 1433)
    database = config["database"]
    user = secrets["user"]
    password = secrets["password"]

    try:
        return await anyio.to_thread.run_sync(
            _query_mssql, host, port, database, user, password, sql, max_rows
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"MS SQL query failed: {exc}",
        ) from exc


def _query_clickhouse(
    host: str,
    port: int,
    database: str,
    user: str,
    password: str,
    sql: str,
    max_rows: int | None,
) -> tuple[list[dict[str, Any]], list[str]]:
    import clickhouse_connect  # type: ignore[import]

    client = clickhouse_connect.get_client(
        host=host,
        port=port,
        database=database or "default",
        username=user or "default",
        password=password or "",
        compress=False,
        send_receive_timeout=30,  # 30-секундный таймаут
        connect_timeout=10,
    )
    try:
        result = client.query(sql)
        rows = list(result.named_results())
        if max_rows:
            rows = rows[:max_rows]
        columns = list(result.column_names)
    finally:
        client.close()

    data = _normalize_rows(rows)
    return data, columns


async def _fetch_clickhouse(
    source: DataSource,
    dataset: Dataset,
    *,
    max_rows: int | None = None,
    sql_override: str | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    config = source.config or {}
    secrets = _extract_secrets(source)
    _require_keys(config, ["host"], "ClickHouse config")

    sql = sql_override or (dataset.definition or {}).get("sql")
    if not sql:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="SQL is required"
        )

    host = config["host"]
    port = int(config.get("port") or 8123)
    database = config.get("database") or "default"
    user = secrets.get("user") or "default"
    password = secrets.get("password") or ""

    try:
        return await anyio.to_thread.run_sync(
            _query_clickhouse, host, port, database, user, password, sql, max_rows
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"ClickHouse query failed: {exc}",
        ) from exc


def _apply_column_types(
    data: list[dict[str, Any]], column_types: dict[str, str]
) -> list[dict[str, Any]]:
    if not column_types or not data:
        return data

    from datetime import datetime as _dt

    def _cast(value: Any, col_type: str) -> Any:
        if value is None:
            return None
        try:
            if col_type == "int":
                return int(float(str(value).replace(",", ".")))
            if col_type == "float":
                return float(str(value).replace(",", "."))
            if col_type == "str":
                return str(value)
            if col_type == "bool":
                if isinstance(value, str):
                    return value.lower() not in ("0", "false", "no", "нет", "")
                return bool(value)
            if col_type == "date":
                s = str(value)
                return (
                    _dt.fromisoformat(s.replace("Z", "+00:00")).strftime("%Y-%m-%d")
                    if "T" in s or " " in s
                    else s[:10]
                )
            if col_type == "time":
                s = str(value)
                if "T" in s or " " in s:
                    return _dt.fromisoformat(s.replace("Z", "+00:00")).strftime(
                        "%H:%M:%S"
                    )
                return s
            if col_type == "datetime":
                return str(value)
        except Exception:
            pass
        return value

    return [
        {
            k: _cast(v, column_types[k]) if k in column_types else v
            for k, v in row.items()
        }
        for row in data
    ]


async def fetch_dataset_rows(
    source: DataSource,
    dataset: Dataset,
    *,
    max_rows: int | None = None,
    sql_override: str | None = None,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], list[str]]:
    if max_rows is None and dataset.row_limit:
        max_rows = dataset.row_limit
    definition = render_template_value(dataset.definition or {})
    if source.source_type == DataSourceType.postgres:
        sql_value = sql_override or definition.get("sql")
        data, columns = await _fetch_postgres(
            source, dataset, max_rows=max_rows, sql_override=sql_value
        )
    elif source.source_type == DataSourceType.mysql:
        sql_value = sql_override or definition.get("sql")
        data, columns = await _fetch_mysql(
            source, dataset, max_rows=max_rows, sql_override=sql_value
        )
    elif source.source_type == DataSourceType.mssql:
        sql_value = sql_override or definition.get("sql")
        data, columns = await _fetch_mssql(
            source, dataset, max_rows=max_rows, sql_override=sql_value
        )
    elif source.source_type == DataSourceType.clickhouse:
        sql_value = sql_override or definition.get("sql")
        data, columns = await _fetch_clickhouse(
            source, dataset, max_rows=max_rows, sql_override=sql_value
        )
    elif source.source_type == DataSourceType.api:
        data, columns = await _fetch_api(
            source, dataset, definition=definition, max_rows=max_rows, offset=offset
        )
    elif source.source_type == DataSourceType.excel:
        data, columns = await _fetch_excel(
            source, dataset, definition=definition, max_rows=max_rows, offset=offset
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported source type"
        )

    column_types = (dataset.definition or {}).get("column_types") or {}
    if column_types:
        data = _apply_column_types(data, column_types)

    return _sanitize_rows(data), columns
