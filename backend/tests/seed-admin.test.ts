import { describe, expect, it, vi } from 'vitest';
import { verifyPassword } from '../src/auth/password.js';
import { ConfigError, loadConfig } from '../src/config/env.js';
import { seedAdmin } from '../src/services/seed-admin.js';

const logger = () => ({ info: vi.fn(), warn: vi.fn() });
const PASSWORD = 'mat-khau-thu-nghiem-123';
const input = { email: 'admin@example.test', password: PASSWORD, fullName: 'Quản trị viên' };

describe('seedAdmin', () => {
  it('bỏ qua khi không cấu hình gì, không đụng CSDL', async () => {
    const pool = { query: vi.fn() };
    const log = logger();
    const result = await seedAdmin(pool, { ...input, email: undefined, password: undefined }, log);
    expect(result).toBe('skipped');
    expect(pool.query).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  });

  it.each([
    ['thiếu mật khẩu', { password: undefined }],
    ['thiếu email', { email: undefined }],
  ])('cấu hình dở dang (%s) -> bỏ qua và cảnh báo', async (_name, patch) => {
    const pool = { query: vi.fn() };
    const log = logger();
    expect(await seedAdmin(pool, { ...input, ...patch }, log)).toBe('skipped');
    expect(pool.query).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledOnce();
  });

  it('tạo admin: lưu hash argon2id (không phải mật khẩu gốc), vai trò admin, không ghi đè khi trùng', async () => {
    const pool = { query: vi.fn().mockResolvedValue({ rows: [{ id: 'u1' }] }) };
    expect(await seedAdmin(pool, input, logger())).toBe('created');
    const [sql, params] = pool.query.mock.calls[0] as [string, string[]];
    expect(sql).toContain("'admin'");
    expect(sql).toContain('ON CONFLICT (email) DO NOTHING');
    expect(params[0]).toBe(input.email);
    expect(params[1]).not.toBe(PASSWORD);
    expect(params[1]).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(params[1]!, PASSWORD)).toBe(true);
    expect(params[2]).toBe(input.fullName);
  });

  it('tài khoản đã có -> exists (không tạo mới)', async () => {
    const pool = { query: vi.fn().mockResolvedValue({ rows: [] }) };
    expect(await seedAdmin(pool, input, logger())).toBe('exists');
  });

  it('không bao giờ ghi mật khẩu vào log', async () => {
    const log = logger();
    await seedAdmin({ query: vi.fn().mockResolvedValue({ rows: [{ id: 'u1' }] }) }, input, log);
    await seedAdmin({ query: vi.fn().mockResolvedValue({ rows: [] }) }, input, log);
    const logged = JSON.stringify([log.info.mock.calls, log.warn.mock.calls]);
    expect(logged).not.toContain(PASSWORD);
  });

  it('lỗi CSDL được ném ra cho nơi gọi xử lý', async () => {
    const pool = { query: vi.fn().mockRejectedValue(new Error('db down')) };
    await expect(seedAdmin(pool, input, logger())).rejects.toThrow('db down');
  });
});

describe('cấu hình ADMIN_*', () => {
  it('mật khẩu admin < 12 ký tự bị từ chối', () => {
    expect(() => loadConfig({ ADMIN_EMAIL: 'a@example.test', ADMIN_PASSWORD: 'ngan' })).toThrow(ConfigError);
  });
  it('email admin sai định dạng bị từ chối', () => {
    expect(() => loadConfig({ ADMIN_EMAIL: 'khong-phai-email', ADMIN_PASSWORD: PASSWORD })).toThrow(ConfigError);
  });
  it('bỏ trống -> hợp lệ, không seed', () => {
    const c = loadConfig({});
    expect(c.ADMIN_EMAIL).toBeUndefined();
    expect(c.ADMIN_PASSWORD).toBeUndefined();
    expect(c.ADMIN_FULL_NAME).toBe('Quản trị viên');
  });
});
