import type { Logger } from 'pino';
import { hashPassword } from '../auth/password.js';
import type { Pool } from '../db/pool.js';

export interface SeedAdminInput {
  email: string | undefined;
  password: string | undefined;
  fullName: string;
}

export type SeedAdminResult = 'created' | 'exists' | 'skipped';

/**
 * Tạo tài khoản admin đầu tiên từ biến môi trường ADMIN_EMAIL / ADMIN_PASSWORD (GĐ2).
 * - Thiếu một trong hai -> bỏ qua (không lỗi), chỉ cảnh báo nếu cấu hình dở dang.
 * - Idempotent: tài khoản đã có (theo email) KHÔNG bị ghi đè mật khẩu hay đổi vai trò.
 * - Không bao giờ ghi mật khẩu vào log.
 */
export async function seedAdmin(
  pool: Pick<Pool, 'query'>,
  input: SeedAdminInput,
  logger: Pick<Logger, 'info' | 'warn'>,
): Promise<SeedAdminResult> {
  const { email, password, fullName } = input;
  if (!email && !password) return 'skipped';
  if (!email || !password) {
    logger.warn('Cấu hình admin dở dang: cần đủ cả ADMIN_EMAIL và ADMIN_PASSWORD; bỏ qua seed');
    return 'skipped';
  }

  const passwordHash = await hashPassword(password);
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [email, passwordHash, fullName],
  );
  if (rows.length === 0) {
    logger.info({ email }, 'Tài khoản admin đã tồn tại, giữ nguyên');
    return 'exists';
  }
  logger.info({ email }, 'Đã tạo tài khoản admin từ biến môi trường');
  return 'created';
}
