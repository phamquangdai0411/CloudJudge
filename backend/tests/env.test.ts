import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config/env.js';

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
