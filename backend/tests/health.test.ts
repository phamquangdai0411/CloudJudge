import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from './helpers.js';

describe('Health endpoints', () => {
  it('GET /api/v1/health trả về trạng thái dịch vụ', async () => {
    const res = await request(buildTestApp()).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'cloudjudge-backend' });
    expect(typeof res.body.version).toBe('string');
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
  });

  it('GET /health/live trả về 200', async () => {
    const res = await request(buildTestApp()).get('/health/live');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /health/ready trả về 200 khi mọi phụ thuộc sẵn sàng', async () => {
    const app = buildTestApp([async () => ({ name: 'db', ok: true })]);
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
  });

  it('GET /health/ready trả về 503 khi có phụ thuộc lỗi', async () => {
    const app = buildTestApp([
      async () => ({ name: 'db', ok: true }),
      async () => {
        throw new Error('connection refused');
      },
    ]);
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not_ready');
    expect(res.body.checks[1]).toMatchObject({ ok: false, detail: 'connection refused' });
  });

  it('GET /health/ready vẫn 200 khi chỉ phụ thuộc không bắt buộc (Redis) lỗi', async () => {
    const app = buildTestApp([
      async () => ({ name: 'postgres', ok: true }),
      async () => ({ name: 'redis', ok: false, critical: false, detail: 'ECONNREFUSED' }),
    ]);
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.checks[1]).toMatchObject({ name: 'redis', ok: false });
  });
});

describe('Middleware chung', () => {
  it('route không tồn tại trả về lỗi JSON chuẩn 404', async () => {
    const res = await request(buildTestApp()).get('/api/v1/khong-ton-tai');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('JSON body sai định dạng trả về 400 BAD_REQUEST', async () => {
    const res = await request(buildTestApp())
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('gắn header bảo mật và ẩn x-powered-by', async () => {
    const res = await request(buildTestApp()).get('/health/live');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('CORS chỉ cho phép origin trong cấu hình', async () => {
    const allowed = await request(buildTestApp())
      .get('/health/live')
      .set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const denied = await request(buildTestApp())
      .get('/health/live')
      .set('Origin', 'http://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
});
