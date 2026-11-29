"""Set and remove a user's password using existing single-use approval."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.browser_origin import enforce_trusted_browser_origin
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.core.user_web_auth import delete_user_refresh_cookie
from app.models.user import User
from app.schemas.base import BaseModel
from app.schemas.user import IdentityUnlinkRequest, PasswordChangedResponse
from app.services import identity_service, user_auth_service
from app.services import user_password_management_service as management


class PasswordSetRequest(BaseModel):
    username: str = Field(min_length=3, max_length=32)
    new_password: str = Field(min_length=12, max_length=72)
    step_up_token: str = Field(min_length=20, max_length=4096)


router = APIRouter(prefix="/auth/password")


@router.post("/set", response_model=PasswordChangedResponse)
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
        await management.set_password(db, user.id, data.username, data.new_password)
    except (ValueError, identity_service.IdentityUnavailableError) as error:
        raise HTTPException(409, str(error)) from error
    delete_user_refresh_cookie(response, request)
    return PasswordChangedResponse()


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
