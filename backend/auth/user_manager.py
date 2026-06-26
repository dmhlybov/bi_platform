from __future__ import annotations

import uuid

from fastapi import Request
from fastapi_users import BaseUserManager, UUIDIDMixin

from backend.config import AUTH_SECRET
from backend.models.user import User


class UserManager(UUIDIDMixin, BaseUserManager[User, uuid.UUID]):
    reset_password_token_secret = AUTH_SECRET
    verification_token_secret = AUTH_SECRET

    async def on_after_register(
        self, user: User, request: Request | None = None
    ) -> None:
        return None
