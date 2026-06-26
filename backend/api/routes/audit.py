from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.permissions import require_admin
from backend.database import get_async_session
from backend.models.audit import AuditLog
from backend.shared.schemas.audit import AuditLogRead

router = APIRouter()


@router.get("/", response_model=list[AuditLogRead])
async def list_audit_logs(
    limit: int = 100,
    offset: int = 0,
    user_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_async_session),
    user=Depends(require_admin),
) -> list[AuditLog]:
    stmt = (
        select(AuditLog)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    if user_id is not None:
        stmt = stmt.where(AuditLog.actor_user_id == user_id)
    result = await session.execute(stmt)
    return list(result.scalars().all())
