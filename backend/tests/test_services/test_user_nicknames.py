import json
import re
import sqlite3
from datetime import datetime, timedelta

import pytest
import pytest_asyncio
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.orm_base import Base
from app.core.time_utils import utcnow
from app.core.user_nickname import nickname_or_default
from app.models.user import User
from app.services import identity_service
from scripts import backfill_user_nicknames as nickname_backfill
from scripts.backfill_user_nicknames import backfill, restore


@pytest_asyncio.fixture
async def db(tmp_path):
    import app.models  # noqa: F401

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'nicknames.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        yield session
    await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["email", "wechat", "github"])
async def test_registration_generates_a_persistent_display_name(db, provider):
    user, identity = await identity_service.authenticate_identity(
        db,
        provider=provider,
        namespace="test",
        subject="owner",
        allow_register=True,
        display_name=" \t\u3000",
    )
    assert re.fullmatch(r"用户[1-9]\d{7}", user.nickname)
    nickname = user.nickname
    again, same_identity = await identity_service.authenticate_identity(
        db,
        provider=provider,
        namespace="test",
        subject="owner",
        allow_register=False,
    )
    assert again.id == user.id and same_identity.id == identity.id
    assert again.nickname == nickname


@pytest.mark.asyncio
async def test_supplied_display_name_is_preserved_and_orm_has_a_default(db):
    user, _ = await identity_service.authenticate_identity(
        db,
        provider="github",
        namespace="test",
        subject="owner",
        allow_register=True,
        display_name=" 自选昵称 ",
    )
    assert user.nickname == "自选昵称"
    implicit = User()
    db.add(implicit)
    await db.commit()
    assert re.fullmatch(r"用户[1-9]\d{7}", implicit.nickname)
    assert nickname_or_default("  用户9527  ") == "用户9527"


async def seed_missing(db):
    users = [User(nickname="占位") for _ in range(9)]
    users[4].is_banned = True  # Still a registered account, no access is granted.
    users[5].lifecycle_status = "merged"
    users[6].lifecycle_status = "anonymized"
    users[7].deleted_at = utcnow()
    users[8].nickname = "保留昵称"
    db.add_all(users)
    await db.commit()
    # Model insertion defaults must not disguise legacy NULLs in the fixture.
    for user, value in zip(
        users[:8], [None, "", " \t\n\u3000", "\n", None, None, None, None]
    ):
        await db.execute(update(User).where(User.id == user.id).values(nickname=value))
    await db.commit()
    return [u.id for u in users]


@pytest.mark.asyncio
async def test_backfill_is_previewable_audited_scoped_and_idempotent(db, tmp_path):
    ids = await seed_missing(db)
    assert await backfill(db) == {"eligible": 5, "updated": 0}
    path = tmp_path / "backup.json"
    assert await backfill(db, backup_file=path) == {"eligible": 5, "updated": 5}
    backup = json.loads(path.read_text())
    assert [r["id"] for r in backup["rows"]] == ids[:5]
    assert path.stat().st_mode & 0o777 == 0o600
    assert await backfill(db) == {"eligible": 0, "updated": 0}
    values = dict((await db.execute(select(User.id, User.nickname))).all())
    for uid in ids[:5]:
        assert re.fullmatch(r"用户[1-9]\d{7}", values[uid])
    assert all(values[uid] is None for uid in ids[5:8])
    assert values[ids[8]] == "保留昵称"


@pytest.mark.asyncio
async def test_backfill_cannot_write_if_backup_cannot_be_created(db, tmp_path):
    await seed_missing(db)
    path = tmp_path / "existing.json"
    path.write_text("preserve me")
    with pytest.raises(FileExistsError):
        await backfill(db, backup_file=path)
    assert path.read_text() == "preserve me"
    assert await backfill(db) == {"eligible": 5, "updated": 0}


