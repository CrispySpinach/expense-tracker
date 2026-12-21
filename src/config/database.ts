import pg from 'pg';
import { env } from './env.js';

export const pool = new pg.Pool({ connectionString: env.databaseUrl });

const PROCEDURE_NAME = /^sp_[a-z_]+$/;

/**
 * The only function in the backend allowed to send SQL to PostgreSQL.
 * Every call is `CALL sp_<name>($1, ..., $n, NULL)` where the trailing NULL binds the
 * procedure's INOUT p_result jsonb parameter (verified with node-postgres, see docs/implementation-plan.md).
 */
export async function callProcedure<T = unknown>(name: string, params: unknown[]): Promise<T> {
  if (!PROCEDURE_NAME.test(name)) throw new Error(`Invalid procedure name: ${name}`);
  const placeholders = params.map((_, i) => `$${i + 1}`).join(', ');
  const sql = `CALL ${name}(${placeholders ? `${placeholders}, ` : ''}NULL)`;
  const { rows } = await pool.query(sql, params);
  return rows[0]?.p_result as T;
}
