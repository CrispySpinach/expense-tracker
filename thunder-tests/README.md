# Thunder Client API Tests

This folder contains the Thunder Client collection and its matching local environment.

## Files

- `expense-tracker-collection.json` — 94 requests in 11 folders: health, authentication, categories, transactions, summaries, negative tests, cross-user access checks, and cleanup.
- `expense-tracker-environment.json` — matching environment variables. The default `baseUrl` is `http://127.0.0.1:3000`, matching the loopback address verified during troubleshooting.

## Prerequisites

1. Install the Thunder Client extension in VS Code.
2. Install dependencies with `npm install`.
3. Configure `.env` using `.env.example` and initialize PostgreSQL following the project README.
4. Start the API using `npm run dev`.

The server defaults to port `3000`. The `PORT` environment variable can override it.

## Import both files

1. Open the Thunder Client sidebar.
2. In **Collection**, open the menu and select **Import**.
3. Import `expense-tracker-collection.json`.
4. In **Env**, open the menu and select **Import**.
5. Import `expense-tracker-environment.json`.
6. In **Env**, open **Expense Tracker Local**, open its menu, and select **Set Active**.
7. Keep this environment active. The collection intentionally uses the active environment and does not pin a separate environment in collection settings.

Thunder Client also supports bulk import if you want to select both JSON files in one import operation.

## Verify before running

Open **Health — liveness**. Its URL is `{{baseUrl}}/health`. With the supplied environment active, the request must resolve to:

```text
http://127.0.0.1:3000/health
```

Send this request first; expect HTTP `200`. If your server uses another port, change only `baseUrl` in **Expense Tracker Local** to `http://127.0.0.1:<PORT>`.

The API prefix variable is `/api/v1`. Do not add a trailing slash to `baseUrl`.

## Recommended execution order

Run requests in order, or use the collection runner in order:

1. Health and OpenAPI checks.
2. Register test user, then Login.
3. Authenticated profile requests.
4. Create categories.
5. Create and query transactions.
6. Summary requests.
7. Negative and cross-user access tests.
8. Cleanup requests last.

Successful post-request scripts save tokens and IDs for later requests:

- `accessToken`: main test user's JWT.
- `otherAccessToken`: second test user's JWT.
- `expenseCategoryId` and `incomeCategoryId`: created categories.
- `transactionId`, `incomeTransactionId`, and `optionalTransactionId`: created transactions.

The test accounts are `thunder.tester@example.com` and `thunder.other@example.com`. The collection logs in after registration, so existing accounts can be reused. If a run is interrupted before cleanup, finish the remaining cleanup requests before starting another full run.

## Safety

- Run this collection only against a local development database or a disposable test database. It creates users and records; the final cleanup folder soft-deletes test transactions and categories.
- Do not put real credentials, production tokens, or other secrets in this shared environment file. Token variables are initially empty and are populated by successful authentication scripts.
- Cross-user requests intentionally authenticate as the second user while targeting the first user's resource IDs.
- Negative-test requests are supposed to receive error responses. A negative test passes when the response matches its assertions.

## Troubleshooting

- If the URL still shows `{{baseUrl}}`, **Expense Tracker Local** is not active or was not imported.
- If the URL resolves but the request cannot connect, confirm the server is running and that `baseUrl` uses the same host and port.
- If `localhost` works but `127.0.0.1` does not on your machine, change `baseUrl` to the loopback address that works.
- If an authenticated request returns `401`, run **Login** again and verify that `accessToken` was populated.
- If an ID-based request has an empty ID, run the corresponding create request first.

The API routes, validators, controllers, and `docs/openapi.yaml` remain the source of truth. These test files do not require backend or database changes.
