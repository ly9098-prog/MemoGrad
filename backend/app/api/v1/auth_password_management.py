"""Set and remove a user's password using existing single-use approval."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.browser_origin import enforce_trusted_browser_origin
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.core.user_password_policy import (
    MIN_USER_PASSWORD_LENGTH,
    validate_user_password_policy,
)
from app.core.user_web_auth import delete_user_refresh_cookie
from app.models.user import User
from app.schemas.base import BaseModel
from app.schemas.user import (
    IdentityUnlinkRequest,
    PasswordChangedResponse,
    PasswordSetResponse,
)
from app.services import identity_service, user_auth_service
from app.services import user_password_management_service as management


class PasswordSetRequest(BaseModel):
    username: str | None = Field(default=None, max_length=128)
    new_password: str = Field(min_length=MIN_USER_PASSWORD_LENGTH, max_length=128)
    step_up_token: str = Field(min_length=20, max_length=4096)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        validate_user_password_policy(value)
        return value


router = APIRouter(prefix="/auth/password")


@router.post("/set", response_model=PasswordSetResponse)
async def set_password(
    data: PasswordSetRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    await user_auth_service.consume_step_up_token(data.step_up_token, user.id)
    try:
        result = await management.set_password(
            db, user.id, data.username, data.new_password
        )
    except (ValueError, identity_service.IdentityUnavailableError) as error:
        raise HTTPException(409, str(error)) from error
    delete_user_refresh_cookie(response, request)
    return PasswordSetResponse(
        login_account=result.login_account,
        login_account_type=result.login_account_type,
        email_verified=result.email_verified,
    )


@router.delete("", response_model=PasswordChangedResponse)
async def delete_password(
    data: IdentityUnlinkRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_trusted_browser_origin(request, settings.USER_WEB_BASE_URL)
    await user_auth_service.consume_step_up_token(data.step_up_token, user.id)
    try:
        await management.delete_password(db, user.id)
    except identity_service.IdentityUnavailableError as error:
        raise HTTPException(409, str(error)) from error
    delete_user_refresh_cookie(response, request)
    return PasswordChangedResponse()
