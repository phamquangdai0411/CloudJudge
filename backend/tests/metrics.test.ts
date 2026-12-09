import request from 'supertest';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { UNMATCHED_ROUTE, createHttpMetrics, routeLabel } from '../src/services/metrics.js';
import { buildTestApp } from './helpers.js';

describe('GET /metrics', () => {
  it('trả định dạng Prometheus kèm metric mặc định của tiến trình', async () => {
    const res = await request(buildTestApp()).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.text).toContain('# TYPE cloudjudge_http_requests_total counter');
    expect(res.text).toContain('cloudjudge_backend_process_cpu_user_seconds_total');
  });

  it('đếm request theo method, route mẫu và mã trạng thái', async () => {
    const app = buildTestApp();
    await request(app).get('/api/v1/health');
    await request(app).get('/api/v1/health');
    const res = await request(app).get('/metrics');
    expect(res.text).toContain(
      'cloudjudge_http_requests_total{method="GET",route="/api/v1/health",status="200"} 2',
    );
    expect(res.text).toContain(
      'cloudjudge_http_request_duration_seconds_count{method="GET",route="/api/v1/health",status="200"} 2',
    );
  });

  it('gom URL không khớp route vào một nhãn, không đưa URL tuỳ ý vào nhãn', async () => {
    const app = buildTestApp();
    await request(app).get('/api/v1/khong-ton-tai/abc-123');
    await request(app).get('/api/v1/khong-ton-tai/xyz-789');
    const res = await request(app).get('/metrics');
    expect(res.text).toContain(
      `cloudjudge_http_requests_total{method="GET",route="${UNMATCHED_ROUTE}",status="404"} 2`,
    );
    expect(res.text).not.toContain('abc-123');
    expect(res.text).not.toContain('xyz-789');
  });

  it('không tự đếm request tới /metrics', async () => {
    const app = buildTestApp();
    await request(app).get('/metrics');
    const res = await request(app).get('/metrics');
    expect(res.text).not.toContain('route="/metrics"');
  });

  it('METRICS_ENABLED=false -> /metrics trả 404', async () => {
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', METRICS_ENABLED: 'false' });
    const app = createApp({ config, logger: pino({ level: 'silent' }) });
    expect((await request(app).get('/metrics')).status).toBe(404);
  });

  it('mỗi app có registry riêng (số đếm không rò giữa các app)', async () => {
    const a = buildTestApp();
    const b = buildTestApp();
    await request(a).get('/api/v1/health');
    const res = await request(b).get('/metrics');
    expect(res.text).not.toContain('route="/api/v1/health"');
  });
});

describe('routeLabel', () => {
  it('ghép baseUrl với mẫu route', () => {
    expect(routeLabel({ baseUrl: '/api/v1', route: { path: '/submissions/:id' } })).toBe(
      '/api/v1/submissions/:id',
    );
  });
  it('không có route -> unmatched', () => {
    expect(routeLabel({ baseUrl: '', route: undefined })).toBe(UNMATCHED_ROUTE);
  });
});

describe('createHttpMetrics', () => {
  it('collectDefault=false không đăng ký metric tiến trình', async () => {
    const { registry } = createHttpMetrics({ collectDefault: false });
    expect(await registry.metrics()).not.toContain('process_cpu');
  });
});
