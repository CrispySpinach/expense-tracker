-- 003_create_stored_procedures.sql
-- Purpose: every database operation the backend performs. The API calls these exclusively via
-- `CALL sp_*(...)`; no direct table SQL exists in TypeScript.
-- Conventions:
--   * Last parameter is always `INOUT p_result jsonb` carrying {"success": true, "data": ...}
--     (lists add "pagination"). Callers bind it with a literal NULL.
--   * Errors use custom SQLSTATEs mapped in src/middlewares/error.middleware.ts:
--       TX001 email already registered (409)
--       TX002 invalid credentials (401)
--       TX003 resource not found (404)
--       TX004 validation failed (400)
--       TX005 conflict (409)
--     DETAIL is a JSON object {"field": ..., "message": ...}.
--   * Business validation is explicit procedural logic; triggers are not used for validation.
--   * All reads exclude soft-deleted rows and select explicit columns only.
BEGIN;

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------

DROP PROCEDURE IF EXISTS sp_create_user(VARCHAR, VARCHAR, TEXT, jsonb);
CREATE PROCEDURE sp_create_user(
    p_name          VARCHAR(100),
    p_email         VARCHAR(255),
    p_password_hash TEXT,
    INOUT p_result  jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_email VARCHAR(255);
    v_id    UUID;
    v_now   TIMESTAMPTZ := NOW();
BEGIN
    IF p_name IS NULL OR length(btrim(p_name)) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'name', 'message', 'Name is required')::text;
    END IF;
    IF p_email IS NULL OR length(btrim(p_email)) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'email', 'message', 'Email is required')::text;
    END IF;
    IF p_password_hash IS NULL OR length(p_password_hash) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'password', 'message', 'Password hash is required')::text;
    END IF;

    v_email := lower(btrim(p_email));

    IF EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = v_email) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX001', MESSAGE = 'EMAIL_ALREADY_REGISTERED',
            DETAIL = jsonb_build_object('field', 'email', 'message', 'Email is already registered')::text;
    END IF;

    BEGIN
        INSERT INTO users (name, email, password_hash, created_at, updated_at)
        VALUES (btrim(p_name), v_email, p_password_hash, v_now, v_now)
        RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
        -- Covers a concurrent registration with the same email.
        RAISE EXCEPTION USING ERRCODE = 'TX001', MESSAGE = 'EMAIL_ALREADY_REGISTERED',
            DETAIL = jsonb_build_object('field', 'email', 'message', 'Email is already registered')::text;
    END;

    -- Default categories for the new user, in the same statement/transaction as the user insert.
    INSERT INTO categories (user_id, name, type, created_at)
    SELECT v_id, dc.name, dc.type, v_now
    FROM default_categories dc;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_id,
            'name', btrim(p_name),
            'email', v_email,
            'createdAt', v_now,
            'updatedAt', v_now
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_login_user(VARCHAR, jsonb);
CREATE PROCEDURE sp_login_user(
    p_email        VARCHAR(255),
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_email VARCHAR(255);
    v_user  RECORD;
BEGIN
    IF p_email IS NULL OR length(btrim(p_email)) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'email', 'message', 'Email is required')::text;
    END IF;

    v_email := lower(btrim(p_email));

    SELECT u.id, u.name, u.email, u.password_hash, u.created_at, u.updated_at
    INTO v_user
    FROM users u
    WHERE lower(u.email) = v_email;

    IF NOT FOUND THEN
        -- Same error as a wrong password so unknown emails cannot be enumerated.
        RAISE EXCEPTION USING ERRCODE = 'TX002', MESSAGE = 'INVALID_CREDENTIALS',
            DETAIL = jsonb_build_object('field', 'credentials', 'message', 'Invalid email or password')::text;
    END IF;

    -- passwordHash is returned only here, for bcrypt verification in the service. It is never
    -- included in any API response.
    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_user.id,
            'name', v_user.name,
            'email', v_user.email,
            'passwordHash', v_user.password_hash,
            'createdAt', v_user.created_at,
            'updatedAt', v_user.updated_at
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_get_user_by_id(UUID, jsonb);
CREATE PROCEDURE sp_get_user_by_id(
    p_user_id      UUID,
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_user RECORD;
BEGIN
    SELECT u.id, u.name, u.email, u.created_at, u.updated_at
    INTO v_user
    FROM users u
    WHERE u.id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'USER_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'userId', 'message', 'User not found')::text;
    END IF;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_user.id,
            'name', v_user.name,
            'email', v_user.email,
            'createdAt', v_user.created_at,
            'updatedAt', v_user.updated_at
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_update_user(UUID, VARCHAR, VARCHAR, jsonb);
CREATE PROCEDURE sp_update_user(
    p_user_id      UUID,
    p_name         VARCHAR(100),
    p_email        VARCHAR(255),
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_email VARCHAR(255);
    v_user  RECORD;
BEGIN
    IF p_name IS NULL OR length(btrim(p_name)) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'name', 'message', 'Name is required')::text;
    END IF;
    IF p_email IS NULL OR length(btrim(p_email)) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'email', 'message', 'Email is required')::text;
    END IF;

    v_email := lower(btrim(p_email));

    IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p_user_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'USER_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'userId', 'message', 'User not found')::text;
    END IF;

    IF EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = v_email AND u.id <> p_user_id) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX001', MESSAGE = 'EMAIL_ALREADY_REGISTERED',
            DETAIL = jsonb_build_object('field', 'email', 'message', 'Email is already registered')::text;
    END IF;

    BEGIN
        UPDATE users u
        SET name = btrim(p_name),
            email = v_email
        WHERE u.id = p_user_id;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION USING ERRCODE = 'TX001', MESSAGE = 'EMAIL_ALREADY_REGISTERED',
            DETAIL = jsonb_build_object('field', 'email', 'message', 'Email is already registered')::text;
    END;

    SELECT u.id, u.name, u.email, u.created_at, u.updated_at
    INTO v_user
    FROM users u
    WHERE u.id = p_user_id;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_user.id,
            'name', v_user.name,
            'email', v_user.email,
            'createdAt', v_user.created_at,
            'updatedAt', v_user.updated_at
        )
    );
