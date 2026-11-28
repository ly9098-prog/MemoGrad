"""WeChat Website Application OAuth; credentials never leave the server."""

import secrets
from typing import Any
from urllib.parse import urlencode

import httpx

from app.core.cache import CacheUnavailableError, cache
from app.core.config import settings
from app.core.wechat_redaction import install_wechat_http_redaction


class WechatOAuthError(ValueError):
    pass


def web_wechat_available() -> bool:
    return bool(
        settings.WECHAT_WEB_ENABLED
        and settings.WECHAT_WEB_APP_ID.strip()
        and settings.WECHAT_WEB_APP_SECRET.strip()
        and settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip()
        and settings.WECHAT_APP_ID.strip()
        and settings.WECHAT_APP_SECRET.strip()
        and len(settings.WECHAT_WEB_APP_ID) <= 96
        and len(settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip()) <= 96
        and settings.WECHAT_WEB_APP_ID != settings.WECHAT_APP_ID
        and settings.WECHAT_WEB_CALLBACK_URL
        == f"{settings.USER_WEB_BASE_URL.rstrip('/')}/api/v1/auth/wechat/callback"
        and 60 <= settings.WECHAT_WEB_STATE_TTL_SEC <= 600
    )


async def start_wechat_oauth(context: dict[str, Any]) -> tuple[str, str]:
    if not web_wechat_available():
        raise WechatOAuthError("微信网页登录暂未开放，请使用其他登录方式")
    state = secrets.token_hex(16)
    context = {
        **context,
        "app_id": settings.WECHAT_WEB_APP_ID,
        "union_namespace": settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip(),
    }
    try:
        await cache.set_strict(
            f"auth:wechat:state:{state}", context, ttl=settings.WECHAT_WEB_STATE_TTL_SEC
        )
    except CacheUnavailableError as exc:
        raise WechatOAuthError("微信授权服务暂时不可用") from exc
    # WeChat Website OAuth documents authorization_code + state, not PKCE.
    query = urlencode(
        {
            "appid": settings.WECHAT_WEB_APP_ID,
            "redirect_uri": settings.WECHAT_WEB_CALLBACK_URL,
            "response_type": "code",
            "scope": "snsapi_login",
            "state": state,
        }
    )
    return (
        f"https://open.weixin.qq.com/connect/qrconnect?{query}#wechat_redirect",
        state,
    )


async def consume_wechat_state(state: str) -> dict[str, Any]:
    if not web_wechat_available():
        raise WechatOAuthError("微信网页登录暂未开放")
    try:
        context = await cache.get_strict(f"auth:wechat:state:{state}")
        if not isinstance(context, dict):
            raise WechatOAuthError("微信授权状态已失效")
        if await cache.delete_strict(f"auth:wechat:state:{state}") != 1:
            raise WechatOAuthError("微信授权状态已失效")
    except CacheUnavailableError as exc:
        raise WechatOAuthError("微信授权服务暂时不可用") from exc
    if (
        context.get("app_id") != settings.WECHAT_WEB_APP_ID
        or context.get("union_namespace")
        != settings.WECHAT_OPEN_PLATFORM_NAMESPACE.strip()
    ):
        raise WechatOAuthError("微信授权配置已变化，请重试")
    return context


async def exchange_wechat_code(code: str) -> dict[str, str]:
    install_wechat_http_redaction()
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            response = await client.get(
                "https://api.weixin.qq.com/sns/oauth2/access_token",
                params={
                    "appid": settings.WECHAT_WEB_APP_ID,
                    "secret": settings.WECHAT_WEB_APP_SECRET,
                    "code": code,
                    "grant_type": "authorization_code",
                },
            )
            response.raise_for_status()
            data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise WechatOAuthError("微信授权服务暂时不可用") from exc
    if not isinstance(data, dict) or data.get("errcode"):
        raise WechatOAuthError("微信授权失败")
    if any(
        not isinstance(data.get(key), str)
        or not data[key].strip()
        or len(data[key]) > 256
        for key in ("openid", "unionid")
    ):
        raise WechatOAuthError("微信跨端身份信息不完整，请检查开放平台应用关联")
    return {"openid": data["openid"], "unionid": data["unionid"]}
