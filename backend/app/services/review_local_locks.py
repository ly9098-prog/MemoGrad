"""In-process transaction locks for SQLite review writes.

PostgreSQL paths use advisory locks. SQLite is a single-process development
fallback, but aiosqlite can still interleave two concurrent request handlers.
Serialize review writes per user/request and user/question until the owning
session transaction ends so replays observe the committed result.
"""

from __future__ import annotations

import asyncio
import weakref

from sqlalchemy import event

_LOCKS: weakref.WeakValueDictionary[tuple, asyncio.Lock] = weakref.WeakValueDictionary()


def _lock_for(key: tuple) -> asyncio.Lock:
    lock = _LOCKS.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _LOCKS[key] = lock
    return lock


def _release_session_locks(session, transaction, *_args) -> None:
    if transaction.parent is not None:
        return
    acquired = session.info.pop("_review_local_locks", None)
    if not acquired:
        return
    for lock in acquired.values():
        if lock.locked():
            lock.release()


def _ensure_lock_listener(session) -> None:
    if session.info.get("_review_local_locks_listener"):
        return
    event.listen(session, "after_transaction_end", _release_session_locks)
    session.info["_review_local_locks_listener"] = True


async def acquire_sqlite_review_lock(db, key: tuple) -> None:
    """Hold one in-process lock until the session's top-level transaction ends."""
    session = db.sync_session
    acquired = session.info.setdefault("_review_local_locks", {})
    if key in acquired:
        return
    if not db.in_transaction():
        await db.begin()
    _ensure_lock_listener(session)
    lock = _lock_for(key)
    await lock.acquire()
    acquired[key] = lock
