import fs from 'node:fs';
import pg from 'pg';
import { env } from './env.ts';

// numeric -> JS number (weights/kadar fit easily); bigint (Rupiah) -> number
pg.types.setTypeParser(1700, (v) => Number(v));
pg.types.setTypeParser(20, (v) => Number(v));

export const pool = new pg.Pool({ connectionString: env.databaseUrl });

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool.query(sql, params);
  return r.rows as T[];
}

export async function one<T = any>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(sql, params);
  return rows[0] ?? null;
}

export async function applySchema() {
  const sql = fs.readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}

export async function audit(txId: string | null, actor: string, action: string, data?: unknown) {
  await q('INSERT INTO audit_log (tx_id, actor, action, data) VALUES ($1,$2,$3,$4)', [
    txId,
    actor,
    action,
    data == null ? null : JSON.stringify(data),
  ]);
}
