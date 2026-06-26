from typing import Optional
from fastapi import Depends, Request

from backend.shared.schemas.user import UserContext

from backend.auth.dependencies import (
    current_active_user,
    current_active_admin,
    current_user_optional,
)
from backend.models.user import User

from backend.core.app.logging import user_email_var


def _to_ctx(u: User) -> UserContext:
    return UserContext(
        email=u.email,
        is_admin=u.is_active,
    )


async def current_active_user_ctx(
    user: User = Depends(current_active_user),
) -> UserContext:
    return _to_ctx(user)


async def current_admin_ctx(user: User = Depends(current_active_admin)) -> UserContext:
    return _to_ctx(user)


async def bind_user_context(
    request: Request, user: Optional[User] = Depends(current_user_optional)
) -> None:
    if user and getattr(user, "email", None):
        user_email_var.set(user.email)
        # Store plain strings — ORM object becomes detached after session closes
        request.state.user_email = user.email
        request.state.user_id = str(user.id)
    else:
        user_email_var.set("-")
        request.state.user_email = None
        request.state.user_id = None
