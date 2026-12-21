import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';

const spec = yaml.load(readFileSync('docs/openapi.yaml', 'utf8')) as {
  paths: Record<string, Record<string, { security?: unknown; responses?: Record<string, unknown> }>>;
};

const EXPECTED_OPERATIONS: [string, string][] = [
  ['/health', 'get'],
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

describe('OpenAPI documentation', () => {
  it('documents every endpoint with responses', () => {
    for (const [path, method] of EXPECTED_OPERATIONS) {
      const operation = spec.paths[path]?.[method];
      expect(operation, `${method.toUpperCase()} ${path}`).toBeDefined();
      expect(Object.keys(operation?.responses ?? {}).length, `${method.toUpperCase()} ${path}`).toBeGreaterThan(0);
    }
  });

  it('marks only registration and login as unauthenticated', () => {
    for (const [path, method] of EXPECTED_OPERATIONS) {
      const operation = spec.paths[path]?.[method];
      const isPublic = path === '/health' || path === '/api/v1/auth/register' || path === '/api/v1/auth/login';
      if (isPublic) {
        expect(operation?.security, `${method} ${path}`).toEqual([]);
      } else {
        expect(operation?.security, `${method} ${path}`).not.toEqual([]);
      }
    }
  });
});
