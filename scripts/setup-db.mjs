// Applies the database setup from .env (or the file given as argv[2]):
//   1. database/bootstrap.sql as ADMIN_DATABASE_URL (roles + schema grants, idempotent)
//   2. database/init.sql as MIGRATION_DATABASE_URL (app_migrator, SET ROLE app_owner)
// Role passwords are taken from the URL passwords of MIGRATION_DATABASE_URL / DATABASE_URL.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const envFile = process.argv[2] ?? '.env';
if (existsSync(envFile)) process.loadEnvFile(envFile);

const adminUrl = process.env.ADMIN_DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL;
const runtimeUrl = process.env.DATABASE_URL;
if (!adminUrl || !migrationUrl || !runtimeUrl) {
  console.error('ADMIN_DATABASE_URL, MIGRATION_DATABASE_URL and DATABASE_URL are required (see .env.example)');
  process.exit(1);
}

const migratorPw = decodeURIComponent(new URL(migrationUrl).password);
const runtimePw = decodeURIComponent(new URL(runtimeUrl).password);
const psql = (url, args) =>
  execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', ...args], { stdio: 'inherit' });

psql(adminUrl, ['-v', `migrator_pw=${migratorPw}`, '-v', `runtime_pw=${runtimePw}`, '-f', 'database/bootstrap.sql']);
psql(migrationUrl, ['-f', 'database/init.sql']);
console.log('Database bootstrap + migrations applied.');
