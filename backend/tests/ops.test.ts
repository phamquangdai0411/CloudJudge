import express from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { TokenService } from '../src/auth/tokens.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { createOpsRouter } from '../src/routes/ops.js';
import { byComponent, OpsMonitor, type OpsListener, type OpsSnapshot } from '../src/services/ops/monitor.js';
import { redact } from '../src/services/ops/redact.js';
import { KubeClient, PrometheusClient, SourceError } from '../src/services/ops/sources.js';
import {
  autoscalingView,
  componentOf,
  constraintView,
  hpaView,
  kubeEventView,
  parseVaultAudit,
  podView,
  scaledObjectView,
  type KEvent,
  type OpsEvent,
} from '../src/services/ops/views.js';
import type { Pool } from '../src/db/pool.js';
import type { Redis } from 'ioredis';
import type { QueueKeys } from '../src/services/queue-keys.js';

describe('redact', () => {
  it('che mật khẩu trong chuỗi kết nối, header, JWT, token Vault, khoá=giá trị và PEM', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXZhbHVl';
    const text = [
      'redis://backend:Sup3rS3cret@redis.cloudjudge.svc:6379/0',
      'Authorization: Bearer abc.def.ghi',
      `token ${jwt}`,
      'vault token hvs.CAESIJx9AbCdEfGhIjKlMnOpQrStUv',
      'password=hunter2 secret: "xyz"',
      '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----',
    ].join(' | ');
    const out = redact(text, 2000);
    for (const leaked of ['Sup3rS3cret', 'abc.def.ghi', jwt, 'hvs.CAES', 'hunter2', 'xyz', 'MIIB']) {
      expect(out).not.toContain(leaked);
    }
    expect(out).toContain('redis://backend:[đã ẩn]@redis.cloudjudge.svc');
  });

  it('giữ nguyên thông báo bình thường, bỏ ký tự điều khiển và cắt chuỗi dài', () => {
    expect(redact('Back-off restarting failed container worker')).toBe('Back-off restarting failed container worker');
    expect(redact('\u001b[31mlỗi\u001b[0m')).toBe('[31mlỗi [0m');
    expect(redact('a'.repeat(600), 100)).toHaveLength(100);
  });
});

