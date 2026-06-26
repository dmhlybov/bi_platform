from __future__ import annotations

import uuid
from typing import AsyncGenerator

from fastapi import Depends
from fastapi_users import FastAPIUsers

from backend.auth.backend import auth_backend
from backend.auth.database import get_user_db
from backend.auth.user_manager import UserManager
from backend.models.user import User


async def get_user_manager(
    user_db=Depends(get_user_db),
) -> AsyncGenerator[UserManager, None]:
    yield UserManager(user_db)


fastapi_users = FastAPIUsers[User, uuid.UUID](get_user_manager, [auth_backend])

current_active_user = fastapi_users.current_user(active=True)
current_active_admin = fastapi_users.current_user(active=True, superuser=True)

current_user_optional = fastapi_users.current_user(optional=True)
