# Phase 0 — Repository Inspection & Implementation Plan

## 1. Repository state

| Check | Result |
|---|---|
| Path | `/home/crispyspinach/Documents/Projects/expense-tracker` |
| Files | empty directory (no source, no `package.json`, no git repo) |
| Existing conventions | none to follow |
| Git | not initialised |
| Node.js | v26.15.0 |
| npm | 12.2.3 |
| PostgreSQL client/server | 18.7 (`/usr/bin/psql`, `initdb`, `pg_ctl`) |
| Port 5432 | held by unrelated Docker container `qalchemist-pg` (postgres:16-alpine) — **not used** |
| Project database | user-space cluster in scratch dir, port 55432 (this project only) |

No design conflicts with an existing repo exist. The only conflict is environmental: the system
PostgreSQL service is not running and the default port belongs to another project, so the project
runs against its own local cluster (port 55432) and `DATABASE_URL` points there.

## 2. Verified facts (probed, not assumed)

Probed on PostgreSQL 18.7 + `pg` 8.x before writing any code:

1. `CALL sp_probe($1, $2)` with `INOUT p_result jsonb` and JS `null` as `$2` returns
   `rows[0].p_result` as a parsed JS object (`{success:true,data:[42]}`).
2. `CALL sp_probe($1, NULL)` with a literal `NULL` for the INOUT parameter works the same way.
3. A `RAISE EXCEPTION USING ERRCODE='TX003', MESSAGE='RESOURCE_NOT_FOUND', DETAIL='{...}'`
   arrives in `pg` as `err.code='TX003'`, `err.message='RESOURCE_NOT_FOUND'`, `err.detail='{...}'`.
4. Omitting the INOUT argument fails with `42883 procedure ... does not exist`, so every call
   must supply one argument per parameter (a literal `NULL` for the INOUT slot).
5. A parameterized `CALL` runs inside an explicit `BEGIN`/`COMMIT` transaction on a client.

## 3. Architecture decisions

| # | Decision | Rationale |
|---|---|---|
| D1 | Database schema is `public`; a single login role from `DATABASE_URL` owns it and executes the procedures | Spec provides one `DATABASE_URL` and no role model. A separate restricted runtime role would add a second URL + cluster-level role bootstrap not asked for. Mitigation: all API SQL goes through one adapter (`src/config/database.ts`) that can only emit `CALL sp_...`; a test greps `src/` for any other SQL keyword. |
| D2 | Every procedure has one `INOUT p_result jsonb` final parameter | Spec §3.6 "Preferred approach". Verified with `pg` (fact 1). |
| D3 | Money is returned as JSON **strings** (`amount::text`, totals as text) | `to_jsonb(numeric)` becomes a JSON number → float64 in JS. Strings keep `NUMERIC(15,2)` exact. Documented in OpenAPI as decimal strings. |
| D4 | Custom SQLSTATEs `TX001`–`TX005`, mapped centrally in `error.middleware.ts` | Keeps SQL text out of responses. `TX001` 409 email exists, `TX002` 401 bad credentials, `TX003` 404 not found, `TX004` 400 validation, `TX005` 409 conflict. Standard codes `23505/23514/23503/22xxx` mapped as fallback. |
| D5 | Composite FK `transactions(category_id, user_id, type) → categories(id, user_id, type)` + `UNIQUE(id, user_id, type)` on categories | Enforces category ownership and type compatibility at the integrity layer, as suggested in §4.3. Procedures still validate explicitly for friendly errors ("Business Validation Must Be Inside Stored Procedures"). Changing a category's `type` while it has transactions is rejected by the procedure (`TX004`) so the FK never has to cascade. |
| D6 | Soft delete only. `sp_delete_category` rejects when the category is referenced by any non-deleted transaction (`TX005`); soft-deleted transactions do not block it. Reads always filter `is_deleted = FALSE`. | Spec §3.4 and §11 test list ("Reject deleting a category that is still referenced"). |
| D7 | `default_categories` lookup table populated by `seeds/default_categories.sql`; `sp_create_user` inserts a user's categories from it inside the same CALL (one statement = one transaction) | Makes "default categories for each new user" and "seed data reproducible" both true with one source of truth for the list. |
| D8 | `004_create_triggers.sql` contains only `updated_at` maintenance on `users` and `transactions` | Spec §3.4 explicitly allows triggers for timestamp automation and forbids them for business validation. `categories` has no `updated_at` column per §4.2, so no trigger there. |
| D9 | `PATCH` endpoints merge partial input in the service (read via procedure → merge → CALL update with full values) | Avoids sentinel values for nullable fields (`description` can be set to `null`). Validation stays in the procedure. |
| D10 | Transaction `sort` whitelist: `date_desc` (default), `date_asc`, `amount_desc`, `amount_asc` | Spec requires `sort`; procedure whitelists values, never accepts expressions (§3.6 / skill). |
| D11 | Password policy: min 8 chars, at least one letter and one digit, max 72 (bcrypt limit) | "Reject weak or invalid password". |
| D12 | No `dotenv` dependency; `process.loadEnvFile('.env')` (Node ≥20.12) when `DATABASE_URL` is not already set | Built-in runtime feature. Tests set `DATABASE_URL`/`JWT_SECRET` before import so `.env` never leaks into tests. |
| D13 | `GET /health` does not touch the database | Avoids any non-`CALL` SQL in the backend; keeps the "CALL only" rule unambiguous. |
| D14 | OpenAPI 3.0 spec in `docs/openapi.yaml`, served by Swagger UI at `/api/v1/docs` | "API Documentation: OpenAPI / Swagger". |

