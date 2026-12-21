-- 005_grant_procedure_privileges.sql
-- Purpose: enforce the CALL-only contract at the database privilege level.
--   * app_owner owns all objects (created when migrations run as app_migrator, which SET ROLEs
--     to app_owner).
--   * app_runtime can EXECUTE the procedures only: no table privileges, no DDL.
--   * PUBLIC loses EXECUTE on every procedure and the trigger function.
-- Run database/bootstrap.sql first (it creates the roles and schema grants).
BEGIN;

DO $$
DECLARE
    v_proc RECORD;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        RAISE EXCEPTION 'Role app_runtime does not exist. Run database/bootstrap.sql first.';
    END IF;

    FOR v_proc IN
        SELECT p.oid::regprocedure AS signature
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prokind = 'p'
    LOOP
        EXECUTE format('REVOKE EXECUTE ON PROCEDURE %s FROM PUBLIC', v_proc.signature);
        EXECUTE format('GRANT EXECUTE ON PROCEDURE %s TO app_runtime', v_proc.signature);
    END LOOP;
END
$$;

-- Trigger function is fired by triggers, never called by the runtime role directly.
REVOKE EXECUTE ON FUNCTION set_updated_at() FROM PUBLIC;

-- Runtime may resolve procedure names in public but has no table or schema DDL rights.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM app_runtime;
GRANT USAGE ON SCHEMA public TO app_runtime;

COMMIT;
