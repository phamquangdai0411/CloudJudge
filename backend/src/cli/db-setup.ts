/**
 * Chuẩn bị CSDL: áp dụng migration rồi (tuỳ chọn) nạp đề từ thư mục problems/.
 *   node dist/cli/db-setup.js                 # chỉ migration
 *   PROBLEMS_DIR=/app/problems node dist/cli/db-setup.js
 * Trên Kubernetes chạy ở initContainer của Pod Backend (khóa advisory: nhiều Pod cùng lúc vẫn an toàn).
 */
import { fileURLToPath } from 'node:url';
import { createLogger } from '../logger.js';
import { createPool } from '../db/pool.js';
import { runMigrations } from '../db/migrate.js';
import { importProblems } from '../services/problem-import.js';

async function main(): Promise<void> {
  const logger = createLogger({
    LOG_LEVEL: (process.env['LOG_LEVEL'] as 'info' | undefined) ?? 'info',
    NODE_ENV: 'production',
  });
  const url = process.env['DATABASE_URL'];
  if (!url) {
    process.stderr.write('Thiếu DATABASE_URL\n');
    process.exit(1);
  }
  const migrationsDir =
    process.env['MIGRATIONS_DIR'] ??
    fileURLToPath(new URL('../../../database/migrations', import.meta.url));
  const pool = createPool(url, 2);
  try {
    const migrations = await runMigrations(pool, migrationsDir, logger);
    logger.info(migrations, 'Migration xong');
    const problemsDir = process.env['PROBLEMS_DIR'];
    if (problemsDir) {
      const imported = await importProblems(pool, problemsDir);
      logger.info({ problems: imported }, 'Nạp đề xong');
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`db-setup thất bại: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
