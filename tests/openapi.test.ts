import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import request from 'supertest';
import { app, auth, categoryId, registerUser } from './helpers.js';

interface Operation {
  security?: unknown[];
  responses?: Record<string, { content?: Record<string, { schema?: unknown }> }>;
  requestBody?: unknown;
  tags?: string[];
}

const spec = yaml.load(readFileSync('docs/openapi.yaml', 'utf8')) as {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, { properties?: Record<string, unknown> }> };
};

const EXPECTED_OPERATIONS: [string, string][] = [
  ['/health', 'get'],
  ['/health/ready', 'get'],
  ['/api/v1/docs', 'get'],
  ['/api/v1/openapi.json', 'get'],
  ['/api/v1/auth/register', 'post'],
  ['/api/v1/auth/login', 'post'],
  ['/api/v1/auth/me', 'get'],
  ['/api/v1/auth/me', 'patch'],
  ['/api/v1/categories', 'get'],
  ['/api/v1/categories', 'post'],
  ['/api/v1/categories/{id}', 'get'],
  ['/api/v1/categories/{id}', 'patch'],
  ['/api/v1/categories/{id}', 'delete'],
  ['/api/v1/transactions', 'get'],
  ['/api/v1/transactions', 'post'],
  ['/api/v1/transactions/{id}', 'get'],
  ['/api/v1/transactions/{id}', 'patch'],
  ['/api/v1/transactions/{id}', 'delete'],
  ['/api/v1/summary', 'get'],
  ['/api/v1/summary/monthly', 'get'],
];

const CREATE_OPERATIONS = new Set(['post /api/v1/auth/register', 'post /api/v1/categories', 'post /api/v1/transactions']);
const PUBLIC_OPERATIONS = new Set([
  '/health',
  '/health/ready',
  '/api/v1/docs',
  '/api/v1/openapi.json',
  '/api/v1/auth/register',
  '/api/v1/auth/login',
]);

describe('OpenAPI documentation', () => {
  it('documents every endpoint with responses', () => {
    for (const [path, method] of EXPECTED_OPERATIONS) {
      const operation = spec.paths[path]?.[method];
      expect(operation, `${method.toUpperCase()} ${path}`).toBeDefined();
      expect(Object.keys(operation?.responses ?? {}).length, `${method.toUpperCase()} ${path}`).toBeGreaterThan(0);
    }
  });

  it('marks only public endpoints as unauthenticated', () => {
    for (const [path, method] of EXPECTED_OPERATIONS) {
      const operation = spec.paths[path]?.[method];
      if (PUBLIC_OPERATIONS.has(path)) {
        expect(operation?.security, `${method} ${path}`).toEqual([]);
      } else {
        expect(operation?.security, `${method} ${path}`).not.toEqual([]);
      }
    }
  });

  it('documents a 500 error response on every application endpoint', () => {
    for (const [path, method] of EXPECTED_OPERATIONS) {
      if (!path.startsWith('/api/v1/') || path === '/api/v1/docs' || path === '/api/v1/openapi.json') continue;
      const responses = spec.paths[path][method]?.responses ?? {};
      expect(responses['500'], `${method.toUpperCase()} ${path}`).toBeDefined();
    }
  });

  it('uses 201 for create operations and 200 for the rest', () => {
    for (const [path, method] of EXPECTED_OPERATIONS) {
      const responses = spec.paths[path][method]?.responses ?? {};
      const key = `${method} ${path}`;
      if (CREATE_OPERATIONS.has(key)) {
        expect(responses['201'], key).toBeDefined();
      } else {
        expect(responses['200'], key).toBeDefined();
      }
    }
  });

  it('error envelope schema matches the actual error response body', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(Object.keys(res.body).sort()).toEqual(Object.keys(spec.components.schemas.ErrorResponse.properties ?? {}).sort());
  });

  it('success payload schemas match live API responses', async () => {
    const user = await registerUser();

    const me = await request(app).get('/api/v1/auth/me').set(auth(user.token));
    expect(Object.keys(me.body.data).sort()).toEqual(Object.keys(spec.components.schemas.User.properties ?? {}).sort());

    const foodId = await categoryId(user.token, 'Food', 'expense');
    const category = await request(app).get(`/api/v1/categories/${foodId}`).set(auth(user.token));
    expect(Object.keys(category.body.data).sort()).toEqual(Object.keys(spec.components.schemas.Category.properties ?? {}).sort());

    const tx = await request(app)
      .post('/api/v1/transactions')
      .set(auth(user.token))
      .send({ categoryId: foodId, type: 'expense', amount: '1000', transactionDate: '2026-12-01' });
    expect(tx.status).toBe(201);
    expect(Object.keys(tx.body.data).sort()).toEqual(Object.keys(spec.components.schemas.Transaction.properties ?? {}).sort());

    const summary = await request(app).get('/api/v1/summary').set(auth(user.token));
    expect(Object.keys(summary.body.data).sort()).toEqual(Object.keys(spec.components.schemas.FinancialSummary.properties ?? {}).sort());

    const list = await request(app).get('/api/v1/transactions').set(auth(user.token));
    expect(Object.keys(list.body.pagination).sort()).toEqual(Object.keys(spec.components.schemas.Pagination.properties ?? {}).sort());
  });
});
