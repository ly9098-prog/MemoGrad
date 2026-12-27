"""PostgreSQL runtime and schema probe role grants."""


def sql(value):
    return "'" + value.replace("'", "''") + "'"


def database_roles(database, app_credential, probe_credential, owner):
    statements = []
    for role, credential in (
        ("memograd_app", app_credential),
        ("memograd_probe", probe_credential),
    ):
        statements.extend(
            [
                f"SELECT format('CREATE ROLE %I', {sql(role)}) WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname={sql(role)}) \\gexec",
                f"SELECT format('ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD %L', {sql(role)}, {sql(credential)}) \\gexec",
                f"SELECT format('GRANT CONNECT ON DATABASE %I TO %I', {sql(database)}, {sql(role)}) \\gexec",
                f'GRANT USAGE ON SCHEMA public TO "{role}";',
            ]
        )
    statements.extend(
        [
            "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO memograd_app;",
            "GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO memograd_app;",
            "REVOKE INSERT, UPDATE, DELETE ON TABLE public.alembic_version FROM memograd_app;",
            "GRANT SELECT ON TABLE public.alembic_version TO memograd_probe;",
            "ALTER ROLE memograd_probe SET default_transaction_read_only = on;",
            "REVOKE CREATE ON SCHEMA public FROM PUBLIC;",
            f"SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO memograd_app', {sql(owner)}) \\gexec",
            f"SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO memograd_app', {sql(owner)}) \\gexec",
        ]
    )
    return "\n".join(statements) + "\n"
