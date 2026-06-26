import uuid
from datetime import datetime

from fastapi_users import schemas
from pydantic import EmailStr, BaseModel, field_validator

from backend.models.enums import UserType


class UserContext(BaseModel):
    email: EmailStr | None = None
    is_admin: bool


class UserRead(schemas.BaseUser[uuid.UUID]):
    user_type: UserType
    bitrix_user_id: str | None = None
    is_admin: bool = False
    full_name: str | None = None
    tags: list[str] = []


class UserCreate(schemas.BaseUserCreate):
    user_type: UserType = UserType.client
    bitrix_user_id: str | None = None
    is_admin: bool = False
    full_name: str | None = None
    tags: list[str] = []


class PublicRegisterRequest(BaseModel):
    email: EmailStr
    password: str
    full_name: str | None = None

    @field_validator("password")
    @classmethod
    def password_min_length(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters")
        return v


class UserUpdate(schemas.BaseUserUpdate):
    user_type: UserType | None = None
    bitrix_user_id: str | None = None
    is_admin: bool | None = None
    full_name: str | None = None
    tags: list[str] | None = None
    last_login_at: datetime | None = None