describe('views', () => {
  it('suy ra tên thành phần từ nhãn hoặc tên Pod', () => {
    expect(componentOf('backend-696465867d-d7lw6')).toBe('backend');
    expect(componentOf('postgres-0')).toBe('postgres');
    expect(componentOf('grading-worker-f4bfcc84-q744q')).toBe('grading-worker');
    expect(componentOf('keda-operator-metrics-apiserver-779c7dcb4-hbkpp')).toBe('keda-operator-metrics-apiserver');
    expect(componentOf('x-abc12', { 'app.kubernetes.io/name': 'redis' })).toBe('redis');
  });

  it('trạng thái Pod: CrashLoopBackOff, OOMKilled gần nhất, Completed, Terminating', () => {
    const crash = podView({
      metadata: { name: 'grading-worker-abc12345-xyz12', namespace: 'cloudjudge-judge' },
      status: {
        phase: 'Running',
        containerStatuses: [
          {
            name: 'worker',
            ready: false,
            restartCount: 3,
            state: { waiting: { reason: 'CrashLoopBackOff' } },
            lastState: { terminated: { reason: 'OOMKilled', finishedAt: '2026-12-10T01:00:00Z' } },
          },
        ],
      },
    });
    expect(crash).toMatchObject({ status: 'CrashLoopBackOff', healthy: false, restarts: 3, lastRestartReason: 'OOMKilled' });

    const done = podView({ metadata: { name: 'job-1', namespace: 'x' }, status: { phase: 'Succeeded', containerStatuses: [] } });
    expect(done).toMatchObject({ status: 'Completed', healthy: true });

    const ok = podView({
      metadata: { name: 'backend-1-abcde', namespace: 'cloudjudge', deletionTimestamp: '2026-12-10T00:00:00Z' },
      status: { phase: 'Running', containerStatuses: [{ name: 'b', ready: true, restartCount: 0 }] },
    });
    expect(ok).toMatchObject({ status: 'Terminating', healthy: false });
  });

  const ev = (over: Partial<KEvent>): KEvent => ({
    metadata: { name: 'e', namespace: 'cloudjudge-judge', uid: 'u1' },
    type: 'Normal',
    reason: 'Started',
    message: '',
    involvedObject: { kind: 'Pod', name: 'p', namespace: 'cloudjudge-judge' },
    lastTimestamp: '2026-12-10T01:00:00Z',
    count: 1,
    ...over,
  });

  it('sự kiện Kubernetes: bỏ Normal gây nhiễu, giữ Warning, phân loại autoscaling và Gatekeeper', () => {
    expect(kubeEventView(ev({ reason: 'Pulled' }))).toBeNull();
    expect(kubeEventView(ev({ type: 'Warning', reason: 'BackOff' }))).toMatchObject({
      source: 'kubernetes',
      level: 'warning',
      title: 'Container lỗi, chờ khởi động lại',
    });
    expect(
      kubeEventView(
        ev({
          reason: 'SuccessfulRescale',
          message: 'New size: 3; reason: external metric s0-redis above target',
          involvedObject: { kind: 'HorizontalPodAutoscaler', name: 'keda-hpa-grading-worker' },
        }),
      ),
    ).toMatchObject({ source: 'autoscaling', level: 'info', title: 'Autoscaler đổi số bản sao' });

    const denied = kubeEventView(
      ev({
        type: 'Warning',
        reason: 'FailedCreate',
        message:
          'Error creating: admission webhook "validation.gatekeeper.sh" denied the request: [judge-require-gvisor] Pod phải chạy gVisor',
        involvedObject: { kind: 'ReplicaSet', name: 'grading-worker-x' },
      }),
    );
    expect(denied).toMatchObject({ source: 'gatekeeper', level: 'error', rule: 'judge-require-gvisor' });
  });

  it('id sự kiện đổi khi sự kiện lặp lại (count tăng) và thông điệp được lọc bí mật', () => {
    const a = kubeEventView(ev({ type: 'Warning', reason: 'Failed', count: 1, message: 'password=abc' }))!;
    const b = kubeEventView(ev({ type: 'Warning', reason: 'Failed', count: 2, message: 'password=abc' }))!;
    expect(a.id).not.toBe(b.id);
    expect(a.detail).not.toContain('abc');
  });

  it('chế độ co giãn: KEDA khi có ScaledObject, HPA khi chỉ có HPA, cố định khi không có gì', () => {
    const hpa = hpaView({
      metadata: { name: 'grading-worker-cpu', namespace: 'cloudjudge-judge' },
      spec: {
        scaleTargetRef: { kind: 'Deployment', name: 'grading-worker' },
        minReplicas: 1,
        maxReplicas: 2,
        metrics: [{ type: 'Resource', resource: { name: 'cpu', target: { averageUtilization: 70 } } }],
      },
      status: {
        currentReplicas: 1,
        desiredReplicas: 1,
        currentMetrics: [{ type: 'Resource', resource: { name: 'cpu', current: { averageUtilization: 4 } } }],
      },
    });
    expect(hpa).toMatchObject({ managedBy: 'hpa', metrics: [{ name: 'cpu', current: '4%', target: '70%' }] });
    const so = scaledObjectView({
      metadata: { name: 'grading-worker', namespace: 'cloudjudge-judge' },
      spec: {
        scaleTargetRef: { name: 'grading-worker' },
        minReplicaCount: 0,
        maxReplicaCount: 5,
        triggers: [{ type: 'redis', metadata: { listName: 'cloudjudge:grading:pending', listLength: '5' } }],
      },
      status: { conditions: [{ type: 'Ready', status: 'True' }, { type: 'Active', status: 'False' }] },
    });
    expect(so).toMatchObject({ ready: true, active: false, min: 0, max: 5, triggers: [{ list: 'cloudjudge:grading:pending', target: '5' }] });
    const worker = [{ namespace: 'cloudjudge-judge', kind: 'Deployment' as const, name: 'grading-worker', desired: 1, ready: 1, available: 1 }];
    expect(autoscalingView('grading-worker', worker, [hpa], [so]).mode).toBe('keda');
    expect(autoscalingView('grading-worker', worker, [hpa], []).mode).toBe('hpa');
    expect(autoscalingView('grading-worker', worker, [], [])).toMatchObject({ mode: 'fixed', worker: { desired: 1 } });
  });

  it('luật Gatekeeper: số vi phạm và thông điệp đã lọc', () => {
    expect(
      constraintView({
        kind: 'K8sRequireRuntimeClass',
        metadata: { name: 'judge-require-gvisor' },
        spec: { enforcementAction: 'deny' },
        status: { totalViolations: 1, violations: [{ kind: 'Pod', name: 'p', namespace: 'n', message: 'thiếu gVisor' }] },
      }),
    ).toMatchObject({ totalViolations: 1, violations: [{ name: 'Pod/p', namespace: 'n', message: 'thiếu gVisor' }] });
  });

  it('audit log Vault: chỉ lấy bản ghi response, phân loại thao tác, giữ lỗi quyền, bỏ sys/', () => {
    const line = (o: object) => `2026-12-10T01:00:00.000000001Z ${JSON.stringify(o)}`;
    const text = [
      line({ type: 'request', time: 't0', request: { id: 'r1', path: 'transit/encrypt/cloudjudge-source', operation: 'update' } }),
      line({
        type: 'response',
        time: '2026-12-10T01:00:00Z',
        auth: { display_name: 'kubernetes-cloudjudge-backend', client_token: 'hmac-sha256:abcdef0123456789abcd' },
        request: { id: 'r1', path: 'transit/encrypt/cloudjudge-source', operation: 'update' },
      }),
      line({
        type: 'response',
        time: '2026-12-10T01:00:01Z',
        error: '1 error occurred:\n\t* permission denied\n\n',
        request: { id: 'r2', path: 'transit/keys/cloudjudge-source', operation: 'read' },
      }),
      line({ type: 'response', time: 't', request: { id: 'r3', path: 'auth/kubernetes/login', operation: 'update' } }),
      line({ type: 'response', time: 't', request: { id: 'r4', path: 'sys/health', operation: 'read' } }),
      'Vault server started! Log data will stream in below:',
    ].join('\n');
    const entries = parseVaultAudit(text);
    expect(entries.map((e) => [e.kind, e.ok])).toEqual([
      ['encrypt', true],
      ['other', false],
      ['login', true],
    ]);
    expect(entries[1]!.error).toBe('1 error occurred: * permission denied');
    expect(JSON.stringify(entries)).not.toContain('hmac-sha256:abcdef');
  });
});

