"""Stable action names for ordinary-user security events."""

from enum import StrEnum


class UserSecurityAction(StrEnum):
    AUTH_FAILED = "user.auth.failed"
    AUTH_BLOCKED = "user.auth.blocked"

    SESSION_ISSUED = "user.session.issued"
    SESSION_REFRESHED = "user.session.refreshed"
    SESSION_REFRESH_FAILED = "user.session.refresh_failed"
    SESSION_LOGOUT = "user.session.logout"

    ACCOUNT_DELETION_REQUESTED = "user.account.deletion_requested"

    IDENTITY_BOUND = "user.identity.bound"
    IDENTITY_BIND_FAILED = "user.identity.bind_failed"
    IDENTITY_UNBOUND = "user.identity.unbound"
    IDENTITY_UNBIND_FAILED = "user.identity.unbind_failed"
    IDENTITY_EMAIL_CHANGED = "user.identity.email_changed"
    IDENTITY_EMAIL_CHANGE_FAILED = "user.identity.email_change_failed"
    IDENTITY_STEP_UP_FAILED = "user.identity.step_up_failed"
    IDENTITY_WECHAT_VERIFICATION_FAILED = "user.identity.wechat_verification_failed"

    SECURITY_password_CHANGED = "user.security.password_changed"
    SECURITY_password_CHANGE_FAILED = (
        "user.security.password_change_failed"
    )
    SECURITY_password_RESET = "user.security.password_reset"
    SECURITY_password_RESET_FAILED = (
        "user.security.password_reset_failed"
    )


USER_SECURITY_ACTIONS = frozenset(action.value for action in UserSecurityAction)
