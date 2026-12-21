import { describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { app, auth, categoryId, registerUser } from './helpers.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Reproduces the category soft-delete vs transaction-create interleaving deterministically with
// two connections. Before the fix, sp_create_transaction read the category without a lock, so a
// concurrent delete could commit between the validation read and the INSERT.
describe('Concurrency: category soft-delete vs transaction create', () => {
  it('a transaction create waiting on a concurrent category soft-delete fails with 404 (TX003)', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const runtimeUrl = process.env.DATABASE_URL!;

    const deleter = new pg.Client({ connectionString: runtimeUrl });
    const creator = new pg.Client({ connectionString: runtimeUrl });
    await deleter.connect();
    await creator.connect();

    try {
      // 1. Deleter starts a transaction and takes the category row lock (FOR UPDATE), then soft deletes.
      await deleter.query('BEGIN');
      await deleter.query('CALL sp_delete_category($1, $2, NULL)', [user.id, foodId]);

      // 2. Creator starts while the delete is uncommitted: with FOR SHARE it blocks on the lock.
      const creatorCall = creator
        .query('CALL sp_create_transaction($1, $2, $3, $4, $5, $6, $7)', [
          user.id, foodId, 'expense', '1000', null, '2026-12-01', null,
        ])
        .then(() => undefined)
        .catch((err) => err as { code?: string });

      await sleep(300); // let the creator reach the lock and block
      await deleter.query('COMMIT');

      const creatorError = await creatorCall;
      expect(creatorError?.code).toBe('TX003');

      // Confirm: no active transaction references the deleted category.
      const check = await request(app).get('/api/v1/transactions').set(auth(user.token));
      expect(check.status).toBe(200);
      expect(check.body.pagination.totalItems).toBe(0);
    } finally {
      await deleter.end();
      await creator.end();
    }
  });

  it('a category delete racing a transaction create rejects with CATEGORY_IN_USE (TX005) after the create commits', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const runtimeUrl = process.env.DATABASE_URL!;

    const creator = new pg.Client({ connectionString: runtimeUrl });
    const deleter = new pg.Client({ connectionString: runtimeUrl });
    await creator.connect();
    await deleter.connect();

    try {
      // 1. Creator creates the transaction in an open transaction: holds FOR SHARE on the category.
      await creator.query('BEGIN');
      await creator.query('CALL sp_create_transaction($1, $2, $3, $4, $5, $6, $7)', [
        user.id, foodId, 'expense', '1000', null, '2026-12-01', null,
      ]);

      // 2. Deleter asks to delete the category: blocks on the creator's FOR SHARE lock.
      const deleteCall = deleter
        .query('CALL sp_delete_category($1, $2, NULL)', [user.id, foodId])
        .then(() => undefined)
        .catch((err) => err as { code?: string });

      await sleep(300);
      await creator.query('COMMIT');

      const deleteError = await deleteCall;
      expect(deleteError?.code).toBe('TX005');

      const detail = await request(app).get(`/api/v1/categories/${foodId}`).set(auth(user.token));
      expect(detail.status).toBe(200);
    } finally {
      await creator.end();
      await deleter.end();
    }
  });
});
