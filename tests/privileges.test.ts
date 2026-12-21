import { describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app, auth, categoryId, registerUser } from './helpers.js';

// These tests connect as the same restricted runtime role the app uses (DATABASE_URL in tests).
// They prove the CALL-only architecture is enforced by PostgreSQL privileges, not only by code.
const runtimeUrl = process.env.DATABASE_URL!;

describe('Database privilege boundary (runtime role)', () => {
  it('app role is a restricted non-superuser role', async () => {
    const client = new pg.Client({ connectionString: runtimeUrl });
    await client.connect();
    const { rows } = await client.query(
      'SELECT current_user AS role, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user',
    );
    await client.end();
    expect(rows[0].role).toBe('app_runtime');
    expect(rows[0].rolsuper).toBe(false);
    expect(rows[0].rolbypassrls).toBe(false);
  });

  it('direct SELECT / INSERT / UPDATE / DELETE on application tables fail with 42501', async () => {
    const client = new pg.Client({ connectionString: runtimeUrl });
    await client.connect();
    const statements = [
      'SELECT id, name, email FROM users',
      'SELECT id, amount FROM transactions',
      "INSERT INTO users (name, email, password_hash) VALUES ('x', 'x@x.local', 'h')",
      "UPDATE transactions SET amount = 1 WHERE id = '00000000-0000-0000-0000-000000000000'",
      "DELETE FROM categories WHERE id = '00000000-0000-0000-0000-000000000000'",
    ];
    for (const statement of statements) {
      await expect(client.query(statement), statement).rejects.toMatchObject({ code: '42501' });
    }
    await client.end();
  });

  it('runtime role has no table privileges, no schema CREATE, and cannot truncate', async () => {
    const client = new pg.Client({ connectionString: runtimeUrl });
    await client.connect();
    const { rows } = await client.query(
      `SELECT has_table_privilege(current_user, 'public.users', 'SELECT') AS users_select,
              has_table_privilege(current_user, 'public.transactions', 'INSERT') AS tx_insert,
              has_schema_privilege(current_user, 'public', 'CREATE') AS schema_create,
              has_schema_privilege(current_user, 'public', 'USAGE') AS schema_usage`,
    );
    await client.end();
    expect(rows[0]).toEqual({ users_select: false, tx_insert: false, schema_create: false, schema_usage: true });
  });

  it('PUBLIC cannot execute any application procedure; runtime can execute all of them', async () => {
    const client = new pg.Client({ connectionString: runtimeUrl });
    await client.connect();
    const { rows } = await client.query(
      `SELECT p.oid::regprocedure::text AS signature,
              has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec,
              has_function_privilege('app_runtime', p.oid, 'EXECUTE') AS runtime_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prokind = 'p'`,
    );
    await client.end();
    expect(rows.length).toBe(17);
    for (const row of rows) {
      expect(row.public_exec, `PUBLIC execute on ${row.signature}`).toBe(false);
      expect(row.runtime_exec, `app_runtime execute on ${row.signature}`).toBe(true);
    }
  });

  it('procedures are SECURITY DEFINER owned by app_owner with a fixed search_path', async () => {
    const client = new pg.Client({ connectionString: runtimeUrl });
    await client.connect();
    const { rows } = await client.query(
      `SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prokind = 'p'`,
    );
    await client.end();
    for (const row of rows) {
      expect(row.owner, row.proname).toBe('app_owner');
      expect(row.prosecdef, row.proname).toBe(true);
      expect(row.proconfig, row.proname).toContain('search_path=pg_catalog, public');
    }
  });

  it('the API works end to end as the restricted runtime role', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const created = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: foodId, type: 'expense', amount: '12345.67', transactionDate: '2026-12-01' });
    expect(created.status).toBe(201);
    const list = await request(app).get('/api/v1/transactions').set(auth(user.token));
    expect(list.status).toBe(200);
    expect(list.body.pagination.totalItems).toBe(1);
  });
});
