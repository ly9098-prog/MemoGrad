"""Preview by default. Apply only after durably backing up the affected fields.

Run from backend: python -m scripts.backfill_user_nicknames
Add --apply --backup-file /private/path/nicknames.json to write.
Use --restore-backup /private/path/nicknames.json for a guarded field rollback.
"""

import argparse
import asyncio
import json
import os
from datetime import datetime
from pathlib import Path

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time_utils import utcnow
from app.core.user_nickname import generate_default_nickname
from app.models.user import User

_ACTIVE = (User.lifecycle_status == "active", User.deleted_at.is_(None))
_BATCH = 500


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
        for user, row in zip(users, rows, strict=True):
            user.nickname = row["new_nickname"]
            user.updated_at = written_at
    return {"eligible": len(ids), "updated": len(rows)}


async def restore(db: AsyncSession, backup_file: Path) -> dict[str, int]:
    backup = json.loads(backup_file.read_text(encoding="utf-8"))
    if backup.get("version") != 1:
        raise ValueError("Unsupported nickname backup version")
    restored = 0
    async with db.begin():
        for row in backup["rows"]:
            result = await db.execute(
                update(User)
                .where(
                    *_ACTIVE,
                    User.id == row["id"],
                    User.nickname == row["new_nickname"],
                    User.updated_at == datetime.fromisoformat(row["written_at"]),
                )
                .values(
                    nickname=row["nickname"],
                    updated_at=(
                        datetime.fromisoformat(row["updated_at"])
                        if row["updated_at"]
                        else None
                    ),
                )
            )
            restored += result.rowcount
    return {"restored": restored, "skipped": len(backup["rows"]) - restored}


async def _main(args: argparse.Namespace) -> None:
    from app.core.database import async_session, engine

    try:
        async with async_session() as db:
            result = (
                await restore(db, args.restore_backup)
                if args.restore_backup
                else await backfill(
                    db, backup_file=args.backup_file if args.apply else None
                )
            )
        print(json.dumps(result))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true")
    action.add_argument("--restore-backup", type=Path)
    parser.add_argument("--backup-file", type=Path)
    arguments = parser.parse_args()
    if arguments.apply != bool(arguments.backup_file):
        parser.error("--apply and --backup-file must be provided together")
    asyncio.run(_main(arguments))
