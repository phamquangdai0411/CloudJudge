import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { TokenService } from '../src/auth/tokens.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { ConfigError, loadConfig, requireRuntimeConfig } from '../src/config/env.js';

const SECRET = 's'.repeat(48);

describe('TokenService', () => {
  it('ký và xác minh token', async () => {
    const tokens = new TokenService(SECRET, '1h');
    const token = await tokens.sign({ id: 'u1', role: 'lecturer' });
    expect(await tokens.verify(token)).toEqual({ id: 'u1', role: 'lecturer' });
  });

  it('từ chối token sai khóa, hết hạn, role lạ hoặc alg none', async () => {
    const tokens = new TokenService(SECRET, '1h');
    const other = await new TokenService('k'.repeat(48), '1h').sign({ id: 'u1', role: 'admin' });
    expect(await tokens.verify(other)).toBeNull();
    const expired = await new SignJWT({ role: 'student' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u1')
      .setIssuer('cloudjudge')
      .setAudience('cloudjudge-api')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(new TextEncoder().encode(SECRET));
    expect(await tokens.verify(expired)).toBeNull();
    const weirdRole = await new SignJWT({ role: 'root' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('u1')
      .setIssuer('cloudjudge')
      .setAudience('cloudjudge-api')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET));
    expect(await tokens.verify(weirdRole)).toBeNull();
    expect(await tokens.verify('eyJhbGciOiJub25lIn0.eyJzdWIiOiJ1MSIsInJvbGUiOiJhZG1pbiJ9.')).toBeNull();
    expect(await tokens.verify('rac')).toBeNull();
  });
});

describe('mật khẩu', () => {
  it('hash argon2id và kiểm tra đúng/sai', async () => {
    const hash = await hashPassword('mat-khau-123');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(hash, 'mat-khau-123')).toBe(true);
    expect(await verifyPassword(hash, 'mat-khau-124')).toBe(false);
    expect(await verifyPassword('khong-phai-hash', 'x')).toBe(false);
  });
});

describe('requireRuntimeConfig', () => {
  it('bắt buộc DATABASE_URL, REDIS_URL, JWT_SECRET khi chạy server', () => {
    expect(() => requireRuntimeConfig(loadConfig({}))).toThrow(/DATABASE_URL.*\n.*REDIS_URL.*\n.*JWT_SECRET/);
    const ok = requireRuntimeConfig(
      loadConfig({ DATABASE_URL: 'postgresql://x', REDIS_URL: 'redis://x', JWT_SECRET: SECRET }),
    );
    expect(ok.JWT_SECRET).toBe(SECRET);
  });

  it('JWT_SECRET quá ngắn -> lỗi cấu hình', () => {
    expect(() => loadConfig({ JWT_SECRET: 'ngan' })).toThrow(ConfigError);
  });
});
