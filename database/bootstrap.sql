-- bootstrap.sql
-- One-time superuser (or database-owner) setup for this database:
--   * creates the least-privilege roles used by the application and migrations
--   * gives migrations ownership of the public schema objects via SET ROLE
--   * gives the runtime role schema USAGE only (EXECUTE grants are added per procedure in
--     005_grant_procedure_privileges.sql)
--
-- Usage (as a superuser, passwords never stored in this file):
--   psql "$ADMIN_DATABASE_URL" -v migrator_pw='...' -v runtime_pw='...' -f database/bootstrap.sql
--
-- After bootstrap, run migrations as app_migrator:
--   psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/init.sql
\set ON_ERROR_STOP on

-- Roles are cluster-wide; create only when missing so the script is re-runnable.
SELECT 'CREATE ROLE app_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') \gexec

SELECT 'CREATE ROLE app_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_migrator') \gexec

SELECT 'CREATE ROLE app_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') \gexec

-- Passwords come from psql variables; re-applied on every run (idempotent).
SELECT format('ALTER ROLE app_migrator WITH LOGIN PASSWORD %L', :'migrator_pw') \gexec
SELECT format('ALTER ROLE app_runtime  WITH LOGIN PASSWORD %L', :'runtime_pw') \gexec

-- Migrations run as app_migrator and automatically SET ROLE app_owner, so every object they
-- create (tables, procedures, functions) is owned by the non-login app_owner. SECURITY DEFINER
-- procedures therefore run with app_owner's table privileges, never the runtime role's.
GRANT app_owner TO app_migrator WITH SET TRUE, INHERIT FALSE;
ALTER ROLE app_migrator SET role = app_owner;

-- Schema privileges for this database: only app_owner can create objects; PUBLIC gets nothing;
-- app_runtime can resolve (and CALL) procedures in public but cannot read or write tables.
ALTER SCHEMA public OWNER TO app_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO app_owner;
GRANT USAGE ON SCHEMA public TO app_runtime;