describe('KubeClient', () => {
  it('gửi token Bearer, báo lỗi RBAC bằng tiếng Việt không lộ token, đọc lại token sau 401', async () => {
    const httpGet = vi.fn<(url: string, headers: Record<string, string>) => Promise<{ status: number; body: string }>>();
    let token = 'tok-1';
    const kube = new KubeClient({
      baseUrl: 'https://k8s/',
      tokenFile: '/t',
      httpGet,
      readText: () => Promise.resolve(`${token}\n`),
    });
    httpGet.mockResolvedValueOnce({ status: 200, body: '{"items":[]}' });
    await expect(kube.json('/api/v1/namespaces/a/pods')).resolves.toEqual({ items: [] });
    expect(httpGet.mock.calls[0]![0]).toBe('https://k8s/api/v1/namespaces/a/pods');
    expect(httpGet.mock.calls[0]![1].Authorization).toBe('Bearer tok-1');

    httpGet.mockResolvedValueOnce({ status: 403, body: 'pods is forbidden: User "system:serviceaccount" tok-1' });
    const error = await kube.json('/api/v1/namespaces/b/pods?limit=1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SourceError);
    expect((error as SourceError).message).toBe('Thiếu quyền RBAC: /api/v1/namespaces/b/pods');
    expect((error as SourceError).message).not.toContain('tok-1');

    httpGet.mockResolvedValueOnce({ status: 401, body: '' });
    await expect(kube.json('/x')).rejects.toThrow('Kubernetes API từ chối token');
    token = 'tok-2';
    httpGet.mockResolvedValueOnce({ status: 200, body: '{}' });
    await kube.json('/x');
    expect(httpGet.mock.calls[3]![1].Authorization).toBe('Bearer tok-2');
  });

  it('không kết nối được -> SourceError chung, không đưa chi tiết mạng vào thông báo', async () => {
    const kube = new KubeClient({
      baseUrl: 'https://10.0.0.1',
      tokenFile: '/t',
      httpGet: () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.1:443')),
      readText: () => Promise.resolve('t'),
    });
    await expect(kube.json('/x')).rejects.toThrow(/^Không kết nối được Kubernetes API$/);
  });
});

describe('PrometheusClient', () => {
  it('đọc kết quả range, NaN -> null, lỗi HTTP -> SourceError', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'success',
          data: { result: [{ metric: { pod: 'backend-1-abcde' }, values: [[1, '0.5'], [2, 'NaN']] }] },
        }),
      ),
    );
    const prom = new PrometheusClient('http://prom:9090/', 1000, fetchImpl);
    await expect(prom.range('up', 0, 60, 15)).resolves.toEqual([
      { labels: { pod: 'backend-1-abcde' }, points: [[1, 0.5], [2, null]] },
    ]);
    expect(String(fetchImpl.mock.calls[0]![0])).toBe('http://prom:9090/api/v1/query_range?query=up&start=0&end=60&step=15');
    fetchImpl.mockResolvedValueOnce(new Response('x', { status: 503 }));
    await expect(prom.instant('up')).rejects.toThrow('Prometheus trả HTTP 503');
  });

  it('cộng chuỗi theo Pod thành chuỗi theo thành phần', () => {
    expect(
      byComponent(
        [
          { labels: { pod: 'backend-1a2b3c4d5e-aaaaa' }, points: [[1, 0.1], [2, 0.2]] },
          { labels: { pod: 'backend-1a2b3c4d5e-bbbbb' }, points: [[1, 0.1], [2, null]] },
          { labels: { pod: 'postgres-0' }, points: [[2, 0.05]] },
        ],
        1000,
      ),
    ).toEqual([
      { name: 'backend', points: [[1, 200], [2, 200]] },
      { name: 'postgres', points: [[1, null], [2, 50]] },
    ]);
  });
});

