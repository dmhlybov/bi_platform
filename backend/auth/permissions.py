from __future__ import annotations

from fastapi import Depends, HTTPException, status

from backend.auth.dependencies import current_active_user
from backend.models.enums import UserType
from backend.models.user import User


def require_admin(user: User = Depends(current_active_user)) -> User:
    if not user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required"
        )
    return user


def require_employee(user: User = Depends(current_active_user)) -> User:
    if not user.is_admin and user.user_type != UserType.employee:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Employee access required"
        )
    return user
