from typing import Any
import uuid

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from backend.models.audit import AuditLog


def _get_client_ip(request: Request | None) -> str | None:
    if request is None or request.client is None:
        return None
    return request.client.host


def _get_user_agent(request: Request | None) -> str | None:
    if request is None:
        return None
    return request.headers.get("user-agent")


async def log_action(
    session: AsyncSession,
    *,
    actor_user_id: uuid.UUID | None,
    action: str,
    resource_type: str | None = None,
    resource_id: str | None = None,
    request: Request | None = None,
    meta: dict[str, Any] | None = None,
) -> AuditLog:
    entry = AuditLog(
        actor_user_id=actor_user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        meta=meta or {},
        ip_address=_get_client_ip(request),
        user_agent=_get_user_agent(request),
    )
    session.add(entry)
    return entry
