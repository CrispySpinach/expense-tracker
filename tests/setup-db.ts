// Global setup: rebuilds the dedicated test database from database/init.sql with the
// role-separated model (roles created once per cluster, migrations run as app_migrator,
// tests run the app as app_runtime).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import pg from 'pg';
import { adminUrl, dbName, migratorUrl, migratorPassword, runtimePassword } from './db-urls.js';

function psql(url: string, args: string[]) {
  execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', ...args], { stdio: 'inherit' });
}

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export default async function setup() {
  if (!process.env.TEST_DATABASE_URL && existsSync('.env.test')) {
    process.loadEnvFile('.env.test');
  }
  const testUrl = adminUrl();

  // Refuse to destroy anything that is not clearly a dedicated test database.
  if (!dbName(testUrl).endsWith('_test')) {
    throw new Error(`Refusing to reset database "${dbName(testUrl)}": TEST_DATABASE_URL must point to a *_test database`);
  }
  if (process.env.DATABASE_URL && dbName(process.env.DATABASE_URL) === dbName(testUrl)) {
    throw new Error('Refusing to reset: TEST_DATABASE_URL and DATABASE_URL point to the same database');
  }

  // 1. Cluster-wide roles (idempotent) + passwords, using the admin test connection.
  psql(testUrl, [
    '-c', `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN CREATE ROLE app_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_migrator') THEN CREATE ROLE app_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN CREATE ROLE app_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE; END IF;
    END $$;`,
    '-c', `ALTER ROLE app_migrator WITH LOGIN PASSWORD ${sqlLiteral(migratorPassword())}`,
    '-c', `ALTER ROLE app_runtime WITH LOGIN PASSWORD ${sqlLiteral(runtimePassword())}`,
    '-c', 'GRANT app_owner TO app_migrator WITH SET TRUE, INHERIT FALSE',
    '-c', 'ALTER ROLE app_migrator SET role = app_owner',
  ]);

  // 2. Reset the test schema owned by app_owner with bootstrap.sql's grants.
  psql(testUrl, [
    '-c', 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;',
    '-c', 'ALTER SCHEMA public OWNER TO app_owner;',
    '-c', 'REVOKE ALL ON SCHEMA public FROM PUBLIC;',
    '-c', 'GRANT USAGE, CREATE ON SCHEMA public TO app_owner;',
    '-c', 'GRANT USAGE ON SCHEMA public TO app_runtime;',
  ]);

  // 3. Migrations + seed as app_migrator (objects end up owned by app_owner).
  psql(migratorUrl(), ['-f', 'database/init.sql']);

  // 4. Verify the boundary is actually in place before tests run.
  const admin = new pg.Client({ connectionString: testUrl });
  await admin.connect();
  const { rows } = await admin.query(
    `SELECT has_table_privilege('app_runtime', 'public.users', 'SELECT') AS table_read,
            has_function_privilege('app_runtime', 'public.sp_health_check(jsonb)', 'EXECUTE') AS exec_proc`,
  );
  await admin.end();
  if (rows[0].table_read !== false || rows[0].exec_proc !== true) {
    throw new Error(`Privilege setup verification failed: ${JSON.stringify(rows[0])}`);
  }
}
