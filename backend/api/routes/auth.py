import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from fastapi.security import OAuth2PasswordRequestForm
from fastapi_users import exceptions as fastapi_users_exceptions
from fastapi_users.exceptions import UserAlreadyExists
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.backend import auth_backend, get_jwt_strategy
from backend.auth.dependencies import fastapi_users, get_user_manager
from backend.core.limiter import limiter
from backend.database import get_async_session
from backend.models.enums import UserType
from backend.models.user import User
from backend.shared.schemas.user import (
    PublicRegisterRequest,
    UserCreate,
    UserRead,
    UserUpdate,
)
from backend.services.audit import log_action
from backend.services.bitrix import (
    build_authorize_url,
    exchange_code,
    fetch_current_user,
    parse_admin_ids,
    resolve_rest_endpoint,
)

router = APIRouter()


@router.post("/jwt/login")
@limiter.limit("10/minute")
async def jwt_login(
    request: Request,
    credentials: OAuth2PasswordRequestForm = Depends(),
    user_manager=Depends(get_user_manager),
) -> dict:
    """Custom JWT login that updates last_login_at."""
    user = await user_manager.authenticate(credentials)
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="LOGIN_BAD_CREDENTIALS",
        )
    user = await user_manager.update(
        UserUpdate(last_login_at=datetime.now(timezone.utc)),
        user,
        safe=True,
        request=request,
    )
    token = await get_jwt_strategy().write_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": UserRead.model_validate(user),
    }


router.include_router(fastapi_users.get_auth_router(auth_backend), prefix="/jwt")
router.include_router(
    fastapi_users.get_users_router(UserRead, UserUpdate), prefix="/users"
)


@router.post("/register", response_model=UserRead, status_code=status.HTTP_201_CREATED)
async def register(
    payload: PublicRegisterRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user_manager=Depends(get_user_manager),
) -> UserRead:
    """Публичная регистрация. Создаёт пользователя с user_type=client без прав и привязок."""
    user_create = UserCreate(
        email=payload.email,
        password=payload.password,
        full_name=payload.full_name or None,
        user_type=UserType.client,
        is_admin=False,
    )
    try:
        user = await user_manager.create(user_create, safe=True, request=request)
    except UserAlreadyExists:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="REGISTER_USER_ALREADY_EXISTS",
        )

    await log_action(
        session,
        actor_user_id=user.id,
        action="auth.register",
        resource_type="user",
        resource_id=str(user.id),
        request=request,
    )
    await session.commit()

    return UserRead.model_validate(user)


@router.get("/bitrix/login")
async def bitrix_login(state: str | None = None) -> RedirectResponse:
    url = build_authorize_url(state=state)
    return RedirectResponse(url)


@router.post("/bitrix/callback")
@router.options("/bitrix/callback")
async def bitrix_callback_check() -> dict:
    """Для проверки приложения в Bitrix24 (кнопка «Проверить приложение»). Возвращает 200."""
    return {"status": "ok"}


@router.get("/bitrix/callback")
async def bitrix_callback(
    request: Request,
    code: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
    session: AsyncSession = Depends(get_async_session),
    user_manager=Depends(get_user_manager),
) -> dict:
    if error:
        detail = error_description or error
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)
    if not code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Missing OAuth code"
        )

    token_payload = await exchange_code(code)
    access_token = token_payload.get("access_token")
    if not access_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bitrix access token is missing",
        )

    rest_endpoint = resolve_rest_endpoint(token_payload)
    user_payload = await fetch_current_user(rest_endpoint, access_token)
    user_info = user_payload.get("result") if isinstance(user_payload, dict) else None
    if not isinstance(user_info, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unexpected Bitrix user payload",
        )

    bitrix_id = str(user_info.get("ID") or "").strip()
    email = user_info.get("EMAIL")
    if not bitrix_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Bitrix user id is missing"
        )
    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bitrix user email is missing",
        )

    name_parts = [
        user_info.get("NAME"),
        user_info.get("SECOND_NAME"),
        user_info.get("LAST_NAME"),
    ]
    full_name = " ".join([part for part in name_parts if part]) or None
    admin_ids = parse_admin_ids()

    result = await session.execute(select(User).where(User.bitrix_user_id == bitrix_id))
    user = result.scalar_one_or_none()
    created = False

    if user:
        if user.user_type == UserType.client:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Client accounts cannot use Bitrix login",
            )
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="User is inactive"
            )
        update_fields: dict = {"last_login_at": datetime.now(timezone.utc)}
        if full_name and user.full_name != full_name:
            update_fields["full_name"] = full_name
        if bitrix_id in admin_ids and not user.is_admin:
            update_fields["is_admin"] = True
        if user.user_type != UserType.employee:
            update_fields["user_type"] = UserType.employee
        user_update = UserUpdate(**update_fields)
        user = await user_manager.update(user_update, user, safe=True, request=request)
    else:
        try:
            user_by_email = await user_manager.get_by_email(email)
        except fastapi_users_exceptions.UserNotExists:
            user_by_email = None

        if user_by_email:
            if user_by_email.user_type == UserType.client:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Client accounts cannot use Bitrix login",
                )
            if not user_by_email.is_active:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN, detail="User is inactive"
                )
            if (
                user_by_email.bitrix_user_id
                and user_by_email.bitrix_user_id != bitrix_id
            ):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Email is linked to another Bitrix user",
                )
            update_fields = {
                "bitrix_user_id": bitrix_id,
                "user_type": UserType.employee,
                "last_login_at": datetime.now(timezone.utc),
            }
            if full_name:
                update_fields["full_name"] = full_name
            if bitrix_id in admin_ids and not user_by_email.is_admin:
                update_fields["is_admin"] = True
            user_update = UserUpdate(**update_fields)
            user = await user_manager.update(
                user_update, user_by_email, safe=True, request=request
            )
        else:
            created = True
            user_create = UserCreate(
                email=email,
                password=uuid.uuid4().hex,
                is_active=True,
                user_type=UserType.employee,
                bitrix_user_id=bitrix_id,
                is_admin=bitrix_id in admin_ids,
                full_name=full_name,
            )
            user = await user_manager.create(user_create, safe=True, request=request)

    action = "auth.bitrix.create" if created else "auth.bitrix.login"
    await log_action(
        session,
        actor_user_id=user.id,
        action=action,
        resource_type="user",
        resource_id=str(user.id),
        request=request,
        meta={"bitrix_id": bitrix_id},
    )
    await session.commit()

    token = await get_jwt_strategy().write_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": UserRead.model_validate(user),
    }
