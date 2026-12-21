// URL helpers for the role-separated test setup.
// TEST_DATABASE_URL is the superuser/owner connection to the dedicated *_test database; it is used
// only by tests/setup-db.ts. Role URLs are derived from it lazily (after .env.test is loaded).
import { URL } from 'node:url';

export function adminUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is required for tests (see .env.test.example)');
  return url;
}

export function migratorPassword(): string {
  return process.env.TEST_MIGRATOR_PASSWORD ?? 'test_migrator_pw';
}

export function runtimePassword(): string {
  return process.env.TEST_RUNTIME_PASSWORD ?? 'test_runtime_pw';
}

export function dbName(url: string): string {
  return new URL(url).pathname.replace(/^\//, '');
}

export function withRole(baseUrl: string, role: string, password: string): string {
  const u = new URL(baseUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

export function migratorUrl(): string {
  return withRole(adminUrl(), 'app_migrator', migratorPassword());
}

export function runtimeUrl(): string {
  return withRole(adminUrl(), 'app_runtime', runtimePassword());
}
