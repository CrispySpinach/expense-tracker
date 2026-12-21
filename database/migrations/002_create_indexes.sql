-- 002_create_indexes.sql
-- Purpose: uniqueness guarantees that are index-backed (case-insensitive email, no duplicate
-- active category names per user/type) and indexes for the active-row read paths.
BEGIN;

-- Email is unique case-insensitively for the whole application.
CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email));

-- Category names cannot repeat for the same user and type among active categories.
CREATE UNIQUE INDEX categories_user_type_name_active_unique
    ON categories (user_id, type, lower(name))
    WHERE is_deleted = FALSE;

-- Category lookups by owner.
CREATE INDEX categories_user_active_idx ON categories (user_id) WHERE is_deleted = FALSE;

-- Transaction list / filter / summary paths (all exclude soft-deleted rows).
CREATE INDEX transactions_user_date_active_idx
    ON transactions (user_id, transaction_date DESC)
    WHERE is_deleted = FALSE;

CREATE INDEX transactions_user_category_active_idx
    ON transactions (user_id, category_id)
    WHERE is_deleted = FALSE;

CREATE INDEX transactions_user_type_active_idx
    ON transactions (user_id, type)
    WHERE is_deleted = FALSE;

-- Non-partial index covering the composite FK's referencing columns so category key updates
-- do not scan soft-deleted rows.
CREATE INDEX transactions_category_fk_idx
    ON transactions (category_id, user_id, type);

COMMIT;