## 4. Folder structure

```text
database/
  init.sql                         -- \ir includes migrations + seeds (no duplicated DDL)
  migrations/
    001_create_tables.sql          -- tables, keys, checks, composite FK
    002_create_indexes.sql         -- email lower(), active-category uniqueness, query indexes
    003_create_stored_procedures.sql
    004_create_triggers.sql        -- updated_at maintenance only
  seeds/default_categories.sql     -- idempotent default category list
docs/
  implementation-plan.md           -- this file
  openapi.yaml
src/
  config/{env,database}.ts
  routes/{auth,category,transaction,summary}.routes.ts
  controllers/{auth,category,transaction,summary}.controller.ts
  services/{auth,category,transaction,summary}.service.ts
  repositories/{user,category,transaction}.repository.ts
  middlewares/{auth,validation,error}.middleware.ts
  validators/{auth,category,transaction}.schema.ts
  types/express.d.ts
  app.ts
  server.ts
tests/
  helpers.ts
  setup.ts                         -- rebuilds test DB from database/init.sql
  *.test.ts
```

## 5. Data model review

| Table | Key integrity | Why |
|---|---|---|
| `users` | PK `id` uuid; `UNIQUE` index on `lower(email)`; `password_hash` never returned by any procedure/API serializer | Case-insensitive unique email per §4.1 |
| `categories` | PK `id`; FK `user_id → users`; `CHECK type IN ('income','expense')`; `CHECK` soft-delete flag matches `deleted_at`; `UNIQUE(id,user_id,type)` (FK target); partial `UNIQUE(user_id,type,lower(name)) WHERE is_deleted = FALSE` | Ownership, type domain, no duplicate active names per user+type |
| `transactions` | PK `id`; FK `user_id → users`; composite FK `(category_id,user_id,type) → categories(id,user_id,type)`; `CHECK amount > 0`; `CHECK type IN (...)`; `CHECK` soft-delete flag matches `deleted_at` | Amount/type domain, same-user category, type compatibility, soft delete consistency |
| `default_categories` | PK `(type,name)`; `CHECK type IN (...)` | Seed source for per-user defaults |

Indexes: active transaction lookups by `(user_id, transaction_date DESC)` and `(user_id, category_id)`
and `(user_id, type)` all `WHERE is_deleted = FALSE`; category lookup `(user_id) WHERE is_deleted = FALSE`.

## 6. Stored procedures (all in `003_create_stored_procedures.sql`)

