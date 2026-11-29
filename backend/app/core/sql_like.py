def escape_like(value: str) -> str:
    """Escape a user value for use with an explicit backslash LIKE escape."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