END;
$$;

-- ---------------------------------------------------------------------------
-- Categories
-- ---------------------------------------------------------------------------

DROP PROCEDURE IF EXISTS sp_create_category(UUID, VARCHAR, VARCHAR, jsonb);
CREATE PROCEDURE sp_create_category(
    p_user_id      UUID,
    p_name         VARCHAR(100),
    p_type         VARCHAR(10),
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_name VARCHAR(100);
    v_cat  RECORD;
BEGIN
    IF p_name IS NULL OR length(btrim(p_name)) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'name', 'message', 'Category name is required')::text;
    END IF;
    IF p_type IS NULL OR p_type NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'type', 'message', 'Type must be income or expense')::text;
    END IF;

    v_name := btrim(p_name);

    IF EXISTS (
        SELECT 1 FROM categories c
        WHERE c.user_id = p_user_id AND c.type = p_type AND lower(c.name) = lower(v_name)
          AND c.is_deleted = FALSE
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX005', MESSAGE = 'CATEGORY_ALREADY_EXISTS',
            DETAIL = jsonb_build_object('field', 'name', 'message', 'A category with this name and type already exists')::text;
    END IF;

    BEGIN
        INSERT INTO categories (user_id, name, type)
        VALUES (p_user_id, v_name, p_type)
        RETURNING id, name, type, created_at INTO v_cat;
    EXCEPTION WHEN unique_violation THEN
        -- Covers a concurrent create of the same name/type (partial unique index).
        RAISE EXCEPTION USING ERRCODE = 'TX005', MESSAGE = 'CATEGORY_ALREADY_EXISTS',
            DETAIL = jsonb_build_object('field', 'name', 'message', 'A category with this name and type already exists')::text;
    END;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_cat.id,
            'name', v_cat.name,
            'type', v_cat.type,
            'createdAt', v_cat.created_at
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_get_categories(UUID, jsonb);
CREATE PROCEDURE sp_get_categories(
    p_user_id      UUID,
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_data jsonb;
BEGIN
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.type, x.name), '[]'::jsonb)
    INTO v_data
    FROM (
        SELECT c.id,
               c.name,
               c.type,
               c.created_at AS "createdAt"
        FROM categories c
        WHERE c.user_id = p_user_id
          AND c.is_deleted = FALSE
    ) x;

    p_result := jsonb_build_object('success', true, 'data', v_data);
