// Runs once before the suite: rebuilds the dedicated test database from database/init.sql.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export default function setup() {
  if (!process.env.TEST_DATABASE_URL && existsSync('.env.test')) {
    process.loadEnvFile('.env.test');
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL is required for tests (copy .env.test.example to .env.test and set it)');
  }

  const psql = (args: string[]) => execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', ...args], { stdio: 'inherit' });

  psql(['-c', 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;']);
  psql(['-f', 'database/init.sql']);
}
