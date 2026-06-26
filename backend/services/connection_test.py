"""Test connectivity for all DataSource types without executing user queries."""

from __future__ import annotations

import os
from typing import Any

import anyio
import asyncpg
import httpx

from backend.models.data_source import DataSource
from backend.models.enums import DataSourceType
from backend.utils.crypto import decrypt_json


def _extract_secrets(source: DataSource) -> dict[str, Any]:
    if not source.secrets_encrypted:
        return {}
    return decrypt_json(source.secrets_encrypted)


async def _test_postgres(source: DataSource) -> None:
    config = source.config or {}

    secrets = _extract_secrets(source)

    conn = await asyncpg.connect(
        user=secrets.get("user"),
        password=secrets.get("password"),
        host=config.get("host"),
        port=int(config.get("port") or 5432),
        database=config.get("database"),
        timeout=10,
    )
    try:
        await conn.fetchval("SELECT 1")
    finally:
        await conn.close()


async def _test_mysql(source: DataSource) -> None:
    import asyncmy  # type: ignore[import]

    config = source.config or {}
    secrets = _extract_secrets(source)
    conn = await asyncmy.connect(
        host=config.get("host"),
        port=int(config.get("port") or 3306),
        db=config.get("database"),
        user=secrets.get("user"),
        password=secrets.get("password"),
        connect_timeout=10,
    )
    try:
        async with conn.cursor() as cur:
            await cur.execute("SELECT 1")
    finally:
        conn.close()


def _test_mssql_sync(
    host: str, port: int, database: str, user: str, password: str
) -> None:
    import pymssql  # type: ignore[import]

    conn = pymssql.connect(
        server=host,
        port=str(port),
        database=database,
        user=user,
        password=password,
        timeout=10,
        login_timeout=10,
    )
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT 1")
    finally:
        conn.close()


async def _test_mssql(source: DataSource) -> None:
    config = source.config or {}
    secrets = _extract_secrets(source)
    await anyio.to_thread.run_sync(
        _test_mssql_sync,
        config.get("host", ""),
        int(config.get("port") or 1433),
        config.get("database", ""),
        secrets.get("user", ""),
        secrets.get("password", ""),
    )


def _test_clickhouse_sync(
    host: str, port: int, database: str, user: str, password: str
) -> None:
    import clickhouse_connect  # type: ignore[import]

    client = clickhouse_connect.get_client(
        host=host,
        port=port,
        database=database or "default",
        username=user or "default",
        password=password or "",
        connect_timeout=10,
        compress=False,
    )
    try:
        client.query("SELECT 1")
    finally:
        client.close()


async def _test_clickhouse(source: DataSource) -> None:
    config = source.config or {}
    secrets = _extract_secrets(source)
    await anyio.to_thread.run_sync(
        _test_clickhouse_sync,
        config.get("host", ""),
        int(config.get("port") or 8123),
        config.get("database") or "default",
        secrets.get("user") or "default",
        secrets.get("password") or "",
    )


async def _test_api(source: DataSource) -> None:
    config = source.config or {}
    secrets = _extract_secrets(source)
    base_url = config.get("base_url", "").rstrip("/")
    if not base_url:
        raise ValueError("base_url is required")

    headers: dict[str, str] = {}
    token = secrets.get("token")
    if token:
        headers["Authorization"] = f"Bearer {token}"

    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.get(base_url, headers=headers)
        # Any HTTP response (even 4xx) means the server is reachable
        resp.raise_for_status()


async def _test_excel(source: DataSource) -> None:
    config = source.config or {}
    file_path = config.get("file_path", "")
    if not file_path:
        raise ValueError("file_path is required")
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"File not found: {file_path}")

    def _open() -> None:
        import pandas as pd  # noqa: PLC0415

        pd.read_excel(file_path, nrows=1)

    await anyio.to_thread.run_sync(_open)


async def test_connection(source: DataSource) -> dict[str, Any]:
    """Returns {"ok": True} or {"ok": False, "error": "<message>"}."""
    try:
        if source.source_type == DataSourceType.postgres:
            await _test_postgres(source)
        elif source.source_type == DataSourceType.mysql:
            await _test_mysql(source)
        elif source.source_type == DataSourceType.mssql:
            await _test_mssql(source)
        elif source.source_type == DataSourceType.clickhouse:
            await _test_clickhouse(source)
        elif source.source_type == DataSourceType.api:
            await _test_api(source)
        elif source.source_type == DataSourceType.excel:
            await _test_excel(source)
        else:
            raise ValueError(f"Unsupported source type: {source.source_type}")
        return {"ok": True}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)}
