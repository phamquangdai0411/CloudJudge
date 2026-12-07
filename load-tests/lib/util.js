import crypto from 'k6/crypto';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Chuỗi ngẫu nhiên từ nguồn ngẫu nhiên mật mã của k6 (dùng cho mật khẩu tài khoản thử). */
export function randomString(length) {
  const bytes = new Uint8Array(crypto.randomBytes(length));
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}
