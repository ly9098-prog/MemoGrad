"""Preview by default. Apply only after durably backing up the affected fields.

Run from backend: python -m scripts.backfill_user_nicknames
Add --apply --backup-file /private/path/nicknames.json to write.
Use --restore-backup /private/path/nicknames.json for a guarded field rollback.
"""

import argparse
import asyncio
import json
import os
import re
from datetime import datetime
from pathlib import Path

from sqlalchemy import String, cast, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time_utils import utcnow
from app.core.user_nickname import generate_default_nickname
from app.models.user import User

_ACTIVE = (User.lifecycle_status == "active", User.deleted_at.is_(None))
_BATCH = 500


def _time(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


async def _replace_if_unchanged(
    db: AsyncSession,
    *,
    user_id: int,
    expected_nickname: str | None,
    expected_updated_at: datetime | None,
    nickname: str | None,
    updated_at: datetime | None,
) -> int:
    timestamp_matches = User.updated_at == expected_updated_at
    if (
        db.get_bind().dialect.name == "sqlite"
        and expected_updated_at is not None
        and expected_updated_at.microsecond == 0
    ):
        # SQLite CURRENT_TIMESTAMP omits .000000, whereas bound DateTime values
        # include it. Accept that exact equivalent without losing microseconds.
        timestamp_matches = or_(
            timestamp_matches,
            cast(User.updated_at, String) == expected_updated_at.isoformat(" "),
        )
    result = await db.execute(
        update(User)
        .where(
            *_ACTIVE,
            User.id == user_id,
            User.nickname == expected_nickname,
            timestamp_matches,
        )
        .values(nickname=nickname, updated_at=updated_at)
        .execution_options(synchronize_session=False)
    )
    return result.rowcount


async def _missing_ids(db: AsyncSession) -> list[int]:
    ids: list[int] = []
    after_id = 0
    while True:
        rows = (
            await db.execute(
                select(User.id, User.nickname)
                .where(*_ACTIVE, User.id > after_id)
                .order_by(User.id)
                .limit(_BATCH)
            )
        ).all()
        if not rows:
            return ids
        ids.extend(row.id for row in rows if not (row.nickname or "").strip())
        after_id = rows[-1].id


def _save_backup(path: Path, rows: list[dict]) -> None:
    # Exclusive creation prevents overwriting an earlier recovery record.
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        json.dump({"version": 1, "rows": rows}, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    directory_fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory_fd)
    finally:
        os.close(directory_fd)


async def backfill(
    db: AsyncSession, *, backup_file: Path | None = None
) -> dict[str, int]:
    async with db.begin():
        ids = await _missing_ids(db)
        if backup_file is None:
            return {"eligible": len(ids), "updated": 0}
        users: list[User] = []
        for offset in range(0, len(ids), _BATCH):
            candidates = await db.scalars(
                select(User)
                .where(*_ACTIVE, User.id.in_(ids[offset : offset + _BATCH]))
                .order_by(User.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            # A user may have set a nickname or closed their account since preview.
            users.extend(u for u in candidates if not (u.nickname or "").strip())
        written_at = utcnow()
        rows = [
            {
                "id": user.id,
                "nickname": user.nickname,
                "updated_at": user.updated_at.isoformat() if user.updated_at else None,
                "new_nickname": generate_default_nickname(),
                "written_at": written_at.isoformat(),
            }
            for user in users
        ]
        _save_backup(backup_file, rows)
        updated = 0
        for row in rows:
            updated += await _replace_if_unchanged(
                db,
                user_id=row["id"],
                expected_nickname=row["nickname"],
                expected_updated_at=_time(row["updated_at"]),
                nickname=row["new_nickname"],
                updated_at=written_at,
            )
    return {"eligible": len(ids), "updated": updated}


async def restore(db: AsyncSession, backup_file: Path) -> dict[str, int]:
    backup = json.loads(backup_file.read_text(encoding="utf-8"))
    if backup.get("version") != 1:
        raise ValueError("Unsupported nickname backup version")
    restored = 0
    async with db.begin():
        for row in backup["rows"]:
            restored += await _replace_if_unchanged(
                db,
                user_id=row["id"],
                expected_nickname=row["new_nickname"],
                expected_updated_at=datetime.fromisoformat(row["written_at"]),
                nickname=row["nickname"],
                updated_at=_time(row["updated_at"]),
            )
    return {"restored": restored, "skipped": len(backup["rows"]) - restored}


async def upgrade_generated(
    db: AsyncSession, source_backup: Path, *, backup_file: Path | None = None
) -> dict[str, int]:
    """Upgrade only unchanged defaults proven by the original backfill receipt."""
    source = json.loads(source_backup.read_text(encoding="utf-8"))
    if source.get("version") != 1:
        raise ValueError("Unsupported nickname backup version")
    rows = []
    async with db.begin():
        for old in source["rows"]:
            if (old["nickname"] or "").strip() or not re.fullmatch(
                r"用户[1-9]\d{3}", old["new_nickname"]
            ):
                continue
            user = await db.scalar(
                select(User)
                .where(*_ACTIVE, User.id == old["id"])
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if (
                user is None
                or user.nickname != old["new_nickname"]
                or (user.updated_at != _time(old["written_at"]))
            ):
                continue
            rows.append(
                {
                    "id": user.id,
                    "nickname": user.nickname,
                    "updated_at": old["written_at"],
                    "new_nickname": generate_default_nickname(),
                    "written_at": utcnow().isoformat(),
                }
            )
        if backup_file is None:
            return {"eligible": len(rows), "updated": 0}
        _save_backup(backup_file, rows)
        updated = 0
        for row in rows:
            updated += await _replace_if_unchanged(
                db,
                user_id=row["id"],
                expected_nickname=row["nickname"],
                expected_updated_at=_time(row["updated_at"]),
                nickname=row["new_nickname"],
                updated_at=_time(row["written_at"]),
            )
    return {"eligible": len(rows), "updated": updated}


async def _main(args: argparse.Namespace) -> None:
    from app.core.database import async_session, engine

    try:
        async with async_session() as db:
            if args.restore_backup:
                result = await restore(db, args.restore_backup)
            elif args.upgrade_from_backup:
                result = await upgrade_generated(
                    db,
                    args.upgrade_from_backup,
                    backup_file=args.backup_file if args.apply else None,
                )
            else:
                result = await backfill(
                    db, backup_file=args.backup_file if args.apply else None
                )
        print(json.dumps(result))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true")
    action.add_argument("--restore-backup", type=Path)
    parser.add_argument("--upgrade-from-backup", type=Path)
    parser.add_argument("--backup-file", type=Path)
    arguments = parser.parse_args()
    if arguments.apply != bool(arguments.backup_file):
        parser.error("--apply and --backup-file must be provided together")
    if arguments.restore_backup and arguments.upgrade_from_backup:
        parser.error("--restore-backup cannot be combined with --upgrade-from-backup")
    asyncio.run(_main(arguments))
