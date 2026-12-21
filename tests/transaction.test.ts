import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, auth, categoryId, registerUser } from './helpers.js';

async function createTx(
  token: string,
  payload: Record<string, unknown>,
  expectedStatus = 201,
) {
  const res = await request(app).post('/api/v1/transactions').set(auth(token)).send(payload);
  expect(res.status, JSON.stringify(res.body)).toBe(expectedStatus);
  return res;
}

describe('Transactions', () => {
  it('creates income and expense transactions with exact decimal amounts', async () => {
    const user = await registerUser();
    const salaryId = await categoryId(user.token, 'Salary', 'income');
    const foodId = await categoryId(user.token, 'Food', 'expense');

    const income = await createTx(user.token, {
      categoryId: salaryId,
      type: 'income',
      amount: 1000000,
      description: 'December salary',
      transactionDate: '2026-12-01',
    });
    expect(income.body.data).toMatchObject({
      categoryId: salaryId,
      categoryName: 'Salary',
      type: 'income',
      amount: '1000000.00',
      description: 'December salary',
      transactionDate: '2026-12-01',
    });

    const expense = await createTx(user.token, {
      categoryId: foodId,
      type: 'expense',
      amount: '25000.50',
      transactionDate: '2026-12-02',
    });
    expect(expense.body.data).toMatchObject({ amount: '25000.50', description: null });
  });

  it('defaults transactionDate to the database CURRENT_DATE when omitted', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const { pool } = await import('../src/config/database.js');
    const todayResult = await pool.query('SELECT CURRENT_DATE::text AS today');
    const res = await createTx(user.token, { categoryId: foodId, type: 'expense', amount: '1000' });
    expect(res.body.data.transactionDate).toBe(todayResult.rows[0].today);
  });

  it('rejects negative, zero, malformed and overly precise amounts', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');

    for (const amount of [-5000, 0, '0.00', -0.01]) {
      const res = await request(app)
        .post('/api/v1/transactions')
        .set(auth(user.token))
        .send({ categoryId: foodId, type: 'expense', amount, transactionDate: '2026-12-01' });
      expect(res.status, String(amount)).toBe(400);
    }
    const malformed = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: foodId, type: 'expense', amount: 'abc', transactionDate: '2026-12-01' });
    expect(malformed.status).toBe(400);
    const tooPrecise = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: foodId, type: 'expense', amount: '10.123', transactionDate: '2026-12-01' });
    expect(tooPrecise.status).toBe(400);
  });

  it('rejects an invalid category and a category type mismatch', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');

    const missing = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: '00000000-0000-0000-0000-000000000000', type: 'expense', amount: '1000', transactionDate: '2026-12-01' });
    expect(missing.status).toBe(404);

    const mismatch = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: foodId, type: 'income', amount: '1000', transactionDate: '2026-12-01' });
    expect(mismatch.status).toBe(400);

    const badType = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: foodId, type: 'transfer', amount: '1000', transactionDate: '2026-12-01' });
    expect(badType.status).toBe(400);
  });

  it('rejects creating a transaction with a soft-deleted category', async () => {
    const user = await registerUser();
    const created = await request(app).post('/api/v1/categories').set(auth(user.token)).send({ name: 'Temp', type: 'expense' });
    const tempId = created.body.data.id;
    await request(app).delete(`/api/v1/categories/${tempId}`).set(auth(user.token));

    const tx = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: tempId, type: 'expense', amount: '1000', transactionDate: '2026-12-01' });
    expect(tx.status).toBe(404);
  });

  it('rejects cross-user category and transaction access', async () => {
    const owner = await registerUser();
    const intruder = await registerUser();
    const ownerFood = await categoryId(owner.token, 'Food', 'expense');
    const intruderFood = await categoryId(intruder.token, 'Food', 'expense');

    // Intruder cannot use owner's category.
    const useOwnerCategory = await request(app)
      .post('/api/v1/transactions')
      .set(auth(intruder.token))
      .send({ categoryId: ownerFood, type: 'expense', amount: '1000', transactionDate: '2026-12-01' });
    expect(useOwnerCategory.status).toBe(404);

    const ownerTx = await createTx(owner.token, {
      categoryId: ownerFood,
      type: 'expense',
      amount: '1000',
      transactionDate: '2026-12-01',
    });
    const ownerTxId = ownerTx.body.data.id;

    const get = await request(app).get(`/api/v1/transactions/${ownerTxId}`).set(auth(intruder.token));
    expect(get.status).toBe(404);
    const patch = await request(app)
      .patch(`/api/v1/transactions/${ownerTxId}`)
      .set(auth(intruder.token))
      .send({ amount: '1' });
    expect(patch.status).toBe(404);
    const del = await request(app).delete(`/api/v1/transactions/${ownerTxId}`).set(auth(intruder.token));
    expect(del.status).toBe(404);

    // Intruder's list is independent.
    await createTx(intruder.token, { categoryId: intruderFood, type: 'expense', amount: '2000', transactionDate: '2026-12-01' });
    const list = await request(app).get('/api/v1/transactions').set(auth(intruder.token));
    expect(list.body.pagination.totalItems).toBe(1);
    expect(list.body.data[0].amount).toBe('2000.00');
  });

  it('filters by type, categoryId and date range', async () => {
    const user = await registerUser();
    const salaryId = await categoryId(user.token, 'Salary', 'income');
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const transportId = await categoryId(user.token, 'Transportation', 'expense');

    await createTx(user.token, { categoryId: salaryId, type: 'income', amount: '5000000', transactionDate: '2026-11-01' });
    await createTx(user.token, { categoryId: foodId, type: 'expense', amount: '20000', transactionDate: '2026-11-15' });
    await createTx(user.token, { categoryId: transportId, type: 'expense', amount: '15000', transactionDate: '2026-11-20' });
    await createTx(user.token, { categoryId: foodId, type: 'expense', amount: '30000', transactionDate: '2026-12-05' });

    const byType = await request(app).get('/api/v1/transactions?type=expense').set(auth(user.token));
    expect(byType.body.pagination.totalItems).toBe(3);
    expect(byType.body.data.every((t: { type: string }) => t.type === 'expense')).toBe(true);

    const byCategory = await request(app).get(`/api/v1/transactions?categoryId=${foodId}`).set(auth(user.token));
    expect(byCategory.body.pagination.totalItems).toBe(2);

    const byRange = await request(app)
      .get('/api/v1/transactions?startDate=2026-11-01&endDate=2026-11-30')
      .set(auth(user.token));
    expect(byRange.body.pagination.totalItems).toBe(3);

    const combined = await request(app)
      .get(`/api/v1/transactions?type=expense&categoryId=${foodId}&startDate=2026-11-01&endDate=2026-11-30`)
      .set(auth(user.token));
    expect(combined.body.pagination.totalItems).toBe(1);
    expect(combined.body.data[0].amount).toBe('20000.00');

    const badRange = await request(app)
      .get('/api/v1/transactions?startDate=2026-12-31&endDate=2026-01-01')
      .set(auth(user.token));
    expect(badRange.status).toBe(400);
  });

  it('paginates results and validates pagination parameters', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    for (let day = 1; day <= 5; day += 1) {
      await createTx(user.token, {
        categoryId: foodId,
        type: 'expense',
        amount: String(day * 1000),
        transactionDate: `2026-12-0${day}`,
      });
    }

    const page1 = await request(app).get('/api/v1/transactions?page=1&limit=2&sort=date_asc').set(auth(user.token));
    expect(page1.body.pagination).toEqual({ page: 1, limit: 2, totalItems: 5, totalPages: 3 });
    expect(page1.body.data.map((t: { amount: string }) => t.amount)).toEqual(['1000.00', '2000.00']);

    const page3 = await request(app).get('/api/v1/transactions?page=3&limit=2&sort=date_asc').set(auth(user.token));
    expect(page3.body.data).toHaveLength(1);
    expect(page3.body.data[0].amount).toBe('5000.00');

    const emptyPage = await request(app).get('/api/v1/transactions?page=9&limit=2').set(auth(user.token));
    expect(emptyPage.status).toBe(200);
    expect(emptyPage.body.data).toEqual([]);
    expect(emptyPage.body.pagination.totalItems).toBe(5);

    const badPage = await request(app).get('/api/v1/transactions?page=0').set(auth(user.token));
    expect(badPage.status).toBe(400);
    const badLimit = await request(app).get('/api/v1/transactions?limit=101').set(auth(user.token));
    expect(badLimit.status).toBe(400);
    const badSort = await request(app).get('/api/v1/transactions?sort=password').set(auth(user.token));
    expect(badSort.status).toBe(400);
    const badDate = await request(app).get('/api/v1/transactions?startDate=2026-02-31').set(auth(user.token));
    expect(badDate.status).toBe(400);
  });

  it('sorts by date and amount in both directions', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    await createTx(user.token, { categoryId: foodId, type: 'expense', amount: '300', transactionDate: '2026-12-01' });
    await createTx(user.token, { categoryId: foodId, type: 'expense', amount: '100', transactionDate: '2026-12-03' });
    await createTx(user.token, { categoryId: foodId, type: 'expense', amount: '200', transactionDate: '2026-12-02' });

    const desc = await request(app).get('/api/v1/transactions?sort=date_desc').set(auth(user.token));
    expect(desc.body.data.map((t: { amount: string }) => t.amount)).toEqual(['100.00', '200.00', '300.00']);

    const asc = await request(app).get('/api/v1/transactions?sort=date_asc').set(auth(user.token));
    expect(asc.body.data.map((t: { amount: string }) => t.amount)).toEqual(['300.00', '200.00', '100.00']);

    const amountDesc = await request(app).get('/api/v1/transactions?sort=amount_desc').set(auth(user.token));
    expect(amountDesc.body.data.map((t: { amount: string }) => t.amount)).toEqual(['300.00', '200.00', '100.00']);

    const amountAsc = await request(app).get('/api/v1/transactions?sort=amount_asc').set(auth(user.token));
    expect(amountAsc.body.data.map((t: { amount: string }) => t.amount)).toEqual(['100.00', '200.00', '300.00']);
  });

  it('updates a transaction partially, including clearing description', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const salaryId = await categoryId(user.token, 'Salary', 'income');

    const created = await createTx(user.token, {
      categoryId: foodId,
      type: 'expense',
      amount: '10000',
      description: 'Lunch',
      transactionDate: '2026-12-01',
    });
    const id = created.body.data.id;

    const updated = await request(app)
      .patch(`/api/v1/transactions/${id}`)
      .set(auth(user.token))
      .send({ amount: '12500.75', description: null });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({
      amount: '12500.75',
      description: null,
      categoryId: foodId,
      transactionDate: '2026-12-01',
    });

    const retyped = await request(app)
      .patch(`/api/v1/transactions/${id}`)
      .set(auth(user.token))
      .send({ categoryId: salaryId, type: 'income' });
    expect(retyped.status).toBe(200);
    expect(retyped.body.data).toMatchObject({ categoryId: salaryId, type: 'income', categoryName: 'Salary' });

    const mismatch = await request(app).patch(`/api/v1/transactions/${id}`).set(auth(user.token)).send({ type: 'expense' });
    expect(mismatch.status).toBe(400);

    const empty = await request(app).patch(`/api/v1/transactions/${id}`).set(auth(user.token)).send({});
    expect(empty.status).toBe(400);

    const missing = await request(app)
      .patch('/api/v1/transactions/00000000-0000-0000-0000-000000000000')
      .set(auth(user.token))
      .send({ amount: '1' });
    expect(missing.status).toBe(404);
  });

  it('soft-deletes a transaction and hides it from reads and lists', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const created = await createTx(user.token, {
      categoryId: foodId,
      type: 'expense',
      amount: '10000',
      transactionDate: '2026-12-01',
    });
    const id = created.body.data.id;

    const del = await request(app).delete(`/api/v1/transactions/${id}`).set(auth(user.token));
    expect(del.status).toBe(200);

    const get = await request(app).get(`/api/v1/transactions/${id}`).set(auth(user.token));
    expect(get.status).toBe(404);

    const list = await request(app).get('/api/v1/transactions').set(auth(user.token));
    expect(list.body.data).toEqual([]);
    expect(list.body.pagination.totalItems).toBe(0);

    const secondDelete = await request(app).delete(`/api/v1/transactions/${id}`).set(auth(user.token));
    expect(secondDelete.status).toBe(404);

    const patchDeleted = await request(app).patch(`/api/v1/transactions/${id}`).set(auth(user.token)).send({ amount: '1' });
    expect(patchDeleted.status).toBe(404);
  });

  it('rejects invalid transaction ids', async () => {
    const user = await registerUser();
    const res = await request(app).get('/api/v1/transactions/123').set(auth(user.token));
    expect(res.status).toBe(400);
  });
});
