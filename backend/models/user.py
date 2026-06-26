from __future__ import annotations

import uuid

from fastapi_users_db_sqlalchemy import SQLAlchemyBaseUserTableUUID
from sqlalchemy import Boolean, DateTime, Enum as SAEnum, String
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column

from backend.database import Base
from backend.models.enums import UserType


class User(SQLAlchemyBaseUserTableUUID, Base):
    __tablename__ = "users"

    user_type: Mapped[UserType] = mapped_column(
        SAEnum(UserType), default=UserType.client
    )
    bitrix_user_id: Mapped[str | None] = mapped_column(
        String(64), nullable=True, unique=True
    )
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    full_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    tags: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)
    last_login_at: Mapped[DateTime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    # Override for typed UUID PK from mixin
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
