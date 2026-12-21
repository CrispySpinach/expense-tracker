import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, auth, registerUser, uniqueEmail } from './helpers.js';

describe('Authentication', () => {
  it('registers a user and returns a token and profile without password_hash', async () => {
    const email = uniqueEmail('reg');
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'Rina',
      email,
      password: 'Password123',
    });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTypeOf('string');
    expect(res.body.data.user).toMatchObject({ name: 'Rina', email: email.toLowerCase() });
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data.user).not.toHaveProperty('password');
    expect(JSON.stringify(res.body)).not.toContain('$2b$');
  });

  it('creates the 11 default categories for a new user', async () => {
    const user = await registerUser();
    const res = await request(app).get('/api/v1/categories').set(auth(user.token));
    expect(res.status).toBe(200);
    const incomes = res.body.data.filter((c: { type: string }) => c.type === 'income').map((c: { name: string }) => c.name).sort();
    const expenses = res.body.data.filter((c: { type: string }) => c.type === 'expense').map((c: { name: string }) => c.name).sort();
    expect(incomes).toEqual(['Bonus', 'Freelance', 'Investment', 'Salary']);
    expect(expenses).toEqual(['Education', 'Entertainment', 'Food', 'Healthcare', 'Shopping', 'Transportation', 'Utilities']);
  });

  it('rejects duplicate email case-insensitively', async () => {
    const email = uniqueEmail('dup');
    const first = await request(app).post('/api/v1/auth/register').send({ name: 'A', email, password: 'Password123' });
    const second = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'B', email: email.toUpperCase(), password: 'Password123' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(second.body.success).toBe(false);
    expect(second.body.message).toMatch(/already registered/i);
  });

  it('rejects invalid email', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'A', email: 'not-an-email', password: 'Password123' });
    expect(res.status).toBe(400);
    expect(res.body.errors.length).toBeGreaterThan(0);
  });

  it('rejects weak or invalid passwords', async () => {
    for (const password of ['short1', 'onlyletters', '12345678', 'a'.repeat(73)]) {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ name: 'A', email: uniqueEmail('weak'), password });
      expect(res.status, password).toBe(400);
    }
  });

  it('logs in with valid credentials and rejects wrong ones', async () => {
    const email = uniqueEmail('login');
    await request(app).post('/api/v1/auth/register').send({ name: 'Login', email, password: 'Password123' });

    const ok = await request(app).post('/api/v1/auth/login').send({ email: email.toUpperCase(), password: 'Password123' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.token).toBeTypeOf('string');

    const wrong = await request(app).post('/api/v1/auth/login').send({ email, password: 'WrongPassword1' });
    expect(wrong.status).toBe(401);

    const unknown = await request(app).post('/api/v1/auth/login').send({ email: uniqueEmail('nope'), password: 'Password123' });
    expect(unknown.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it('GET /auth/me returns the authenticated user and ignores any body user_id', async () => {
    const user = await registerUser();
    const res = await request(app).get('/api/v1/auth/me').set(auth(user.token)).send({ user_id: '00000000-0000-0000-0000-000000000000' });
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(user.id);
    expect(res.body.data.email).toBe(user.email.toLowerCase());
  });

  it('PATCH /auth/me updates name and email and rejects an email owned by another user', async () => {
    const user = await registerUser();
    const other = await registerUser();

    const ok = await request(app).patch('/api/v1/auth/me').set(auth(user.token)).send({ name: 'Renamed' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.name).toBe('Renamed');
    expect(ok.body.data.email).toBe(user.email.toLowerCase());

    const conflict = await request(app).patch('/api/v1/auth/me').set(auth(user.token)).send({ email: other.email });
    expect(conflict.status).toBe(409);

    const empty = await request(app).patch('/api/v1/auth/me').set(auth(user.token)).send({});
    expect(empty.status).toBe(400);
  });
});
