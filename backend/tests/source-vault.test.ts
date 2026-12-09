import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  PlainSourceVault,
  VaultRequestError,
  VaultTransitVault,
  VaultUnavailableError,
  createVaultFromConfig,
} from '../src/services/source-vault.js';
import { FAKE_JWT, FAKE_ROLE, startFakeVault, type FakeVault } from './support/fake-vault.js';

let dir: string;
let tokenFile: string;
let vault: FakeVault;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cj-vault-'));
  tokenFile = join(dir, 'token');
  await writeFile(tokenFile, `${FAKE_JWT}\n`);
  vault = await startFakeVault();
});
afterAll(async () => {
  await vault.close();
  await rm(dir, { recursive: true, force: true });
});
afterEach(() => {
  vault.failWith(null);
  vault.setLeaseSeconds(3600);
  vault.stats.logins = vault.stats.encrypts = vault.stats.decrypts = 0;
});

const make = (extra: Partial<ConstructorParameters<typeof VaultTransitVault>[0]> = {}) =>
  new VaultTransitVault({
    addr: vault.url,
    authPath: 'auth/kubernetes',
    role: FAKE_ROLE,
    tokenFile,
    mount: 'transit',
    key: 'cloudjudge-source',
    timeoutMs: 2000,
    ...extra,
  });

