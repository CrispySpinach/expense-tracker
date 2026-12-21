import request from 'supertest';
import { createApp } from '../src/app.js';

export const app = createApp();

export interface TestUser {
  id: string;
  token: string;
  email: string;
  password: string;
}

let counter = 0;

export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  return `${prefix}.${Date.now()}.${counter}.${Math.random().toString(36).slice(2, 8)}@test.local`;
}

export async function registerUser(
  overrides: Partial<{ name: string; email: string; password: string }> = {},
): Promise<TestUser> {
  const email = overrides.email ?? uniqueEmail();
  const password = overrides.password ?? 'Password123';
  const name = overrides.name ?? 'Test User';

  const res = await request(app).post('/api/v1/auth/register').send({ name, email, password });
  if (res.status !== 201) {
    throw new Error(`registerUser failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { id: res.body.data.user.id, token: res.body.data.token, email, password };
}

export function auth(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

export async function categoryId(token: string, name: string, type: 'income' | 'expense'): Promise<string> {
  const res = await request(app).get('/api/v1/categories').set(auth(token));
  const match = res.body.data.find((c: { name: string; type: string }) => c.name === name && c.type === type);
  if (!match) throw new Error(`category ${type}/${name} not found`);
  return match.id;
}
