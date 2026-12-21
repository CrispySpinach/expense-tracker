import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, auth, categoryId, registerUser } from './helpers.js';

describe('Categories', () => {
  it('creates, lists, gets, updates and soft-deletes a category', async () => {
    const user = await registerUser();

    const created = await request(app).post('/api/v1/categories').set(auth(user.token)).send({ name: 'Groceries', type: 'expense' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ name: 'Groceries', type: 'expense' });
    const id = created.body.data.id;

    const list = await request(app).get('/api/v1/categories').set(auth(user.token));
    expect(list.body.data.some((c: { id: string }) => c.id === id)).toBe(true);

    const detail = await request(app).get(`/api/v1/categories/${id}`).set(auth(user.token));
    expect(detail.status).toBe(200);
    expect(detail.body.data.name).toBe('Groceries');

    const updated = await request(app).patch(`/api/v1/categories/${id}`).set(auth(user.token)).send({ name: 'Daily Food' });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ name: 'Daily Food', type: 'expense' });

    const deleted = await request(app).delete(`/api/v1/categories/${id}`).set(auth(user.token));
    expect(deleted.status).toBe(200);
    expect(deleted.body.data).toMatchObject({ id, deletedAt: expect.any(String) });

    const afterDelete = await request(app).get(`/api/v1/categories/${id}`).set(auth(user.token));
    expect(afterDelete.status).toBe(404);

    const listAfter = await request(app).get('/api/v1/categories').set(auth(user.token));
    expect(listAfter.body.data.some((c: { id: string }) => c.id === id)).toBe(false);
  });

  it('rejects duplicate names for the same user and type, allows same name for the other type', async () => {
    const user = await registerUser();
    const dup = await request(app).post('/api/v1/categories').set(auth(user.token)).send({ name: 'food', type: 'expense' });
    expect(dup.status).toBe(409);

    const otherType = await request(app).post('/api/v1/categories').set(auth(user.token)).send({ name: 'Food', type: 'income' });
    expect(otherType.status).toBe(201);
  });

  it('rejects invalid type and empty name', async () => {
    const user = await registerUser();
    const badType = await request(app).post('/api/v1/categories').set(auth(user.token)).send({ name: 'X', type: 'transfer' });
    expect(badType.status).toBe(400);
    const emptyName = await request(app).post('/api/v1/categories').set(auth(user.token)).send({ name: '   ', type: 'expense' });
    expect(emptyName.status).toBe(400);
  });

  it('rejects invalid or unknown category ids', async () => {
    const user = await registerUser();
    const invalid = await request(app).get('/api/v1/categories/not-a-uuid').set(auth(user.token));
    expect(invalid.status).toBe(400);
    const missing = await request(app).get('/api/v1/categories/00000000-0000-0000-0000-000000000000').set(auth(user.token));
    expect(missing.status).toBe(404);
  });

  it('prevents cross-user access to categories', async () => {
    const owner = await registerUser();
    const intruder = await registerUser();
    const foodId = await categoryId(owner.token, 'Food', 'expense');

    const get = await request(app).get(`/api/v1/categories/${foodId}`).set(auth(intruder.token));
    expect(get.status).toBe(404);

    const patch = await request(app).patch(`/api/v1/categories/${foodId}`).set(auth(intruder.token)).send({ name: 'Hacked' });
    expect(patch.status).toBe(404);

    const del = await request(app).delete(`/api/v1/categories/${foodId}`).set(auth(intruder.token));
    expect(del.status).toBe(404);

    const stillThere = await request(app).get(`/api/v1/categories/${foodId}`).set(auth(owner.token));
    expect(stillThere.status).toBe(200);
    expect(stillThere.body.data.name).toBe('Food');
  });

  it('rejects deleting a category that is still referenced by an active transaction', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');

    const tx = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: foodId, type: 'expense', amount: '10000', transactionDate: '2026-12-01' });
    expect(tx.status).toBe(201);

    const blocked = await request(app).delete(`/api/v1/categories/${foodId}`).set(auth(user.token));
    expect(blocked.status).toBe(409);

    // Soft-deleting the transaction releases the category (soft delete only, no physical delete).
    const delTx = await request(app).delete(`/api/v1/transactions/${tx.body.data.id}`).set(auth(user.token));
    expect(delTx.status).toBe(200);

    const nowAllowed = await request(app).delete(`/api/v1/categories/${foodId}`).set(auth(user.token));
    expect(nowAllowed.status).toBe(200);
  });

  it('rejects type change while transactions reference the category', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: foodId, type: 'expense', amount: '5000', transactionDate: '2026-12-01' });

    const change = await request(app).patch(`/api/v1/categories/${foodId}`).set(auth(user.token)).send({ type: 'income' });
    expect(change.status).toBe(409);

    // Renaming while referenced is fine.
    const rename = await request(app).patch(`/api/v1/categories/${foodId}`).set(auth(user.token)).send({ name: 'Meals' });
    expect(rename.status).toBe(200);
  });

  it('rejects renaming to a duplicate name', async () => {
    const user = await registerUser();
    const foodId = await categoryId(user.token, 'Food', 'expense');
    const rename = await request(app).patch(`/api/v1/categories/${foodId}`).set(auth(user.token)).send({ name: 'Shopping' });
    expect(rename.status).toBe(409);
  });
});
