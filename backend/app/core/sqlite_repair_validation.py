"""Validate and retire SQLite startup-repair backups inside the repair transaction."""

from __future__ import annotations

import re

from sqlalchemy import inspect
from sqlalchemy.engine import Connection


def retire_sqlite_repair_backups(
    connection: Connection, table_names: list[str]
) -> bool:
    tables = set(inspect(connection).get_table_names())
    backups = [
        name for name in table_names if name in tables and f"{name}__old_pk" in tables
    ]
    if not backups:
        return False
    for table_name in backups:
        _validate_backup_data(connection, table_name)
        _validate_backup_constraints(connection, table_name)
        _restore_backup_indexes(connection, table_name)
    _validate_backup_references(connection, tables, backups)
    if connection.exec_driver_sql("PRAGMA foreign_key_check").fetchall():
        raise RuntimeError(
            "SQLite schema repair cannot retire backup: foreign key violations"
        )
    for table_name in backups:
        backup = f"{table_name}__old_pk"
        connection.exec_driver_sql(f'DROP TABLE "{backup}"')
    if connection.exec_driver_sql("PRAGMA integrity_check").scalars().all() != ["ok"]:
        raise RuntimeError("SQLite schema repair integrity check failed")
    if connection.exec_driver_sql("PRAGMA foreign_key_check").fetchall():
        raise RuntimeError(
            "SQLite schema repair foreign key check failed after cleanup"
        )
    return True


def _validate_backup_data(connection: Connection, table_name: str) -> None:
    backup = f"{table_name}__old_pk"
    inspector = inspect(connection)
    source_columns = [column["name"] for column in inspector.get_columns(backup)]
    target_columns = {column["name"] for column in inspector.get_columns(table_name)}
    if not source_columns or not set(source_columns) <= target_columns:
        raise RuntimeError(f"SQLite schema repair would lose backup columns: {backup}")
    columns = ", ".join(f'"{name}"' for name in source_columns)
    joins = " AND ".join(f'b."{name}" IS t."{name}"' for name in source_columns)
    missing = connection.exec_driver_sql(
        f'SELECT 1 FROM (SELECT {columns}, COUNT(*) AS n FROM "{backup}" '
        f"GROUP BY {columns}) b LEFT JOIN (SELECT {columns}, COUNT(*) AS n FROM "
        f'"{table_name}" GROUP BY {columns}) t ON {joins} '
        "WHERE t.n IS NULL OR t.n < b.n LIMIT 1"
    ).first()
    if missing is not None:
        raise RuntimeError(f"SQLite schema repair backup data differs: {backup}")


def _validate_backup_constraints(connection: Connection, table_name: str) -> None:
    backup = f"{table_name}__old_pk"
    inspector = inspect(connection)
    source_pk = tuple(inspector.get_pk_constraint(backup)["constrained_columns"] or ())
    target_pk = set(
        inspector.get_pk_constraint(table_name)["constrained_columns"] or ()
    )
    if source_pk and not set(source_pk) <= target_pk:
        raise RuntimeError(f"SQLite schema repair lost primary key: {table_name}")
    source_unique = {
        tuple(item["column_names"]) for item in inspector.get_unique_constraints(backup)
    }
    target_unique = {
        tuple(item["column_names"])
        for item in inspector.get_unique_constraints(table_name)
    }
    if not source_unique <= target_unique:
        raise RuntimeError(
            f"SQLite schema repair lost unique constraints: {table_name}"
        )
    source_checks = {
        _normalize_sql(item["sqltext"])
        for item in inspector.get_check_constraints(backup)
    }
    target_checks = {
        _normalize_sql(item["sqltext"])
        for item in inspector.get_check_constraints(table_name)
    }
    if not source_checks <= target_checks:
        raise RuntimeError(f"SQLite schema repair lost check constraints: {table_name}")
    source_fks = _foreign_key_signatures(inspector, backup)
    target_fks = _foreign_key_signatures(inspector, table_name)
    if not source_fks <= target_fks:
        raise RuntimeError(f"SQLite schema repair lost foreign keys: {table_name}")


def _foreign_key_signatures(inspector, table_name: str) -> set[tuple]:
    return {
        (
            tuple(item["constrained_columns"]),
            item["referred_table"],
            tuple(item["referred_columns"] or ()),
            item.get("options", {}).get("onupdate") or "",
            item.get("options", {}).get("ondelete") or "",
        )
        for item in inspector.get_foreign_keys(table_name)
    }


def _restore_backup_indexes(connection: Connection, table_name: str) -> None:
    backup = f"{table_name}__old_pk"
    objects = connection.exec_driver_sql(
        "SELECT name, sql FROM sqlite_master WHERE tbl_name = ? "
        "AND type IN ('index', 'trigger') AND sql IS NOT NULL ORDER BY name",
        (backup,),
    ).fetchall()
    target_objects = dict(
        connection.exec_driver_sql(
            "SELECT name, sql FROM sqlite_master WHERE tbl_name = ? "
            "AND type IN ('index', 'trigger') AND sql IS NOT NULL",
            (table_name,),
        ).fetchall()
    )
    for name, sql in objects:
        rewritten = _rewrite_identifier(str(sql), backup, table_name)
        if name in target_objects:
            if _normalize_sql(target_objects[name]) != _normalize_sql(rewritten):
                raise RuntimeError(f"SQLite schema repair object differs: {name}")
            continue
        object_type = (
            "TRIGGER"
            if str(sql).lstrip().upper().startswith("CREATE TRIGGER")
            else "INDEX"
        )
        connection.exec_driver_sql(f'DROP {object_type} "{name}"')
        connection.exec_driver_sql(rewritten)
        created_table = connection.exec_driver_sql(
            "SELECT tbl_name FROM sqlite_master WHERE type=? AND name=?",
            (object_type.lower(), name),
        ).scalar_one_or_none()
        if created_table != table_name:
            raise RuntimeError(f"SQLite schema repair could not restore object: {name}")


def _validate_backup_references(
    connection: Connection, tables: set[str], backups: list[str]
) -> None:
    backup_set = {f"{name}__old_pk" for name in backups}
    for dependent in tables:
        foreign_keys = connection.exec_driver_sql(
            f'PRAGMA foreign_key_list("{dependent}")'
        ).fetchall()
        if any(row[2] in backup_set for row in foreign_keys):
            raise RuntimeError(
                f"SQLite schema repair backup still referenced: {dependent}"
            )
    for object_type, name, table_name, sql in connection.exec_driver_sql(
        "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL"
    ).fetchall():
        if table_name in backup_set:
            continue
        if any(backup in str(sql) for backup in backup_set):
            raise RuntimeError(
                f"SQLite schema repair object references backup: {object_type} {name}"
            )


def _rewrite_identifier(sql: str, old: str, new: str) -> str:
    pattern = re.compile(rf"(?<![A-Za-z0-9_]){re.escape(old)}(?![A-Za-z0-9_])")
    return pattern.sub(new, sql)


def _normalize_sql(sql: str) -> str:
    compact = " ".join(str(sql).split()).lower()
    return compact.replace('"', "").replace("`", "").replace("[", "").replace("]", "")