END;
$$;

DROP PROCEDURE IF EXISTS sp_get_category_by_id(UUID, UUID, jsonb);
CREATE PROCEDURE sp_get_category_by_id(
    p_user_id      UUID,
    p_category_id  UUID,
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_cat RECORD;
BEGIN
    SELECT c.id, c.name, c.type, c.created_at
    INTO v_cat
    FROM categories c
    WHERE c.id = p_category_id
      AND c.user_id = p_user_id
      AND c.is_deleted = FALSE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'CATEGORY_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'categoryId', 'message', 'Category not found')::text;
    END IF;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_cat.id,
            'name', v_cat.name,
            'type', v_cat.type,
            'createdAt', v_cat.created_at
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_update_category(UUID, UUID, VARCHAR, VARCHAR, jsonb);
CREATE PROCEDURE sp_update_category(
    p_user_id      UUID,
    p_category_id  UUID,
    p_name         VARCHAR(100),
    p_type         VARCHAR(10),
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_name VARCHAR(100);
    v_cat  RECORD;
BEGIN
    IF p_name IS NULL OR length(btrim(p_name)) = 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'name', 'message', 'Category name is required')::text;
    END IF;
    IF p_type IS NULL OR p_type NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'type', 'message', 'Type must be income or expense')::text;
    END IF;

    SELECT c.id, c.name, c.type, c.created_at
    INTO v_cat
    FROM categories c
    WHERE c.id = p_category_id
      AND c.user_id = p_user_id
      AND c.is_deleted = FALSE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'CATEGORY_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'categoryId', 'message', 'Category not found')::text;
    END IF;

    v_name := btrim(p_name);

    IF EXISTS (
        SELECT 1 FROM categories c
        WHERE c.user_id = p_user_id AND c.type = p_type AND lower(c.name) = lower(v_name)
          AND c.is_deleted = FALSE AND c.id <> p_category_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX005', MESSAGE = 'CATEGORY_ALREADY_EXISTS',
            DETAIL = jsonb_build_object('field', 'name', 'message', 'A category with this name and type already exists')::text;
    END IF;

    -- The composite FK from transactions includes soft-deleted rows, so a type change is
    -- rejected whenever any transaction (including deleted ones) references this category.
    IF v_cat.type <> p_type AND EXISTS (
        SELECT 1 FROM transactions t WHERE t.category_id = p_category_id
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX005', MESSAGE = 'CATEGORY_TYPE_IN_USE',
            DETAIL = jsonb_build_object('field', 'type', 'message', 'Category type cannot be changed because it is referenced by transactions')::text;
    END IF;

    BEGIN
        UPDATE categories c
        SET name = v_name,
            type = p_type
        WHERE c.id = p_category_id;
    EXCEPTION WHEN unique_violation THEN
        -- Covers a concurrent rename to the same name/type (partial unique index).
        RAISE EXCEPTION USING ERRCODE = 'TX005', MESSAGE = 'CATEGORY_ALREADY_EXISTS',
            DETAIL = jsonb_build_object('field', 'name', 'message', 'A category with this name and type already exists')::text;
    END;

    SELECT c.id, c.name, c.type, c.created_at
    INTO v_cat
    FROM categories c
    WHERE c.id = p_category_id;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_cat.id,
            'name', v_cat.name,
            'type', v_cat.type,
            'createdAt', v_cat.created_at
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_delete_category(UUID, UUID, jsonb);
CREATE PROCEDURE sp_delete_category(
    p_user_id      UUID,
    p_category_id  UUID,
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
    v_id  UUID;
BEGIN
    SELECT c.id
    INTO v_id
    FROM categories c
    WHERE c.id = p_category_id
      AND c.user_id = p_user_id
      AND c.is_deleted = FALSE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'CATEGORY_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'categoryId', 'message', 'Category not found')::text;
    END IF;

    IF EXISTS (
        SELECT 1 FROM transactions t
        WHERE t.category_id = p_category_id
          AND t.is_deleted = FALSE
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX005', MESSAGE = 'CATEGORY_IN_USE',
            DETAIL = jsonb_build_object('field', 'categoryId', 'message', 'Category is still referenced by active transactions')::text;
    END IF;

    -- Soft delete only; no physical DELETE in application workflows.
    UPDATE categories c
    SET is_deleted = TRUE,
        deleted_at = v_now
    WHERE c.id = p_category_id;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object('id', p_category_id, 'deletedAt', v_now)
    );
END;
$$;

-- ---------------------------------------------------------------------------
-- Transactions
-- ---------------------------------------------------------------------------

DROP PROCEDURE IF EXISTS sp_create_transaction(UUID, UUID, VARCHAR, NUMERIC, TEXT, DATE, jsonb);
CREATE PROCEDURE sp_create_transaction(
    p_user_id          UUID,
    p_category_id      UUID,
    p_type             VARCHAR(10),
    p_amount           NUMERIC(15, 2),
    p_description      TEXT,
    p_transaction_date DATE,
    INOUT p_result     jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_cat   RECORD;
    v_date  DATE := coalesce(p_transaction_date, CURRENT_DATE);
    v_desc  TEXT;
    v_txn   RECORD;
BEGIN
    IF p_type IS NULL OR p_type NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'type', 'message', 'Type must be income or expense')::text;
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'amount', 'message', 'Amount must be greater than zero')::text;
    END IF;
    IF p_amount <> round(p_amount, 2) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'amount', 'message', 'Amount may have at most 2 decimal places')::text;
    END IF;
    IF p_amount >= 10000000000000 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'amount', 'message', 'Amount is too large')::text;
    END IF;
    IF v_date < DATE '1900-01-01' OR v_date > DATE '2100-12-31' THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'transactionDate', 'message', 'Transaction date is out of range')::text;
    END IF;

    v_desc := nullif(btrim(coalesce(p_description, '')), '');
    IF v_desc IS NOT NULL AND length(v_desc) > 1000 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'description', 'message', 'Description must be at most 1000 characters')::text;
    END IF;

    SELECT c.id, c.name, c.type
    INTO v_cat
    FROM categories c
    WHERE c.id = p_category_id
      AND c.user_id = p_user_id
      AND c.is_deleted = FALSE
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'CATEGORY_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'categoryId', 'message', 'Category not found')::text;
    END IF;

    IF v_cat.type <> p_type THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'categoryId', 'message', 'Category type does not match transaction type')::text;
    END IF;

    INSERT INTO transactions (user_id, category_id, type, amount, description, transaction_date)
    VALUES (p_user_id, p_category_id, p_type, p_amount, v_desc, v_date)
    RETURNING id, user_id, category_id, type, amount, description, transaction_date, created_at, updated_at
    INTO v_txn;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_txn.id,
            'categoryId', v_txn.category_id,
            'categoryName', v_cat.name,
            'type', v_txn.type,
            'amount', v_txn.amount::text,
            'description', v_txn.description,
            'transactionDate', v_txn.transaction_date::text,
            'createdAt', v_txn.created_at,
            'updatedAt', v_txn.updated_at
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_get_transactions(UUID, VARCHAR, UUID, DATE, DATE, INTEGER, INTEGER, VARCHAR, jsonb);
CREATE PROCEDURE sp_get_transactions(
    p_user_id      UUID,
    p_type         VARCHAR(10),
    p_category_id  UUID,
    p_start_date   DATE,
    p_end_date     DATE,
    p_page         INTEGER,
    p_limit        INTEGER,
    p_sort         VARCHAR(20),
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_page      INTEGER := coalesce(p_page, 1);
    v_limit     INTEGER := coalesce(p_limit, 10);
    v_sort      VARCHAR(20) := coalesce(p_sort, 'date_desc');
    v_total     BIGINT;
    v_data      jsonb;
BEGIN
    IF v_page < 1 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'page', 'message', 'Page must be at least 1')::text;
    END IF;
    IF v_limit < 1 OR v_limit > 100 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'limit', 'message', 'Limit must be between 1 and 100')::text;
    END IF;
    IF p_type IS NOT NULL AND p_type NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'type', 'message', 'Type must be income or expense')::text;
    END IF;
    IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'endDate', 'message', 'endDate must be on or after startDate')::text;
    END IF;
    IF v_sort NOT IN ('date_desc', 'date_asc', 'amount_desc', 'amount_asc') THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'sort', 'message', 'Sort must be date_desc, date_asc, amount_desc or amount_asc')::text;
    END IF;

    SELECT count(t.id)
    INTO v_total
    FROM transactions t
    WHERE t.user_id = p_user_id
      AND t.is_deleted = FALSE
      AND (p_type IS NULL OR t.type = p_type)
      AND (p_category_id IS NULL OR t.category_id = p_category_id)
      AND (p_start_date IS NULL OR t.transaction_date >= p_start_date)
      AND (p_end_date IS NULL OR t.transaction_date <= p_end_date);

    SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb)
    INTO v_data
    FROM (
        SELECT t.id,
               t.category_id AS "categoryId",
               c.name AS "categoryName",
               t.type,
               t.amount::text AS amount,
               t.description,
               t.transaction_date::text AS "transactionDate",
               t.created_at AS "createdAt",
               t.updated_at AS "updatedAt"
        FROM transactions t
        JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = p_user_id
          AND t.is_deleted = FALSE
          AND (p_type IS NULL OR t.type = p_type)
          AND (p_category_id IS NULL OR t.category_id = p_category_id)
          AND (p_start_date IS NULL OR t.transaction_date >= p_start_date)
          AND (p_end_date IS NULL OR t.transaction_date <= p_end_date)
        ORDER BY
            CASE WHEN v_sort = 'date_desc' THEN t.transaction_date END DESC NULLS LAST,
            CASE WHEN v_sort = 'date_asc' THEN t.transaction_date END ASC NULLS LAST,
            CASE WHEN v_sort = 'amount_desc' THEN t.amount END DESC NULLS LAST,
            CASE WHEN v_sort = 'amount_asc' THEN t.amount END ASC NULLS LAST,
            t.created_at DESC,
            t.id DESC
        LIMIT v_limit
        OFFSET (v_page - 1) * v_limit
    ) x;

    p_result := jsonb_build_object(
        'success', true,
        'data', v_data,
        'pagination', jsonb_build_object(
            'page', v_page,
            'limit', v_limit,
            'totalItems', v_total,
            'totalPages', ceil(v_total::numeric / v_limit)::integer
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_get_transaction_by_id(UUID, UUID, jsonb);
CREATE PROCEDURE sp_get_transaction_by_id(
    p_user_id        UUID,
    p_transaction_id UUID,
    INOUT p_result   jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_txn RECORD;
BEGIN
    SELECT t.id, t.category_id, c.name AS category_name, t.type, t.amount, t.description,
           t.transaction_date, t.created_at, t.updated_at
    INTO v_txn
    FROM transactions t
    JOIN categories c ON c.id = t.category_id
    WHERE t.id = p_transaction_id
      AND t.user_id = p_user_id
      AND t.is_deleted = FALSE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'TRANSACTION_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'transactionId', 'message', 'Transaction not found')::text;
    END IF;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_txn.id,
            'categoryId', v_txn.category_id,
            'categoryName', v_txn.category_name,
            'type', v_txn.type,
            'amount', v_txn.amount::text,
            'description', v_txn.description,
            'transactionDate', v_txn.transaction_date::text,
            'createdAt', v_txn.created_at,
            'updatedAt', v_txn.updated_at
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_update_transaction(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, DATE, jsonb);
CREATE PROCEDURE sp_update_transaction(
    p_user_id          UUID,
    p_transaction_id   UUID,
    p_category_id      UUID,
    p_type             VARCHAR(10),
    p_amount           NUMERIC(15, 2),
    p_description      TEXT,
    p_transaction_date DATE,
    INOUT p_result     jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_existing RECORD;
    v_cat      RECORD;
    v_date     DATE := coalesce(p_transaction_date, CURRENT_DATE);
    v_desc     TEXT;
    v_txn      RECORD;
BEGIN
    SELECT t.id
    INTO v_existing
    FROM transactions t
    WHERE t.id = p_transaction_id
      AND t.user_id = p_user_id
      AND t.is_deleted = FALSE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'TRANSACTION_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'transactionId', 'message', 'Transaction not found')::text;
    END IF;

    IF p_type IS NULL OR p_type NOT IN ('income', 'expense') THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'type', 'message', 'Type must be income or expense')::text;
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'amount', 'message', 'Amount must be greater than zero')::text;
    END IF;
    IF p_amount <> round(p_amount, 2) THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'amount', 'message', 'Amount may have at most 2 decimal places')::text;
    END IF;
    IF p_amount >= 10000000000000 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'amount', 'message', 'Amount is too large')::text;
    END IF;
    IF v_date < DATE '1900-01-01' OR v_date > DATE '2100-12-31' THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'transactionDate', 'message', 'Transaction date is out of range')::text;
    END IF;

    v_desc := nullif(btrim(coalesce(p_description, '')), '');
    IF v_desc IS NOT NULL AND length(v_desc) > 1000 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'description', 'message', 'Description must be at most 1000 characters')::text;
    END IF;

    SELECT c.id, c.name, c.type
    INTO v_cat
    FROM categories c
    WHERE c.id = p_category_id
      AND c.user_id = p_user_id
      AND c.is_deleted = FALSE
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'CATEGORY_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'categoryId', 'message', 'Category not found')::text;
    END IF;

    IF v_cat.type <> p_type THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'categoryId', 'message', 'Category type does not match transaction type')::text;
    END IF;

    UPDATE transactions t
    SET category_id = p_category_id,
        type = p_type,
        amount = p_amount,
        description = v_desc,
        transaction_date = v_date
    WHERE t.id = p_transaction_id
    RETURNING t.id, t.category_id, t.type, t.amount, t.description, t.transaction_date, t.created_at, t.updated_at
    INTO v_txn;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'id', v_txn.id,
            'categoryId', v_txn.category_id,
            'categoryName', v_cat.name,
            'type', v_txn.type,
            'amount', v_txn.amount::text,
            'description', v_txn.description,
            'transactionDate', v_txn.transaction_date::text,
            'createdAt', v_txn.created_at,
            'updatedAt', v_txn.updated_at
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_delete_transaction(UUID, UUID, jsonb);
CREATE PROCEDURE sp_delete_transaction(
    p_user_id        UUID,
    p_transaction_id UUID,
    INOUT p_result   jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := NOW();
BEGIN
    PERFORM t.id
    FROM transactions t
    WHERE t.id = p_transaction_id
      AND t.user_id = p_user_id
      AND t.is_deleted = FALSE
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'TX003', MESSAGE = 'TRANSACTION_NOT_FOUND',
            DETAIL = jsonb_build_object('field', 'transactionId', 'message', 'Transaction not found')::text;
    END IF;

    -- Soft delete only; no physical DELETE in application workflows.
    UPDATE transactions t
    SET is_deleted = TRUE,
        deleted_at = v_now
    WHERE t.id = p_transaction_id;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object('id', p_transaction_id, 'deletedAt', v_now)
    );
