// Runs per test file before test modules import the app: points the app at the test database.
import { existsSync } from 'node:fs';

if (!process.env.TEST_DATABASE_URL && existsSync('.env.test')) {
  process.loadEnvFile('.env.test');
}

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL is required for tests (see .env.test.example)');

// Force the test database over any .env configuration.
process.env.DATABASE_URL = url;
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.BCRYPT_SALT_ROUNDS = '4';
process.env.NODE_ENV = 'test';
