import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, requireRuntimeConfig } from '../src/config/env.js';

describe('loadConfig', () => {
  it('áp dụng giá trị mặc định an toàn', () => {
    const config = loadConfig({});
    expect(config.RESULT_CONSUMER_ENABLED).toBe(true);
    expect(loadConfig({ RESULT_CONSUMER_ENABLED: 'false' }).RESULT_CONSUMER_ENABLED).toBe(false);
    expect(config.BACKEND_PORT).toBe(4000);
    expect(config.NODE_ENV).toBe('development');
    expect(config.CORS_ORIGINS).toEqual(['http://localhost:5173']);
  });

  it('tách danh sách CORS_ORIGINS', () => {
    const config = loadConfig({ CORS_ORIGINS: 'http://a.test, http://b.test' });
    expect(config.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('báo lỗi rõ ràng khi cấu hình sai', () => {
    expect(() => loadConfig({ BACKEND_PORT: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({ CORS_ORIGINS: 'not-a-url' })).toThrow(/CORS_ORIGINS/);
  });
});

describe('cấu hình mã hoá mã nguồn (Vault)', () => {
  const runtime = {
    DATABASE_URL: 'postgresql://u:p@localhost/db',
    REDIS_URL: 'redis://localhost:6379',
    JWT_SECRET: 'x'.repeat(48),
  };

  it('mặc định tắt (phát triển cục bộ), giá trị Vault theo hạ tầng K8s', () => {
    const config = loadConfig({});
    expect(config.SOURCE_ENCRYPTION).toBe('off');
    expect(config.VAULT_AUTH_PATH).toBe('auth/kubernetes');
    expect(config.VAULT_ROLE).toBe('backend');
    expect(config.VAULT_TRANSIT_MOUNT).toBe('transit');
    expect(config.VAULT_TRANSIT_KEY).toBe('cloudjudge-source');
  });

  it('SOURCE_ENCRYPTION=vault bắt buộc VAULT_ADDR và VAULT_TOKEN_FILE khi chạy server', () => {
    const config = loadConfig({ ...runtime, SOURCE_ENCRYPTION: 'vault' });
    expect(() => requireRuntimeConfig(config)).toThrow(/VAULT_ADDR.*VAULT_TOKEN_FILE|VAULT_TOKEN_FILE/s);
    const ok = loadConfig({
      ...runtime,
      SOURCE_ENCRYPTION: 'vault',
      VAULT_ADDR: 'https://vault.vault.svc:8200',
      VAULT_TOKEN_FILE: '/var/run/secrets/vault/token',
    });
    expect(() => requireRuntimeConfig(ok)).not.toThrow();
  });

  it('SOURCE_ENCRYPTION=off không đòi biến Vault', () => {
    expect(() => requireRuntimeConfig(loadConfig(runtime))).not.toThrow();
  });

  it('giá trị SOURCE_ENCRYPTION lạ và VAULT_ADDR sai định dạng bị từ chối', () => {
    expect(() => loadConfig({ SOURCE_ENCRYPTION: 'maybe' })).toThrow(ConfigError);
    expect(() => loadConfig({ VAULT_ADDR: 'khong-phai-url' })).toThrow(ConfigError);
  });
});

