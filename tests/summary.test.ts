import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, auth, categoryId, registerUser } from './helpers.js';

async function addTx(token: string, categoryIdValue: string, type: 'income' | 'expense', amount: string, date: string) {
  const res = await request(app)
    .post('/api/v1/transactions')
    .set(auth(token))
    .send({ categoryId: categoryIdValue, type, amount, transactionDate: date });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.id as string;
}

describe('Financial summary', () => {
  it('returns zeros for a new user with no transactions', async () => {
    const user = await registerUser();
    const res = await request(app).get('/api/v1/summary').set(auth(user.token));
    expect(res.status).toBe(200);
    const now = new Date();
    expect(res.body.data).toEqual({
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      totalIncome: '0.00',
      totalExpense: '0.00',
      balance: '0.00',
    });
  });

  it('computes income, expense and balance for the current month from the database totals', async () => {
    const user = await registerUser();
    const salaryId = await categoryId(user.token, 'Salary', 'income');
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    await addTx(user.token, salaryId, 'income', '1000000.00', `${month}-01`);
    await addTx(user.token, foodId, 'expense', '250000.50', `${month}-02`);
    await addTx(user.token, foodId, 'expense', '50000.25', `${month}-03`);

    const res = await request(app).get('/api/v1/summary').set(auth(user.token));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      totalIncome: '1000000.00',
      totalExpense: '300000.75',
      balance: '699999.25',
    });
  });

  it('excludes soft-deleted transactions', async () => {
    const user = await registerUser();
    const salaryId = await categoryId(user.token, 'Salary', 'income');
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    await addTx(user.token, salaryId, 'income', '500000', `${month}-01`);
    const expenseId = await addTx(user.token, foodId, 'expense', '100000', `${month}-02`);

    const before = await request(app).get('/api/v1/summary').set(auth(user.token));
    expect(before.body.data.balance).toBe('400000.00');

    await request(app).delete(`/api/v1/transactions/${expenseId}`).set(auth(user.token));

    const after = await request(app).get('/api/v1/summary').set(auth(user.token));
    expect(after.body.data).toEqual({
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      totalIncome: '500000.00',
      totalExpense: '0.00',
      balance: '500000.00',
    });
  });

  it('computes a selected month independently and ignores other months', async () => {
    const user = await registerUser();
    const salaryId = await categoryId(user.token, 'Salary', 'income');
    const foodId = await categoryId(user.token, 'Food', 'expense');

    await addTx(user.token, salaryId, 'income', '7500000', '2026-01-05');
    await addTx(user.token, foodId, 'expense', '125000.50', '2026-01-20');
    await addTx(user.token, salaryId, 'income', '8000000', '2026-02-05');

    const jan = await request(app).get('/api/v1/summary/monthly?year=2026&month=1').set(auth(user.token));
    expect(jan.status).toBe(200);
    expect(jan.body.data).toEqual({
      year: 2026,
      month: 1,
      totalIncome: '7500000.00',
      totalExpense: '125000.50',
      balance: '7374999.50',
    });

    const feb = await request(app).get('/api/v1/summary/monthly?year=2026&month=2').set(auth(user.token));
    expect(feb.body.data).toMatchObject({ totalIncome: '8000000.00', totalExpense: '0.00', balance: '8000000.00' });

    const empty = await request(app).get('/api/v1/summary/monthly?year=2026&month=3').set(auth(user.token));
    expect(empty.status).toBe(200);
    expect(empty.body.data).toMatchObject({ totalIncome: '0.00', totalExpense: '0.00', balance: '0.00' });
  });

  it('validates month and year parameters', async () => {
    const user = await registerUser();
    for (const query of [
      'year=2026&month=13',
      'year=2026&month=0',
      'year=1899&month=5',
      'year=2101&month=5',
      'year=2026',
      'month=5',
      'year=abc&month=5',
    ]) {
      const res = await request(app).get(`/api/v1/summary/monthly?${query}`).set(auth(user.token));
      expect(res.status, query).toBe(400);
    }
  });

  it('keeps summaries isolated per user', async () => {
    const alice = await registerUser();
    const bob = await registerUser();
    const salaryId = await categoryId(alice.token, 'Salary', 'income');
    await addTx(alice.token, salaryId, 'income', '999999', '2026-01-01');

    const bobJan = await request(app).get('/api/v1/summary/monthly?year=2026&month=1').set(auth(bob.token));
    expect(bobJan.body.data).toMatchObject({ totalIncome: '0.00', totalExpense: '0.00', balance: '0.00' });
  });
});
