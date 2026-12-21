# Expense Tracker — Diagrams

Editable diagrams for [diagrams.net (draw.io)](https://app.diagrams.net/).

## Files

- `use-case-diagram.drawio` — one primary actor (User) and the supported application use cases.
- `erd.drawio` — physical/logical database structure from `database/migrations/001_create_tables.sql` and `002_create_indexes.sql`.

## Open and edit

1. Open https://app.diagrams.net/.
2. Choose **Device** (or your preferred storage location).
3. Select **File → Open from → Device** and open either `.drawio` file.
4. Edit, then save/export as needed.

## Modeling notes

### Use case

The User can register and log in, manage their profile, manage income/expense categories, manage transactions, browse transaction history with filters/sorting/pagination, and view financial summaries. Registration seeds the default categories automatically. Every use case other than registration and login is protected by JWT authentication. Authorization is scoped to the authenticated user's own resources.

### ERD

The diagram includes all four tables currently defined by the schema:

- `users`: account and authentication data.
- `categories`: user-owned income/expense categories.
- `transactions`: user-owned financial entries linked to a category.
- `default_categories`: global template rows copied into a new user's categories at registration.

Relationships:
- One user owns many categories.
- One user records many transactions.
- One category can classify many transactions.
- The transaction-to-category composite foreign key `(category_id, user_id, type)` references `categories(id, user_id, type)`. This enforces both category ownership and type compatibility at database level.

Important constraints:
- `amount` is positive and stored as `NUMERIC(15,2)`; currency is IDR only.
- `type` is `income` or `expense`.
- Categories and transactions are soft-deleted with `is_deleted` and `deleted_at`.
- Users are not soft-deleted in v1.0.
- `default_categories` is seed/template data, not a child table related by FK.
- Financial summaries are computed from active transaction rows and are not persisted as a table.

The diagrams describe the current schema and documented API behavior; they do not propose new features or schema changes.