END;
$$;

-- ---------------------------------------------------------------------------
-- Financial summary
-- ---------------------------------------------------------------------------

DROP PROCEDURE IF EXISTS sp_get_financial_summary(UUID, jsonb);
CREATE PROCEDURE sp_get_financial_summary(
    p_user_id      UUID,
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_start        DATE := date_trunc('month', CURRENT_DATE)::date;
    v_end          DATE := (date_trunc('month', CURRENT_DATE) + INTERVAL '1 month')::date;
    v_income       NUMERIC(15, 2);
    v_expense      NUMERIC(15, 2);
BEGIN
    SELECT coalesce(sum(t.amount) FILTER (WHERE t.type = 'income'), 0)::NUMERIC(15, 2),
           coalesce(sum(t.amount) FILTER (WHERE t.type = 'expense'), 0)::NUMERIC(15, 2)
    INTO v_income, v_expense
    FROM transactions t
    WHERE t.user_id = p_user_id
      AND t.is_deleted = FALSE
      AND t.transaction_date >= v_start
      AND t.transaction_date < v_end;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'year', extract(YEAR FROM v_start)::integer,
            'month', extract(MONTH FROM v_start)::integer,
            'totalIncome', v_income::text,
            'totalExpense', v_expense::text,
            'balance', (v_income - v_expense)::text
        )
    );