| Procedure | Purpose |
|---|---|
| `sp_create_user(p_name, p_email, p_password_hash, INOUT p_result)` | Insert user + default categories atomically; `TX001` duplicate email |
| `sp_login_user(p_email, INOUT p_result)` | Lookup id/name/email/password_hash; `TX002` if unknown |
| `sp_get_user_by_id(p_user_id, INOUT p_result)` | Profile; `TX003` |
| `sp_update_user(p_user_id, p_name, p_email, INOUT p_result)` | Profile update; `TX001`/`TX003` |
| `sp_create_category(p_user_id, p_name, p_type, INOUT p_result)` | `TX004` bad type/name, `TX005` duplicate |
| `sp_get_categories(p_user_id, INOUT p_result)` | Active categories |
| `sp_get_category_by_id(p_user_id, p_category_id, INOUT p_result)` | Active owned category; `TX003` |
| `sp_update_category(p_user_id, p_category_id, p_name, p_type, INOUT p_result)` | Reject type change when transactions exist; duplicate check excluding self |
| `sp_delete_category(p_user_id, p_category_id, INOUT p_result)` | Soft delete; `TX005` if referenced by non-deleted transaction |
| `sp_create_transaction(p_user_id, p_category_id, p_type, p_amount, p_description, p_transaction_date, INOUT p_result)` | Validate type/amount/category/date; insert |
| `sp_get_transactions(p_user_id, p_type, p_category_id, p_start_date, p_end_date, p_page, p_limit, p_sort, INOUT p_result)` | Filter, whitelisted sort, pagination |
| `sp_get_transaction_by_id(p_user_id, p_transaction_id, INOUT p_result)` | Detail; `TX003` |
| `sp_update_transaction(p_user_id, p_transaction_id, p_category_id, p_type, p_amount, p_description, p_transaction_date, INOUT p_result)` | Full-value update after service merge; same validations as create |
| `sp_delete_transaction(p_user_id, p_transaction_id, INOUT p_result)` | Soft delete; `TX003` |
| `sp_get_financial_summary(p_user_id, INOUT p_result)` | Current-month totals + balance |
| `sp_get_monthly_summary(p_user_id, p_year, p_month, INOUT p_result)` | Selected-month totals + balance; `TX004` invalid month/year |

## 7. Endpoints

Base `/api/v1`. All JSON. All except register/login require `Authorization: Bearer <jwt>`.

| Method | Path | Procedure |
|---|---|---|
| POST | `/auth/register` | `sp_create_user` |
| POST | `/auth/login` | `sp_login_user` |
| GET | `/auth/me` | `sp_get_user_by_id` |
| PATCH | `/auth/me` | `sp_update_user` |
| GET | `/categories` | `sp_get_categories` |
| POST | `/categories` | `sp_create_category` |
| GET | `/categories/:id` | `sp_get_category_by_id` |
| PATCH | `/categories/:id` | `sp_update_category` |
| DELETE | `/categories/:id` | `sp_delete_category` |
| GET | `/transactions` | `sp_get_transactions` |
| POST | `/transactions` | `sp_create_transaction` |
| GET | `/transactions/:id` | `sp_get_transaction_by_id` |
| PATCH | `/transactions/:id` | `sp_update_transaction` |
| DELETE | `/transactions/:id` | `sp_delete_transaction` |
| GET | `/summary` | `sp_get_financial_summary` |
| GET | `/summary/monthly` | `sp_get_monthly_summary` |
| GET | `/health` | none |

## 8. Phases and acceptance criteria

| Phase | Deliverable | Acceptance |
|---|---|---|
| 0 | This plan | Written before any code |
| 1 | Init, Express, env, pool, health, error envelope | `GET /health` returns 200 envelope; typecheck passes |
| 2 | Migrations, procedures, seed | `psql -f database/init.sql` clean on fresh DB; every procedure exercised via `CALL` |
| 3 | Auth | register/login/me tests pass, user isolation |
| 4 | Categories | CRUD + soft delete + ownership tests pass |
| 5 | Transactions | CRUD + filter/paginate/sort + soft delete tests pass |
| 6 | Summary | current + monthly tests pass, deleted excluded |
| 7 | Tests, OpenAPI, README | `npm test` all green, `npm run typecheck` clean, `npm run build` clean |
