import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { app, registerUser } from './helpers.js';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const FORBIDDEN_SQL = /\b(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|DROP\s+TABLE|CREATE\s+TABLE|ALTER\s+TABLE|TRUNCATE)\b/i;

describe('Architecture boundaries', () => {
  it('backend source never contains direct SQL (only CALL through the single adapter)', () => {
    const files = walk('src').filter((f) => f.endsWith('.ts'));
    const offenders: { file: string; match: string }[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      // Strip comments so documentation mentioning rules is not flagged.
      const code = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      const match = code.match(FORBIDDEN_SQL);
      if (match) offenders.push({ file, match: match[0] });
    }
    expect(offenders).toEqual([]);
  });

  it('callProcedure is the only place pool.query is used', () => {
    const files = walk('src').filter((f) => f.endsWith('.ts'));
    const queryUsers = files.filter((f) => readFileSync(f, 'utf8').includes('pool.query'));
    expect(queryUsers).toEqual([path.join('src', 'config', 'database.ts')]);
  });

  it('no SELECT * exists in any SQL file', () => {
    const sqlFiles = walk('database').filter((f) => f.endsWith('.sql'));
    expect(sqlFiles.length).toBeGreaterThan(0);
    for (const file of sqlFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content, file).not.toMatch(/SELECT\s+\*/i);
    }
  });

  it('no DELETE FROM exists in any stored procedure', () => {
    const content = readFileSync('database/migrations/003_create_stored_procedures.sql', 'utf8');
    expect(content).not.toMatch(/DELETE\s+FROM/i);
  });

  it('health endpoint responds with the standard envelope', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { status: 'ok' } });
  });

  it('unauthenticated requests to protected endpoints return 401', async () => {
    for (const [method, url] of [
      ['get', '/api/v1/auth/me'],
      ['get', '/api/v1/categories'],
      ['get', '/api/v1/transactions'],
      ['get', '/api/v1/summary'],
    ] as const) {
      const res = await request(app)[method](url);
      expect(res.status, `${method} ${url}`).toBe(401);
      expect(res.body.success).toBe(false);
    }
  });

  it('unknown JWT is rejected', async () => {
    const res = await request(app).get('/api/v1/auth/me').set({ Authorization: 'Bearer not-a-token' });
    expect(res.status).toBe(401);
  });
});

// Keep import used (registerUser is exercised in other suites; avoids unused warning in strict builds).
void registerUser;