// --- OpsMonitor với nguồn giả -------------------------------------------------------------------

const keys = {
  pending: 'q:pending',
  inflight: 'q:inflight',
  dead: 'q:dead',
  results: 'q:results',
  workerProcessingPrefix: 'q:processing',
  heartbeatPrefix: 'q:hb',
} as unknown as QueueKeys;

function fakeRedis(state: { lists: Record<string, number>; heartbeats: Set<string> }) {
  return {
    llen: (key: string) => Promise.resolve(state.lists[key] ?? 0),
    exists: (key: string) => Promise.resolve(state.heartbeats.has(key) ? 1 : 0),
    scan: (_cursor: string, _m: string, pattern: string) =>
      Promise.resolve([
        '0',
        Object.keys(state.lists).filter((k) => k.startsWith(pattern.replace('*', '')) && (state.lists[k] ?? 0) > 0),
      ]),
  } as unknown as Redis;
}

function fakePool(rows: { activity: object[] }) {
  return {
    query: (sql: string) => {
      if (sql.includes('count(*) FILTER')) {
        return Promise.resolve({
          rows: [{ now: new Date(), queued: '2', running: '1', finished_1h: '5', retried_1h: '1', system_errors_1h: '0' }],
        });
      }
      if (sql.includes('LIMIT 200')) return Promise.resolve({ rows: rows.activity });
      return Promise.resolve({ rows: [] });
    },
  } as unknown as Pool;
}

function collect() {
  const snapshots: OpsSnapshot[] = [];
  const events: OpsEvent[] = [];
  const listener: OpsListener = {
    snapshot: (s) => snapshots.push(s),
    events: (e) => events.push(...e),
    charts: () => undefined,
  };
  return { listener, snapshots, events };
}

