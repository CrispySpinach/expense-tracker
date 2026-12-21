# Expense Tracker API

REST API backend for a personal expense tracker: user accounts, income/expense categories,
income and expense transactions (filtering, pagination, sorting), and monthly financial summaries.
Currency is IDR only.

**Core architectural rule:** the TypeScript backend talks to PostgreSQL exclusively through
stored procedure `CALL` statements. There is no direct table SQL, no ORM, no query builder, no
`SELECT *`, no `DELETE FROM` for application data, and all business validation lives inside the
stored procedures. This is enforced at two levels: an adapter + static test in the code, and
database privileges (the runtime role has `EXECUTE` on procedures only, never table access).

## Tech stack

| Concern | Choice |
|---|---|
| Runtime | Node.js 20.12+ (tested on 26) |
| Language | TypeScript (strict, ESM) |
| Framework | Express.js 5 |
| Database | PostgreSQL 14+ (tested on 18) |
| Driver | `pg` (node-postgres) |
| Auth | JWT (`jsonwebtoken`) + `bcrypt` |
| Validation | Zod |
| Tests | Vitest + Supertest (real PostgreSQL test database) |
| Docs | OpenAPI 3.0 + Swagger UI at `/api/v1/docs` |

## How to run

### 1. Prerequisites

- Node.js 20.12 or newer, npm
- PostgreSQL server running, and `psql` on PATH
- Two empty databases and a bootstrap superuser/owner connection:
  `expense_tracker` (app), `expense_tracker_test` (tests)

```bash
createdb expense_tracker
createdb expense_tracker_test
```

### 2. Install dependencies

```bash
npm install
```

> If npm blocks `bcrypt`'s install script (`npm warn install-scripts`), run
> `npm install-scripts approve bcrypt` (or `npm rebuild bcrypt`) so its native binding is built.

### 3. Configure environment

```bash
cp .env.example .env
```

Edit `.env` (replace `change-me` with real passwords):

```env
PORT=3000
NODE_ENV=development
# Runtime role: EXECUTE on stored procedures only, no table privileges.
DATABASE_URL=postgres://app_runtime:change-me@localhost:5432/expense_tracker
# Used only by `npm run db:setup` / `npm run db:init` (never by the API process).
ADMIN_DATABASE_URL=postgres://postgres:change-me@localhost:5432/expense_tracker
MIGRATION_DATABASE_URL=postgres://app_migrator:change-me@localhost:5432/expense_tracker
JWT_SECRET=replace-with-a-long-random-secret
JWT_EXPIRES_IN=1d
BCRYPT_SALT_ROUNDS=10
```

The `app_runtime` / `app_migrator` passwords are the ones written into the URLs; `npm run db:setup`
re-applies them as the role passwords, so changing them in `.env` and re-running it keeps them in sync.

### 4. Initialize the database (roles + schema + procedures + seed)

`npm run db:setup` runs, in order:

1. `database/bootstrap.sql` as `ADMIN_DATABASE_URL` — creates the roles `app_owner` (NOLOGIN,
   owns all objects), `app_migrator` (LOGIN, `SET ROLE app_owner`), `app_runtime` (LOGIN, limited),
   and schema grants. Idempotent.
2. `database/init.sql` as `MIGRATION_DATABASE_URL` — includes the migrations and seed via `\ir`:
   tables → indexes → stored procedures → triggers → procedure grants → default categories.

```bash
npm run db:setup
```

(To apply only the migrations on an already-bootstrapped database: `npm run db:init`.)

This creates the tables, constraints, indexes, all 17 stored procedures (16 application + health),
the `updated_at` triggers and the 11 default categories seed.

### 5. Start the server

```bash
npm run dev      # development with reload (tsx watch)
# or
npm run build && npm start
```

Check it:

```bash
curl http://localhost:3000/health        # liveness: process up
curl http://localhost:3000/health/ready  # readiness: database reachable (procedure sp_health_check)
```

Swagger UI: <http://localhost:3000/api/v1/docs> (raw spec at `/api/v1/openapi.json`, source in `docs/openapi.yaml`).

### 6. Run the tests

```bash
cp .env.test.example .env.test    # then set TEST_DATABASE_URL to your *_test database
npm test
```

The test global setup refuses to run unless the database name ends with `_test` (and differs from
`DATABASE_URL`), then resets `public`, creates the roles, applies `database/init.sql` as
`app_migrator`, verifies the runtime boundary, and runs the app as `app_runtime`.
Tests register fresh users per case, so no manual reset is needed.

Other scripts:

