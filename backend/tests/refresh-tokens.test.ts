import { describe, expect, it } from 'vitest';
import { REFRESH_COOKIE, hashToken, newToken, readCookie } from '../src/auth/refresh-tokens.js';

describe('readCookie', () => {
  it('đọc đúng cookie trong header nhiều cookie', () => {
    expect(readCookie(`a=1; ${REFRESH_COOKIE}=abc_DEF-123; b=2`, REFRESH_COOKIE)).toBe('abc_DEF-123');
  });
  it('không nhầm tên cookie có chung hậu tố/tiền tố', () => {
    expect(readCookie('x_cj_refresh=bad; cj_refresh_x=bad2', REFRESH_COOKIE)).toBeUndefined();
  });
  it('thiếu header / cookie hỏng -> undefined, không ném lỗi', () => {
    expect(readCookie(undefined, REFRESH_COOKIE)).toBeUndefined();
    expect(readCookie('', REFRESH_COOKIE)).toBeUndefined();
    expect(readCookie(`${REFRESH_COOKIE}=%E0%A4%A`, REFRESH_COOKIE)).toBeUndefined();
  });
});

describe('token', () => {
  it('ngẫu nhiên, đủ dài và băm SHA-256 hex 64 ký tự', () => {
    const a = newToken();
    expect(a).not.toBe(newToken());
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toContain(a);
  });
});