describe('OpsMonitor', () => {
  const logger = pino({ level: 'silent' });

  function kubeFrom(responses: Record<string, unknown>) {
    return new KubeClient({
      baseUrl: 'https://k8s',
      tokenFile: '/t',
      readText: () => Promise.resolve('t'),
      httpGet: (url) => {
        const path = url.replace('https://k8s', '').split('?')[0]!;
        if (path in responses) return Promise.resolve({ status: 200, body: JSON.stringify(responses[path]) });
        return Promise.resolve({ status: 404, body: '' });
      },
    });
  }

  it('gom Pod, workload, chế độ co giãn, hàng đợi; một nguồn lỗi không làm hỏng các nguồn khác', async () => {
    const kube = kubeFrom({
      '/api/v1/namespaces/cloudjudge-judge/pods': {
        items: [
          {
            metadata: { name: 'grading-worker-abc12345-xyz12', namespace: 'cloudjudge-judge' },
            status: { phase: 'Running', containerStatuses: [{ name: 'w', ready: true, restartCount: 0 }] },
          },
        ],
      },
      '/apis/apps/v1/namespaces/cloudjudge-judge/deployments': {
        items: [{ metadata: { name: 'grading-worker' }, spec: { replicas: 1 }, status: { readyReplicas: 1, availableReplicas: 1 } }],
      },
      '/api/v1/namespaces/cloudjudge-judge/events': {
        items: [
          {
            metadata: { name: 'e1', uid: 'e1' },
            type: 'Warning',
            reason: 'BackOff',
            message: 'Back-off restarting',
            involvedObject: { kind: 'Pod', name: 'p', namespace: 'cloudjudge-judge' },
            lastTimestamp: new Date().toISOString(),
          },
        ],
      },
    });
    const monitor = new OpsMonitor({
      kube,
      prometheus: null,
      pool: fakePool({ activity: [] }),
      redis: fakeRedis({ lists: { 'q:pending': 4 }, heartbeats: new Set() }),
      keys,
      namespaces: ['cloudjudge-judge'],
      intervalMs: 3000,
      instance: 'backend-test',
      logger,
      vault: { encryption: 'off', transitMount: 'transit' },
    });
    const sink = collect();
    const unsubscribe = monitor.subscribe(sink.listener);
    monitor.stop(); // chỉ test tick() thủ công
    await monitor.tick();
    await monitor.tick();
    unsubscribe();

    const s = sink.snapshots.at(-1)!;
    expect(s.pods).toHaveLength(1);
    expect(s.autoscaling).toMatchObject({ mode: 'fixed', worker: { desired: 1, ready: 1 } });
    expect(s.grading).toMatchObject({ queue: { pending: 4 }, db: { queued: 2, running: 1 } });
    expect(s.sources.kubernetes.ok).toBe(true);
    expect(s.sources.prometheus).toMatchObject({ ok: false, configured: false });
    expect(s.vault).toMatchObject({ installed: false, encryption: 'off' });
    expect(s.gatekeeper).toMatchObject({ installed: false });
    // Sự kiện BackOff chỉ được đẩy một lần dù xuất hiện ở cả hai chu kỳ
    expect(sink.events.filter((e) => e.title === 'Container lỗi, chờ khởi động lại')).toHaveLength(1);
  });

  it('Worker mất heartbeat khi giữ job -> cảnh báo; job được trả về -> sự kiện phục hồi', async () => {
    const state = { lists: { 'q:processing:w1': 1 } as Record<string, number>, heartbeats: new Set(['q:hb:w1']) };
    const monitor = new OpsMonitor({
      kube: null,
      prometheus: null,
      pool: fakePool({ activity: [] }),
      redis: fakeRedis(state),
      keys,
      namespaces: [],
      intervalMs: 3000,
      instance: 'b',
      logger,
      vault: { encryption: 'off', transitMount: 'transit' },
    });
    const sink = collect();
    monitor.subscribe(sink.listener);
    monitor.stop();
    await monitor.tick(); // w1 sống, giữ 1 job
    state.heartbeats.clear();
    await monitor.tick(); // w1 chết
    await monitor.tick(); // không lặp cảnh báo
    state.lists['q:processing:w1'] = 0;
    state.lists['q:pending'] = 1;
    await monitor.tick(); // reaper trả job về
    expect(sink.events.map((e) => e.title)).toEqual([
      'Worker mất heartbeat khi đang giữ job',
      'Đã phục hồi job của Worker chết',
    ]);
    expect(sink.snapshots.at(-1)!.sources.kubernetes).toMatchObject({ ok: false, configured: false });
  });

  it('bài nộp mới sau chu kỳ đầu -> sự kiện chấm bài; nhiều bài thì gộp một dòng', async () => {
    const activity: object[] = [];
    const monitor = new OpsMonitor({
      kube: null,
      prometheus: null,
      pool: fakePool({ activity }),
      redis: fakeRedis({ lists: {}, heartbeats: new Set() }),
      keys,
      namespaces: [],
      intervalMs: 3000,
      instance: 'b',
      logger,
      vault: { encryption: 'off', transitMount: 'transit' },
    });
    const sink = collect();
    monitor.subscribe(sink.listener);
    monitor.stop();
    await monitor.tick();
    const t = new Date(Date.now() + 1000);
    activity.push({
      id: '11111111-2222-3333-4444-555555555555',
      slug: 'sample-sum',
      language: 'python',
      status: 'accepted',
      attempt: 2,
      worker_id: 'w1',
      created_at: t,
      started_at: t,
      finished_at: new Date(t.getTime() + 1200),
    });
    await monitor.tick();
    expect(sink.events.at(-1)).toMatchObject({
      source: 'grading',
      title: 'Chấm xong',
      detail: '#11111111 sample-sum (python): accepted, chấm 1.2 s, w1, lần 2',
    });
  });
});

