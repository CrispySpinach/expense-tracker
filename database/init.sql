-- init.sql
-- Complete initial database setup. Run against an empty database as app_migrator
-- (after database/bootstrap.sql has created the roles):
--   psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/init.sql
-- Schema definitions live in migrations/ and are included here (\ir) rather than duplicated.
-- Order: tables -> indexes -> stored procedures -> triggers -> grants -> seed.

\ir migrations/001_create_tables.sql
\ir migrations/002_create_indexes.sql
\ir migrations/003_create_stored_procedures.sql
\ir migrations/004_create_triggers.sql
\ir migrations/005_grant_procedure_privileges.sql
\ir seeds/default_categories.sql
