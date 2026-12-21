// Runs per test file before test modules import the app: points the app at the test database
// using the restricted runtime role.
import { existsSync } from 'node:fs';
import { runtimeUrl } from './db-urls.js';

if (!process.env.TEST_DATABASE_URL && existsSync('.env.test')) {
  process.loadEnvFile('.env.test');
}

if (!process.env.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL is required for tests (see .env.test.example)');
}

// Force the test database + restricted runtime role over any .env configuration.
process.env.DATABASE_URL = runtimeUrl();
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.BCRYPT_SALT_ROUNDS = '4';
process.env.NODE_ENV = 'test';
