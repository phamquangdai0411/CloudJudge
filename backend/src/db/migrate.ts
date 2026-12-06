import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from 'pino';
import type { Pool } from './pool.js';

const MIGRATION_FILE = /^(\d{3})_[a-z0-9_]+\.sql$/;
/** Khóa advisory cố định: nhiều Pod chạy migrate cùng lúc thì chỉ một Pod áp dụng. */
const MIGRATION_LOCK_ID = 7_301_2026;

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/**
 * Áp dụng các file database/migrations/NNN_*.sql chưa chạy, theo thứ tự tên file.
 * Mỗi file tự quản lý transaction (001_init.sql có BEGIN/COMMIT); bảng schema_migrations ghi file đã áp dụng.
 * Migration đã áp dụng không bao giờ chạy lại (CLAUDE.md: chỉ thêm file mới).
 */
export async function runMigrations(
  pool: Pool,
  dir: string,
  logger?: Logger,
): Promise<MigrationResult> {
  const files = (await readdir(dir)).filter((name) => MIGRATION_FILE.test(name)).sort();
  const client = await pool.connect();
  const result: MigrationResult = { applied: [], skipped: [] };
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version     text        PRIMARY KEY,
      applied_at  timestamptz NOT NULL DEFAULT now()
    )`);
    const done = new Set(
      (await client.query<{ version: string }>('SELECT version FROM schema_migrations')).rows.map(
        (row) => row.version,
      ),
    );
    for (const file of files) {
      if (done.has(file)) {
        result.skipped.push(file);
        continue;
      }
      const sql = await readFile(join(dir, file), 'utf8');
      logger?.info({ file }, 'Áp dụng migration');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
      result.applied.push(file);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => undefined);
    client.release();
  }
  return result;
}
