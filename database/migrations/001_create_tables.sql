-- 001_create_tables.sql
-- Purpose: create the application tables, primary keys, check constraints and the composite
-- foreign key that enforces category ownership + category/transaction type compatibility.
-- Categories and transactions are soft-deleted; users have no delete operation in v1.0.
-- Nothing here permits a physical delete path.
BEGIN;

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT users_name_not_blank  CHECK (length(btrim(name)) > 0),
    CONSTRAINT users_email_not_blank CHECK (length(btrim(email)) > 0)
);

CREATE TABLE categories (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL,
    name       VARCHAR(100) NOT NULL,
    type       VARCHAR(10) NOT NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT categories_user_fk FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT categories_type_valid CHECK (type IN ('income', 'expense')),
    CONSTRAINT categories_name_not_blank CHECK (length(btrim(name)) > 0),
    CONSTRAINT categories_soft_delete_consistent CHECK (is_deleted = (deleted_at IS NOT NULL)),
    -- Target of the composite foreign key on transactions (ownership + type compatibility).
    CONSTRAINT categories_id_user_type_unique UNIQUE (id, user_id, type)
);

CREATE TABLE transactions (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          UUID NOT NULL,
    category_id      UUID NOT NULL,
    type             VARCHAR(10) NOT NULL,
    amount           NUMERIC(15, 2) NOT NULL,
    description      TEXT NULL,
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    is_deleted       BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at       TIMESTAMPTZ NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT transactions_user_fk FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT transactions_type_valid CHECK (type IN ('income', 'expense')),
    CONSTRAINT transactions_amount_positive CHECK (amount > 0),
    CONSTRAINT transactions_soft_delete_consistent CHECK (is_deleted = (deleted_at IS NOT NULL)),
    -- Category must belong to the same user and have the same type as the transaction.
    CONSTRAINT transactions_category_owner_type_fk FOREIGN KEY (category_id, user_id, type)
        REFERENCES categories (id, user_id, type)
);

-- Source list for the default categories every newly registered user receives (seeded by
-- seeds/default_categories.sql and consumed inside sp_create_user).
CREATE TABLE default_categories (
    type VARCHAR(10) NOT NULL,
    name VARCHAR(100) NOT NULL,
    CONSTRAINT default_categories_type_valid CHECK (type IN ('income', 'expense')),
    CONSTRAINT default_categories_pk PRIMARY KEY (type, name)
);

COMMIT;