// --- Route SSE ------------------------------------------------------------------------------------

describe('GET /admin/ops/stream', () => {
  const tokens = new TokenService('x'.repeat(40), '1h');
  const pool = { query: () => Promise.resolve({ rows: [{ role: 'admin', is_active: true }] }) } as unknown as Pool;

  function app(ops?: OpsMonitor) {
    const a = express();
    a.use('/api/v1', createOpsRouter({ tokens, pool, ops }));
    a.use(errorHandler);
    return a;
  }

  it('401 khi chưa đăng nhập, 403 với sinh viên, 503 khi chưa bật', async () => {
    await request(app()).get('/api/v1/admin/ops/stream').expect(401);
    const student = await tokens.sign({ id: 's', role: 'student' });
    await request(app()).get('/api/v1/admin/ops/stream').set('Authorization', `Bearer ${student}`).expect(403);
    const admin = await tokens.sign({ id: 'a', role: 'admin' });
    const res = await request(app()).get('/api/v1/admin/ops/stream').set('Authorization', `Bearer ${admin}`).expect(503);
    expect(res.body.error.message).toContain('OPS_MONITOR_ENABLED');
  });

  it('admin nhận luồng text/event-stream: hello rồi snapshot, đóng khi máy chủ dừng', async () => {
    let captured: OpsListener | null = null;
    const ops = {
      subscribe: (l: OpsListener) => {
        captured = l;
        setTimeout(() => {
          l.snapshot({ at: 'now' } as OpsSnapshot);
          l.close?.();
        }, 20);
        return () => undefined;
      },
    } as unknown as OpsMonitor;
    const admin = await tokens.sign({ id: 'a', role: 'admin' });
    const res = await request(app(ops))
      .get('/api/v1/admin/ops/stream')
      .set('Authorization', `Bearer ${admin}`)
      .buffer(true)
      .parse((r, done) => {
        let text = '';
        r.on('data', (c: Buffer) => (text += c.toString()));
        r.on('end', () => done(null, text));
      })
      .expect(200);
    expect(captured).not.toBeNull();
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.headers['x-accel-buffering']).toBe('no');
    const body = res.body as string;
    expect(body.indexOf('event: hello')).toBeLessThan(body.indexOf('event: snapshot'));
    expect(body).toContain('event: reauth');
  });
});