describe('VaultTransitVault', () => {
  it('mã hoá rồi giải mã trả đúng bản rõ (Unicode, xuống dòng CRLF, ký tự null)', async () => {
    const v = make();
    const source = '#include <stdio.h>\r\n// Xin chào, 世界 😀\nint main(){return 0;}\0';
    const cipher = await v.encrypt(source);
    expect(await v.decrypt(cipher)).toBe(source);
  });

  it('bản mã đúng định dạng Transit và không chứa bản rõ', async () => {
    const v = make();
    const source = 'print("bi-mat-khong-duoc-lo")';
    const cipher = await v.encrypt(source);
    expect(cipher).toMatch(/^vault:v1:[A-Za-z0-9+/=]+$/);
    expect(cipher).not.toContain('bi-mat');
    expect(Buffer.from(cipher.slice('vault:v1:'.length), 'base64').toString('latin1')).not.toContain('bi-mat');
  });

  it('cùng một bản rõ mã hoá hai lần cho hai bản mã khác nhau (nonce ngẫu nhiên)', async () => {
    const v = make();
    expect(await v.encrypt('abc')).not.toBe(await v.encrypt('abc'));
  });

  it('chịu được bài 64 KiB; bản mã dài hơn 64 KiB nhưng không quá 128 KiB (giới hạn cột sau migration 002)', async () => {
    const v = make();
    const source = 'a'.repeat(65536);
    const cipher = await v.encrypt(source);
    expect(Buffer.byteLength(cipher)).toBeGreaterThan(65536);
    expect(Buffer.byteLength(cipher)).toBeLessThanOrEqual(131072);
    expect(await v.decrypt(cipher)).toBe(source);
  });

  it('gửi role + JWT từ file token (đọc lại mỗi lần đăng nhập) và đính token Vault vào request Transit', async () => {
    const v = make();
    await v.encrypt('x');
    expect(vault.stats.lastLoginBody).toEqual({ role: FAKE_ROLE, jwt: FAKE_JWT }); // đã cắt xuống dòng cuối file
    expect(vault.stats.lastToken).toMatch(/^hvs\./);
  });

  it('đăng nhập một lần rồi dùng lại token cho nhiều lời gọi, kể cả gọi đồng thời', async () => {
    const v = make();
    await Promise.all(Array.from({ length: 10 }, (_, i) => v.encrypt(`bai-${i}`)));
    await v.encrypt('them-mot-bai');
    expect(vault.stats.logins).toBe(1);
    expect(vault.stats.encrypts).toBe(11);
  });

  it('token hết hạn theo lease -> đăng nhập lại trước khi dùng', async () => {
    vault.setLeaseSeconds(10); // đệm 80% = 8 s
    let now = 1_000_000;
    const v = make({ now: () => now });
    await v.encrypt('a');
    now += 7_000;
    await v.encrypt('b');
    expect(vault.stats.logins).toBe(1);
    now += 2_000;
    await v.encrypt('c');
    expect(vault.stats.logins).toBe(2);
  });

  it('Vault thu hồi token (403) -> tự đăng nhập lại đúng một lần rồi thành công', async () => {
    const v = make();
    await v.encrypt('a');
    vault.revokeTokens();
    expect(await v.decrypt(await (async () => { const c = await v.encrypt('b'); return c; })())).toBe('b');
    expect(vault.stats.logins).toBe(2);
  });

  it('sai role -> bị từ chối rõ ràng, không lặp vô hạn', async () => {
    const v = make({ role: 'nguoi-la' });
    await expect(v.encrypt('a')).rejects.toBeInstanceOf(VaultRequestError);
    expect(vault.stats.logins).toBe(0);
  });

  it('Vault sealed (503) -> VaultUnavailableError', async () => {
    const v = make();
    vault.failWith(503);
    await expect(v.encrypt('a')).rejects.toBeInstanceOf(VaultUnavailableError);
  });

  it('Vault không chạy -> VaultUnavailableError, lỗi không lộ địa chỉ kết nối', async () => {
    const v = make({ addr: 'http://127.0.0.1:1' });
    const err = await v.encrypt('a').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VaultUnavailableError);
    expect((err as Error).message).not.toContain('127.0.0.1');
  });

  it('thiếu file token -> VaultUnavailableError', async () => {
    const v = make({ tokenFile: join(dir, 'khong-co') });
    await expect(v.encrypt('a')).rejects.toBeInstanceOf(VaultUnavailableError);
  });

  it('bản mã hỏng -> VaultRequestError (không phải "không khả dụng")', async () => {
    const v = make();
    const good = await v.encrypt('a');
    const bad = `${good.slice(0, -6)}AAAAAA`;
    const err = await v.decrypt(bad).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VaultRequestError);
    expect(err).not.toBeInstanceOf(VaultUnavailableError);
  });

  it('lỗi không bao giờ chứa token Vault, JWT hay bản rõ', async () => {
    const v = make();
    const secret = 'ma-nguon-tuyet-mat';
    await v.encrypt(secret);
    const token = vault.stats.lastToken!;
    vault.failWith(500);
    const errors = [
      await v.encrypt(secret).catch((e: unknown) => String(e)),
      await v.decrypt('vault:v1:AAAA').catch((e: unknown) => String(e)),
    ].join('\n');
    expect(errors).not.toContain(secret);
    expect(errors).not.toContain(token);
    expect(errors).not.toContain(FAKE_JWT);
  });

  it('đường dẫn mount/khoá được mã hoá URL (không chèn được path khác)', async () => {
    const v = make({ key: '../auth/kubernetes' });
    await expect(v.encrypt('a')).rejects.toBeInstanceOf(VaultRequestError); // fake trả 404 cho path lạ
  });
});

describe('PlainSourceVault (SOURCE_ENCRYPTION=off)', () => {
  it('giữ nguyên bản rõ', async () => {
    const v = new PlainSourceVault();
    expect(v.enabled).toBe(false);
    expect(await v.encrypt('abc')).toBe('abc');
  });
  it('từ chối giải mã: không được coi bản mã là mã nguồn', async () => {
    await expect(new PlainSourceVault().decrypt()).rejects.toBeInstanceOf(VaultUnavailableError);
  });
});

describe('createVaultFromConfig', () => {
  it('dựng Vault từ cấu hình và dùng được', async () => {
    const v = await createVaultFromConfig({
      VAULT_ADDR: vault.url,
      VAULT_AUTH_PATH: 'auth/kubernetes',
      VAULT_ROLE: FAKE_ROLE,
      VAULT_TOKEN_FILE: tokenFile,
      VAULT_TRANSIT_MOUNT: 'transit',
      VAULT_TRANSIT_KEY: 'cloudjudge-source',
      VAULT_TIMEOUT_MS: 2000,
    });
    expect(v.enabled).toBe(true);
    expect(await v.decrypt(await v.encrypt('ok'))).toBe('ok');
  });
});
