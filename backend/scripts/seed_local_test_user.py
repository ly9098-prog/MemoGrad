"""Create the local-only learner test account (user / user).

Local development only. The registration flow enforces a password policy
(>= 12 chars, upper + lower + digit), so this script writes the credential
directly and therefore refuses to run unless:

  * APP_ENV is ``development``, and
  * DATABASE_URL points at SQLite (the local dev database).

It never touches production and must not be run against a shared database.

Usage (from backend/):

    python scripts/seed_local_test_user.py
    python scripts/seed_local_test_user.py --reset-password  # rewrite the hash

Idempotent: reruns verify the stored credential and authenticate through the
same service used by ``POST /api/v1/auth/password/login``.
"""

import argparse
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import select

from app.core.config import settings
from app.core.database import async_session, init_db
from app.core.time_utils import utcnow
from app.models.user import User
from app.models.user_auth import UserAuthIdentity
from app.models.user_password import UserPasswordCredential
from app.services import user_password_service

TEST_USERNAME = "user"
TEST_PASSWORD = "user"
TEST_NICKNAME = "本地测试用户"
PROVIDER = "password"
NAMESPACE = "user"


def _assert_local_only() -> None:
    if settings.APP_ENV != "development":
        raise SystemExit(
            f"拒绝执行：APP_ENV={settings.APP_ENV!r}，本脚本只允许本地开发环境。"
        )
    if "sqlite" not in settings.DATABASE_URL:
        raise SystemExit(
            "拒绝执行：DATABASE_URL 不是本地 SQLite，本脚本只允许本地开发库。"
        )


async def _main(reset_password: bool) -> int:
    _assert_local_only()
    await init_db()

    async with async_session() as db:
        identity = await db.scalar(
            select(UserAuthIdentity).where(
                UserAuthIdentity.provider == PROVIDER,
                UserAuthIdentity.namespace == NAMESPACE,
                UserAuthIdentity.subject == TEST_USERNAME,
            )
        )
        created = False

        if identity is None:
            user = User(
                nickname=TEST_NICKNAME,
                lifecycle_status="active",
                registration_source="web",
            )
            db.add(user)
            await db.flush()
            identity = UserAuthIdentity(
                user_id=user.id,
                provider=PROVIDER,
                namespace=NAMESPACE,
                subject=TEST_USERNAME,
                verified_at=utcnow(),
                last_authenticated_at=utcnow(),
            )
            db.add(identity)
            await db.flush()
            db.add(
                UserPasswordCredential(
                    identity_id=identity.id,
                    password_hash=user_password_service.password_context.hash(
                        TEST_PASSWORD
                    ),
                    password_changed_at=utcnow(),
                )
            )
            await db.commit()
            created = True
        else:
            credential = await db.scalar(
                select(UserPasswordCredential).where(
                    UserPasswordCredential.identity_id == identity.id
                )
            )
            if credential is None:
                db.add(
                    UserPasswordCredential(
                        identity_id=identity.id,
                        password_hash=user_password_service.password_context.hash(
                            TEST_PASSWORD
                        ),
                        password_changed_at=utcnow(),
                    )
                )
                await db.commit()
                created = True
            elif not user_password_service.verify_user_password(
                TEST_PASSWORD, credential.password_hash
            ):
                if not reset_password:
                    raise SystemExit(
                        "账号已存在但密码不是测试密码；如需重置，请加 --reset-password"
                    )
                credential.password_hash = user_password_service.password_context.hash(
                    TEST_PASSWORD
                )
                credential.password_changed_at = utcnow()
                await db.commit()

        user = await user_password_service.authenticate_password_account(
            db,
            account=TEST_USERNAME,
            password=TEST_PASSWORD,
        )
        print(
            f"ok: user_id={user.id} account={TEST_USERNAME} "
            f"password={TEST_PASSWORD} ({'created' if created else 'existing'})"
        )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Seed the local-only learner test account (user / user)."
    )
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="rewrite the credential hash if the account already exists",
    )
    args = parser.parse_args()
    return asyncio.run(_main(reset_password=args.reset_password))


if __name__ == "__main__":
    raise SystemExit(main())