| Script | What it does |
|---|---|
| `npm run dev` | Start with `tsx watch` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled server (`dist/server.js`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest integration suite |
| `npm run db:setup` | Bootstrap roles + migrations + seed from `.env` |
| `npm run db:init` | Apply `database/init.sql` to `$MIGRATION_DATABASE_URL` |

## Role model (CALL-only enforced by PostgreSQL privileges)

| Role | Login | Rights |
|---|---|---|
| `app_owner` | no | Owns schema `public` + all tables, procedures, trigger function |
| `app_migrator` | yes | Runs migrations; `SET ROLE app_owner` on login so created objects are owned by `app_owner` |
| `app_runtime` | yes | `USAGE` on schema, `EXECUTE` on every procedure; **no** table privileges, no DDL, no `PUBLIC` execute |

All procedures are `SECURITY DEFINER` with `SET search_path = pg_catalog, public`. A direct
`SELECT`/`INSERT`/`UPDATE`/`DELETE` as `app_runtime` fails with SQLSTATE `42501`
(tested in `tests/privileges.test.ts`).

## What was set up on this machine

The system PostgreSQL service is not running and port 5432 belongs to another project's Docker
container, so this workspace uses its own user-space cluster on port **55432** (data dir
`~/.hermes/cache/scratch/pgdata18`, trust auth, user `postgres`). To restart it:

```bash
/usr/bin/pg_ctl -D ~/.hermes/cache/scratch/pgdata18 \
  -o "-p 55432 -k ~/.hermes/cache/scratch -h 127.0.0.1" \
  -l ~/.hermes/cache/scratch/pg.log start
```

`.env` and `.env.test` in the repo are already pointed at `127.0.0.1:55432`
(`expense_tracker` and `expense_tracker_test`); the dev DB was rebuilt on the role-separated model
with `app_migrator` / `app_runtime` passwords `test_migrator_pw` / `test_runtime_pw`.

## API overview

Base URL `/api/v1`. JSON requests and responses.
`POST /auth/register` and `POST /auth/login` are the only unauthenticated application endpoints;
everything else requires `Authorization: Bearer <token>`.

| Method | Endpoint | Stored procedure |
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
| GET | `/health` | none (liveness, process check only) |
| GET | `/health/ready` | `sp_health_check` (readiness, 503 when DB unreachable) |

`GET /transactions` query parameters: `type`, `categoryId`, `startDate`, `endDate`, `page`
(default 1), `limit` (default 10, max 100), `sort` (`date_desc` default, `date_asc`,
`amount_desc`, `amount_asc`).

`transactionDate` is optional on create and defaults to the database's `CURRENT_DATE` inside
`sp_create_transaction`; the API does not compute dates in JavaScript, so the database session
timezone is authoritative. `GET /summary` computes the current month from the same `CURRENT_DATE`.

### Response format

Success:

```json
{ "success": true, "message": "Operation successful", "data": {} }
```

Lists add `"pagination": { "page": 1, "limit": 10, "totalItems": 0, "totalPages": 0 }`.
Failure:

```json
{ "success": false, "message": "Validation failed", "errors": [{ "field": "amount", "message": "..." }] }
```

### Error mapping

Procedure errors use custom SQLSTATEs, mapped centrally in `src/middlewares/error.middleware.ts`.
Raw SQL or database internals are never sent to clients.

| SQLSTATE | HTTP | Meaning |
|---|---|---|
| `TX001` | 409 | Email already registered |
| `TX002` | 401 | Invalid credentials (unknown email and wrong password look identical) |
| `TX003` | 404 | Resource not found / not owned by the caller |
| `TX004` | 400 | Validation failed (amount, type, category match, dates, pagination, sort, month/year) |
| `TX005` | 409 | Conflict (duplicate category, category in use, category type locked by transactions) |
| `23505`, `23514`, `23503`, `22xxx` | 409 / 400 | Fallback mapping of PostgreSQL integrity errors |

Cross-user access to a resource returns **404** (not 403) so resource existence is not leaked.

### Money

Amounts are `NUMERIC(15,2)` in PostgreSQL, all arithmetic is done in SQL, and JSON responses
return amounts/totals as decimal **strings** (e.g. `"25000.50"`) so JavaScript floating point
never touches the value. Request bodies accept a JSON number or a decimal string.

### Soft deletion

Transactions and categories are never physically deleted. `DELETE` sets
`is_deleted = TRUE, deleted_at = NOW()`; every read procedure filters `is_deleted = FALSE`.
A category referenced by an active transaction cannot be deleted (409) and cannot change its type
(409); soft-deleted transactions do not block deleting the category. Users have no delete
operation in v1.0 and no `is_deleted` column.

### Concurrency

- `sp_create_transaction` / `sp_update_transaction` take `FOR SHARE` on the category row, so a
  concurrent `sp_delete_category` (`FOR UPDATE`) cannot soft-delete a category that is being used.
- `sp_update_category`, `sp_delete_category`, `sp_update_transaction`, `sp_delete_transaction`
  lock the target row `FOR UPDATE`.
- Duplicate email and duplicate category races are caught via `unique_violation` handlers and
  raised as `TX001` / `TX005`.
- PATCH endpoints read → merge in the service → full-value update: two concurrent PATCHes on the
  same row are last-write-wins on the merged fields (acceptable for a single-user API).

## Project structure

```text
database/
  bootstrap.sql                         roles + schema grants (run once as admin, idempotent)
  init.sql                              entry point: includes migrations + grants + seed via \ir
  migrations/001_create_tables.sql      tables, checks, composite FK (category ownership + type)
  migrations/002_create_indexes.sql     unique email, unique active category, query indexes + FK index
  migrations/003_create_stored_procedures.sql   all 17 procedures
  migrations/004_create_triggers.sql    updated_at maintenance only (no business validation)
  migrations/005_grant_procedure_privileges.sql per-procedure EXECUTE grant to app_runtime
  seeds/default_categories.sql          idempotent default category seed
docs/
  implementation-plan.md                Phase 0 inspection + design decisions
  audit-report.md                       implementation audit with findings and remediation
  openapi.yaml                          OpenAPI 3.0 spec
scripts/
  setup-db.mjs                          npm run db:setup: bootstrap + init from .env
src/
  config/env.ts                         env loading (built-in process.loadEnvFile)
  config/database.ts                    pg Pool + callProcedure(): the ONLY SQL emitter in the backend
  routes/*.routes.ts                    endpoint definitions + middleware wiring
  controllers/*.controller.ts           HTTP request/response handling (no SQL)
  controllers/health.controller.ts      liveness + readiness handlers
  services/*.service.ts                 bcrypt/JWT, PATCH merge logic, repository coordination
  repositories/*.repository.ts          one function per stored procedure, all via CALL
  repositories/health.repository.ts     sp_health_check call
  middlewares/auth.middleware.ts        JWT verification, sets req.user
  middlewares/validation.middleware.ts  Zod validation, sets req.validated
  middlewares/error.middleware.ts       AppError + SQLSTATE -> HTTP mapping
  validators/*.schema.ts                Zod request schemas
  types/express.d.ts                    Request.user / Request.validated types
  types/models.ts                       shared response types
  app.ts / server.ts                    app factory (used by tests) / listener
tests/
  db-urls.ts                            derives app_migrator / app_runtime URLs from TEST_DATABASE_URL
  setup-db.ts                           global setup: guard, roles, reset schema, migrations, boundary check
  setup-env.ts                          points app at test DB as app_runtime before import
  helpers.ts                            app instance, registerUser, auth header
  *.test.ts                             auth, categories, transactions, summary, architecture,
                                        privileges, concurrency, health, openapi
```

### Module responsibilities

- **Routes** declare paths and attach `authMiddleware` / `validate()` / controllers.
- **Controllers** read `req.user` (from the verified JWT) and `req.validated` (from Zod) and
  format the response envelope. They never build SQL.
- **Services** hold application workflows: bcrypt hashing/comparison, JWT signing, and merging
  partial PATCH input with the current row read through a procedure before calling the full-value
  update procedure. `user_id` always comes from the JWT, never from the request body.
- **Repositories** have one method per stored procedure; each calls
  `callProcedure('sp_...', [args])`, which emits `CALL sp_...($1, ..., $n, NULL)` with the trailing
  `NULL` binding the procedure's `INOUT p_result jsonb` parameter.
- **Stored procedures** own every database operation and all database business validation
  (duplicate email, ownership, category type compatibility, category in use, amount/date rules,
  pagination/sort whitelist, summary validation). One procedure call is one atomic statement.

## Design decisions and known limits

- Least-privilege role model: the API connects as `app_runtime` (procedure `EXECUTE` only);
  migrations run as `app_migrator` (`SET ROLE app_owner`); objects are owned by `app_owner`.
  Direct table access as `app_runtime` is denied by PostgreSQL (`42501`), not just by code review.
- Default categories are seeded into `default_categories` and copied to each new user inside
  `sp_create_user`, in the same statement/transaction as the user insert.
- Category type cannot be changed once any transaction (even soft-deleted) references it, because
  the composite foreign key includes `type`.
- `GET /health` does not query the database (liveness); `GET /health/ready` calls `sp_health_check`
  and returns 503 on DB failure (readiness).
- Out of scope for v1.0 as required: multi-account, budgets, recurring transactions, investments,
  currency conversion, receipts, email, payments.