END;
$$;

DROP PROCEDURE IF EXISTS sp_get_monthly_summary(UUID, INTEGER, INTEGER, jsonb);
CREATE PROCEDURE sp_get_monthly_summary(
    p_user_id      UUID,
    p_year         INTEGER,
    p_month        INTEGER,
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_start   DATE;
    v_end     DATE;
    v_income  NUMERIC(15, 2);
    v_expense NUMERIC(15, 2);
BEGIN
    IF p_year IS NULL OR p_year < 1900 OR p_year > 2100 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'year', 'message', 'Year must be between 1900 and 2100')::text;
    END IF;
    IF p_month IS NULL OR p_month < 1 OR p_month > 12 THEN
        RAISE EXCEPTION USING ERRCODE = 'TX004', MESSAGE = 'VALIDATION_FAILED',
            DETAIL = jsonb_build_object('field', 'month', 'message', 'Month must be between 1 and 12')::text;
    END IF;

    v_start := make_date(p_year, p_month, 1);
    v_end := (v_start + INTERVAL '1 month')::date;

    SELECT coalesce(sum(t.amount) FILTER (WHERE t.type = 'income'), 0)::NUMERIC(15, 2),
           coalesce(sum(t.amount) FILTER (WHERE t.type = 'expense'), 0)::NUMERIC(15, 2)
    INTO v_income, v_expense
    FROM transactions t
    WHERE t.user_id = p_user_id
      AND t.is_deleted = FALSE
      AND t.transaction_date >= v_start
      AND t.transaction_date < v_end;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'year', p_year,
            'month', p_month,
            'totalIncome', v_income::text,
            'totalExpense', v_expense::text,
            'balance', (v_income - v_expense)::text
        )
    );
END;
$$;

-- ---------------------------------------------------------------------------
-- Health / readiness
-- ---------------------------------------------------------------------------

DROP PROCEDURE IF EXISTS sp_health_check(jsonb);
CREATE PROCEDURE sp_health_check(
    INOUT p_result jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    -- Touches the database so a dead connection or broken schema fails the call.
    PERFORM 1 FROM default_categories dc LIMIT 1;

    p_result := jsonb_build_object(
        'success', true,
        'data', jsonb_build_object(
            'status', 'ok',
            'database', 'up'
        )
    );
END;
$$;

COMMIT;
