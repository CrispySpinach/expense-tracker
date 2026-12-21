# Expense Tracker API

REST API backend for a personal expense tracker: user accounts, income/expense categories,
income and expense transactions (filtering, pagination, sorting), and monthly financial summaries.
Currency is IDR only.

**Core architectural rule:** the TypeScript backend talks to PostgreSQL exclusively through
stored procedure `CALL` statements. There is no direct table SQL, no ORM, no query builder, no
`SELECT *`, no `DELETE FROM` for application data, and all business validation lives inside the
stored procedures.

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
- Two empty databases: `expense_tracker` (app) and `expense_tracker_test` (tests)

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

Edit `.env`:

```env
PORT=3000
NODE_ENV=development
DATABASE_URL=postgres://postgres:postgres@localhost:5432/expense_tracker
JWT_SECRET=replace-with-a-long-random-secret
JWT_EXPIRES_IN=1d
BCRYPT_SALT_ROUNDS=10
```

### 4. Initialize the database

`database/init.sql` includes the migrations and seed in order (`\ir`), so it is the single entry point:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/init.sql
# or, with DATABASE_URL exported:
npm run db:init
```

This creates the tables, constraints, indexes, all 16 stored procedures, the `updated_at`
triggers and the 11 default categories seed.

### 5. Start the server

```bash
npm run dev      # development with reload (tsx watch)
# or
npm run build && npm start
```

Check it:

```bash
curl http://localhost:3000/health
```

Swagger UI: <http://localhost:3000/api/v1/docs> (raw spec at `/api/v1/openapi.json`, source in `docs/openapi.yaml`).

### 6. Run the tests

```bash
cp .env.test.example .env.test    # then set TEST_DATABASE_URL to your test database
npm test
```

The test global setup drops and rebuilds the `public` schema of the database in
`TEST_DATABASE_URL` from `database/init.sql` before each run — never point it at your app database.
Tests register fresh users per case, so no manual reset is needed.

Other scripts:

| Script | What it does |
|---|---|
| `npm run dev` | Start with `tsx watch` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled server (`dist/server.js`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest integration suite |
| `npm run db:init` | Apply `database/init.sql` to `$DATABASE_URL` |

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
(`expense_tracker` and `expense_tracker_test`).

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
| GET | `/health` | none (process check only) |

`GET /transactions` query parameters: `type`, `categoryId`, `startDate`, `endDate`, `page`
(default 1), `limit` (default 10, max 100), `sort` (`date_desc` default, `date_asc`,
`amount_desc`, `amount_asc`).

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

### Money

Amounts are `NUMERIC(15,2)` in PostgreSQL, all arithmetic is done in SQL, and JSON responses
return amounts/totals as decimal **strings** (e.g. `"25000.50"`) so JavaScript floating point
never touches the value. Request bodies accept a JSON number or a decimal string.

### Soft deletion

Transactions and categories are never physically deleted. `DELETE` sets
`is_deleted = TRUE, deleted_at = NOW()`; every read procedure filters `is_deleted = FALSE`.
A category referenced by an active transaction cannot be deleted (409) and cannot change its type
(409); soft-deleted transactions do not block deleting the category.

## Project structure

```text
database/
  init.sql                              entry point: includes migrations + seed via \ir
  migrations/001_create_tables.sql      tables, checks, composite FK (category ownership + type)
  migrations/002_create_indexes.sql     unique email, unique active category, query indexes
  migrations/003_create_stored_procedures.sql   all 16 procedures
  migrations/004_create_triggers.sql    updated_at maintenance only (no business validation)
  seeds/default_categories.sql          idempotent default category seed
docs/
  implementation-plan.md                Phase 0 inspection + design decisions
  openapi.yaml                          OpenAPI 3.0 spec
src/
  config/env.ts                         env loading (built-in process.loadEnvFile)
  config/database.ts                    pg Pool + callProcedure(): the ONLY SQL emitter in the backend
  routes/*.routes.ts                    endpoint definitions + middleware wiring
  controllers/*.controller.ts           HTTP request/response handling (no SQL)
  services/*.service.ts                 bcrypt/JWT, PATCH merge logic, repository coordination
  repositories/*.repository.ts          one function per stored procedure, all via CALL
  middlewares/auth.middleware.ts        JWT verification, sets req.user
  middlewares/validation.middleware.ts  Zod validation, sets req.validated
  middlewares/error.middleware.ts       AppError + SQLSTATE -> HTTP mapping
  validators/*.schema.ts                Zod request schemas
  types/express.d.ts                    Request.user / Request.validated types
  types/models.ts                       shared response types
  app.ts / server.ts                    app factory (used by tests) / listener
tests/
  setup-db.ts                           global setup: rebuilds test DB from init.sql
  setup-env.ts                          points app at test DB before import
  helpers.ts                            app instance, registerUser, auth header
  *.test.ts                             auth, categories, transactions, summary, architecture, openapi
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

- Single database role from `DATABASE_URL` owns the schema and procedures (the spec defines one
  connection URL). The "CALL only" boundary is enforced in code by a single adapter plus a
  test that scans `src/` for SQL keywords; it is not additionally enforced by a restricted
  runtime role.
- Default categories are seeded into `default_categories` and copied to each new user inside
  `sp_create_user`, in the same statement/transaction as the user insert.
- Category type cannot be changed once any transaction (even soft-deleted) references it, because
  the composite foreign key includes `type`.
- `GET /health` does not query the database (keeps the CALL-only rule unambiguous).
- Out of scope for v1.0 as required: multi-account, budgets, recurring transactions, investments,
  currency conversion, receipts, email, payments.