@pytest.mark.asyncio
async def test_restore_skips_later_profile_edits_even_with_same_nickname(db, tmp_path):
    ids = await seed_missing(db)
    path = tmp_path / "backup.json"
    await backfill(db, backup_file=path)
    await db.execute(
        update(User).where(User.id == ids[0]).values(nickname="用户后来修改")
    )
    await db.execute(
        update(User)
        .where(User.id == ids[1])
        .values(updated_at=utcnow() + timedelta(seconds=1))
    )
    await db.commit()
    assert await restore(db, path) == {"restored": 3, "skipped": 2}
    assert await restore(db, path) == {"restored": 0, "skipped": 5}
    assert await backfill(db) == {"eligible": 3, "updated": 0}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "field", ["nickname", "lifecycle_status", "deleted_at", "updated_at"]
)
async def test_backfill_rechecks_fields_at_write_when_row_locks_are_unsupported(
    db, tmp_path, monkeypatch, field
):
    user = User(nickname="初始值")
    db.add(user)
    await db.commit()
    await db.execute(update(User).where(User.id == user.id).values(nickname=None))
    await db.commit()
    original_save = nickname_backfill._save_backup
    new_value = {
        "nickname": "用户刚设置的昵称",
        "lifecycle_status": "merged",
        "deleted_at": utcnow().isoformat(" "),
        "updated_at": (utcnow() + timedelta(seconds=1)).isoformat(" "),
    }[field]

    def save_then_edit(path, rows):
        original_save(path, rows)
        # SQLite ignores FOR UPDATE. Reproduce a real second connection committing
        # after the locking read and before the backfill UPDATE, without timing.
        with sqlite3.connect(db.bind.url.database, timeout=1) as writer:
            value = (
                (
                    datetime.fromisoformat(rows[0]["updated_at"])
                    + timedelta(microseconds=1)
                ).isoformat(" ")
                if field == "updated_at"
                else new_value
            )
            writer.execute(
                f"UPDATE users SET {field} = ? WHERE id = ?", (value, user.id)
            )

    monkeypatch.setattr(nickname_backfill, "_save_backup", save_then_edit)
    path = tmp_path / "concurrent.json"
    assert await backfill(db, backup_file=path) == {"eligible": 1, "updated": 0}
    nickname = await db.scalar(select(User.nickname).where(User.id == user.id))
    assert nickname == (new_value if field == "nickname" else None)
    await db.rollback()
    assert await restore(db, path) == {"restored": 0, "skipped": 1}


@pytest.mark.parametrize(
    "random_value,expected", [(0, "用户10000000"), (89_999_999, "用户99999999")]
)
def test_eight_digit_nickname_range(monkeypatch, random_value, expected):
    from app.core import user_nickname

    def random(bound):
        assert bound == 90_000_000
        return random_value

    monkeypatch.setattr(user_nickname.secrets, "randbelow", random)
    assert user_nickname.generate_default_nickname() == expected


@pytest.mark.asyncio
async def test_upgrade_uses_receipt_and_preserves_later_edits_and_custom_names(
    db, tmp_path
):
    ids = await seed_missing(db)
    old_receipt = tmp_path / "old.json"
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(
            nickname_backfill, "generate_default_nickname", lambda: "用户1234"
        )
        await backfill(db, backup_file=old_receipt)
    async with db.begin():
        await db.execute(
            update(User).where(User.id == ids[0]).values(nickname="自选昵称")
        )
        await db.execute(
            update(User)
            .where(User.id == ids[1])
            .values(updated_at=utcnow() + timedelta(seconds=1))
        )
    from scripts.backfill_user_nicknames import upgrade_generated

    assert await upgrade_generated(db, old_receipt) == {"eligible": 3, "updated": 0}
    upgraded = tmp_path / "upgraded.json"
    assert await upgrade_generated(db, old_receipt, backup_file=upgraded) == {
        "eligible": 3,
        "updated": 3,
    }
    assert await upgrade_generated(db, old_receipt) == {"eligible": 0, "updated": 0}
    async with db.begin():
        values = dict((await db.execute(select(User.id, User.nickname))).all())
    assert values[ids[0]] == "自选昵称" and values[ids[1]] == "用户1234"
    assert all(re.fullmatch(r"用户[1-9]\d{7}", values[uid]) for uid in ids[2:5])
    assert values[ids[8]] == "保留昵称"
    assert await restore(db, upgraded) == {"restored": 3, "skipped": 0}
