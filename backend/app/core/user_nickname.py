"""Shared display-name policy; nicknames are not unique login identifiers."""

import secrets


def generate_default_nickname() -> str:
    return f"用户{1000 + secrets.randbelow(9000)}"


def nickname_or_default(value: str | None) -> str:
    return (value or "").strip() or generate_default_nickname()
