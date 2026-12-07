import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, hasInfra, type Harness } from './setup.js';

const password = 'mat-khau-du-dai-123';

async function registerAndLogin(h: Harness, email: string): Promise<string> {
  await request(h.app)
    .post('/api/v1/auth/register')
    .send({ email, password, fullName: 'Sinh viên thử' })
    .expect(201);
  const res = await request(h.app).post('/api/v1/auth/login').send({ email, password }).expect(200);
  return res.body.accessToken as string;
}

describe.skipIf(!hasInfra)('API với PostgreSQL + Redis thật', () => {
  let h: Harness;
  let student: string;
  let lecturer: string;
  let problemId: string;

  beforeAll(async () => {
    h = await createHarness();
    student = await registerAndLogin(h, 'sv1@example.edu');
    await registerAndLogin(h, 'gv1@example.edu');
    await h.pool.query(`UPDATE users SET role = 'lecturer' WHERE email = 'gv1@example.edu'`);
    // Token cũ mang role student; đăng nhập lại để lấy role mới
    lecturer = (
      await request(h.app).post('/api/v1/auth/login').send({ email: 'gv1@example.edu', password })
    ).body.accessToken;
    const { rows } = await h.pool.query<{ id: string }>(`SELECT id FROM problems WHERE slug = 'sample-sum'`);
    problemId = rows[0]!.id;
  });

  afterAll(async () => {
    await h?.close();
  });

  describe('xác thực (2.1)', () => {
    it('đăng ký -> đăng nhập -> /auth/me; mật khẩu lưu dạng argon2id', async () => {
      const me = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${student}`);
      expect(me.status).toBe(200);
      expect(me.body.user).toMatchObject({ email: 'sv1@example.edu', role: 'student' });
      expect(me.body.user.passwordHash).toBeUndefined();
      const { rows } = await h.pool.query<{ password_hash: string }>(
        `SELECT password_hash FROM users WHERE email = 'sv1@example.edu'`,
      );
      expect(rows[0]!.password_hash).toMatch(/^\$argon2id\$/);
    });

    it('email trùng -> 409, sai mật khẩu -> 401, thiếu token -> 401', async () => {
      const dup = await request(h.app)
        .post('/api/v1/auth/register')
        .send({ email: 'SV1@example.edu', password, fullName: 'Trùng' });
      expect(dup.status).toBe(409);
      const bad = await request(h.app)
        .post('/api/v1/auth/login')
        .send({ email: 'sv1@example.edu', password: 'sai-mat-khau' });
      expect(bad.status).toBe(401);
      const unknown = await request(h.app)
        .post('/api/v1/auth/login')
        .send({ email: 'khong-co@example.edu', password });
      expect(unknown.status).toBe(401);
      expect(unknown.body.error.message).toBe(bad.body.error.message);
      expect((await request(h.app).get('/api/v1/auth/me')).status).toBe(401);
      const forged = await request(h.app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.');
      expect(forged.status).toBe(401);
    });

    it('dữ liệu đăng ký sai -> 400 kèm lỗi theo trường', async () => {
      const res = await request(h.app)
        .post('/api/v1/auth/register')
        .send({ email: 'khong-phai-email', password: '123', fullName: '' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      const fields = (res.body.error.details as { field: string }[]).map((d) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['email', 'password', 'fullName']));
    });
  });

  describe('đề bài (2.2–2.4)', () => {
    const newProblem = {
      slug: 'nhan-doi',
      title: 'Nhân đôi số',
      statementMd: 'In ra 2n.',
      difficulty: 'medium',
      isPublished: false,
      testCases: [
        { input: '1\n', expectedOutput: '2\n', isSample: true },
        { input: '21\n', expectedOutput: '42\n' },
      ],
    };

    it('sinh viên tạo đề -> 403; giảng viên tạo được', async () => {
      const denied = await request(h.app)
        .post('/api/v1/problems')
        .set('Authorization', `Bearer ${student}`)
        .send(newProblem);
      expect(denied.status).toBe(403);
      const ok = await request(h.app)
        .post('/api/v1/problems')
        .set('Authorization', `Bearer ${lecturer}`)
        .send(newProblem);
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ slug: 'nhan-doi', isPublished: false });
      const again = await request(h.app)
        .post('/api/v1/problems')
        .set('Authorization', `Bearer ${lecturer}`)
        .send(newProblem);
      expect(again.status).toBe(409);
    });

    it('lọc theo độ khó, tìm theo tiêu đề; sinh viên không thấy bản nháp', async () => {
      const asLecturer = await request(h.app)
        .get('/api/v1/problems?difficulty=medium')
        .set('Authorization', `Bearer ${lecturer}`);
      expect(asLecturer.body.data.map((p: { slug: string }) => p.slug).sort()).toEqual(['balanced-parentheses','nhan-doi','prime','second-largest']);
      const asStudent = await request(h.app)
        .get('/api/v1/problems?difficulty=medium')
        .set('Authorization', `Bearer ${student}`);
      expect(asStudent.body.data.map((p: {slug:string})=>p.slug).sort()).toEqual(['balanced-parentheses','prime','second-largest']);
      const search = await request(h.app)
        .get('/api/v1/problems?search=t%E1%BB%95ng') // "tổng"
        .set('Authorization', `Bearer ${student}`);
      expect(search.body.data.map((p: { slug: string }) => p.slug).sort()).toEqual(['array-sum','digit-sum','sample-sum','sum-n']);
      expect(search.body.meta).toEqual({ page: 1, pageSize: 20, total: 4 });
      const wildcard = await request(h.app)
        .get('/api/v1/problems?search=%25')
        .set('Authorization', `Bearer ${student}`);
      expect(wildcard.body.data).toEqual([]);
      expect(
        (await request(h.app).get('/api/v1/problems/nhan-doi').set('Authorization', `Bearer ${student}`))
          .status,
      ).toBe(404);
    });

    it('chi tiết đề chỉ có test mẫu, không lộ test ẩn (2.4)', async () => {
      const res = await request(h.app)
        .get('/api/v1/problems/sample-sum')
        .set('Authorization', `Bearer ${student}`);
      expect(res.status).toBe(200);
      expect(res.body.samples).toHaveLength(1);
      const hidden = await h.pool.query<{ input: string; expected_output: string }>(
        `SELECT input, expected_output FROM test_cases t JOIN problems p ON p.id = t.problem_id
         WHERE p.slug = 'sample-sum' AND NOT t.is_sample`,
      );
      expect(hidden.rows.length).toBeGreaterThan(0);
      const text = JSON.stringify(res.body);
      for (const t of hidden.rows) {
        expect(text).not.toContain(JSON.stringify(t.input).slice(1, -1));
        expect(text).not.toContain(JSON.stringify(t.expected_output).slice(1, -1));
      }
    });
  });

  describe('nộp bài và chấm (luồng GĐ4)', () => {
    const source = 'a, b = map(int, input().split())\nprint(a + b)\n';

    it('POST /submissions -> 202 queued; relay đẩy job đúng hợp đồng vào pending', async () => {
      const res = await request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId, language: 'python', sourceCode: source });
      expect(res.status).toBe(202);
      expect(res.body.status).toBe('queued');

      expect(await h.relay.publishOnce()).toBe(1);
      expect(await h.relay.publishOnce()).toBe(0);
      const raw = await h.redis.rpop(h.keys.pending);
      const job = JSON.parse(raw!);
      expect(h.contracts.job(job)).toBe(true);
      expect(job).toMatchObject({ submission_id: res.body.id, attempt: 1, language: 'python' });
      expect(job.test_cases).toHaveLength(3); // gửi cả test ẩn cho Worker
    });

    it('nhận started rồi completed -> CSDL cập nhật; message trùng/sai thứ tự bị bỏ qua', async () => {
      const res = await request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId, language: 'python', sourceCode: source });
      await h.relay.publishOnce();
      const job = JSON.parse((await h.redis.rpop(h.keys.pending))!);
      const base = {
        schema_version: '1.0',
        job_id: job.job_id,
        submission_id: job.submission_id,
        attempt: 1,
        worker_id: 'worker-test',
      };
      const started = { ...base, event: 'started', emitted_at: new Date().toISOString() };
      const completed = {
        ...base,
        event: 'completed',
        emitted_at: new Date().toISOString(),
        verdict: 'wrong_answer',
        score: 25,
        passed_count: 1,
        total_count: 3,
        max_time_ms: 12,
        max_memory_kb: 3000,
        compile_output: null,
        system_message: null,
        started_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
        test_results: job.test_cases.map((t: { id: string; order: number }) => ({
          test_case_id: t.id,
          order: t.order,
          verdict: t.order === 1 ? 'accepted' : 'wrong_answer',
          time_ms: 10 + t.order,
          memory_kb: 3000,
          exit_code: 0,
          signal: null,
          message: null,
        })),
      };
      expect(await h.consumer.apply(JSON.stringify(started))).toBe('applied');
      const running = await request(h.app)
        .get(`/api/v1/submissions/${res.body.id}`)
        .set('Authorization', `Bearer ${student}`);
      expect(running.body.status).toBe('running');

      expect(await h.consumer.apply(JSON.stringify(completed))).toBe('applied');
      expect(await h.consumer.apply(JSON.stringify(completed))).toBe('ignored');
      expect(await h.consumer.apply(JSON.stringify(started))).toBe('ignored');
      expect(await h.consumer.apply('{"khong": "hop le"}')).toBe('invalid');
      expect(await h.consumer.apply('not json')).toBe('invalid');

      const done = await request(h.app)
        .get(`/api/v1/submissions/${res.body.id}`)
        .set('Authorization', `Bearer ${student}`);
      expect(done.body).toMatchObject({
        status: 'wrong_answer',
        score: 25,
        passedCount: 1,
        totalCount: 3,
        maxTimeMs: 12,
      });
      expect(done.body.testResults.map((t: { verdict: string }) => t.verdict)).toEqual([
        'accepted',
        'wrong_answer',
        'wrong_answer',
      ]);
      expect(JSON.stringify(done.body)).not.toContain('input');

      const history = await request(h.app)
        .get(`/api/v1/submissions?status=wrong_answer`)
        .set('Authorization', `Bearer ${student}`);
      expect(history.body.data.map((s: { id: string }) => s.id)).toEqual([res.body.id]);
    });

    it('vòng nhận kết quả: BLMOVE -> ghi CSDL -> LREM khỏi results:processing', async () => {
      const res = await request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId, language: 'c', sourceCode: 'int main(){return 0;}' });
      await h.relay.publishOnce();
      const job = JSON.parse((await h.redis.rpop(h.keys.pending))!);
      await h.redis.lpush(
        h.keys.results,
        JSON.stringify({
          schema_version: '1.0',
          event: 'completed',
          job_id: job.job_id,
          submission_id: job.submission_id,
          attempt: 1,
          worker_id: 'worker-test',
          emitted_at: new Date().toISOString(),
          verdict: 'compile_error',
          score: 0,
          passed_count: 0,
          total_count: 3,
          max_time_ms: null,
          max_memory_kb: null,
          compile_output: 'lỗi biên dịch',
          system_message: null,
          started_at: new Date().toISOString(),
          finished_at: new Date().toISOString(),
          test_results: [],
        }),
      );
      const stop = new AbortController();
      const loop = h.consumer.start(stop.signal, 1);
      let status = 'queued';
      for (let i = 0; i < 40 && status === 'queued'; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
        const { rows } = await h.pool.query<{ status: string }>('SELECT status FROM submissions WHERE id = $1', [
          res.body.id,
        ]);
        status = rows[0]!.status;
      }
      stop.abort();
      await loop;
      expect(status).toBe('compile_error');
      expect(await h.redis.llen(h.keys.results)).toBe(0);
      expect(await h.redis.llen(`${h.keys.resultsProcessingPrefix}:backend-test`)).toBe(0);
    });

    it('người khác không xem được bài nộp (404), ngôn ngữ/kích thước sai bị chặn', async () => {
      const other = await registerAndLogin(h, 'sv2@example.edu');
      const res = await request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId, language: 'cpp', sourceCode: 'int main(){}' });
      const peek = await request(h.app)
        .get(`/api/v1/submissions/${res.body.id}`)
        .set('Authorization', `Bearer ${other}`);
      expect(peek.status).toBe(404);
      const tooBig = await request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId, language: 'python', sourceCode: 'x'.repeat(65_537) });
      expect(tooBig.status).toBe(413);
      await h.pool.query(`UPDATE problems SET allowed_languages = '{python}' WHERE id = $1`, [problemId]);
      const lang = await request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId, language: 'c', sourceCode: 'int main(){}' });
      await h.pool.query(`UPDATE problems SET allowed_languages = '{c,cpp,python}' WHERE id = $1`, [problemId]);
      expect(lang.status).toBe(400);
      const missing = await request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId: '00000000-0000-4000-8000-000000000000', language: 'c', sourceCode: 'x' });
      expect(missing.status).toBe(404);
    });
  });

  describe('độ bền', () => {
    it('does not log payload disguised as a submission identifier in an invalid result', async () => {
      const { ResultConsumer } = await import('../../src/services/result-consumer.js');
      const { pino } = await import('pino');
      let logs = '';
      const logger = pino({ level: 'warn' }, { write: (chunk: string) => { logs += chunk; } });
      const consumer = new ResultConsumer(h.pool, h.redis, h.redis, h.keys, 'log-test', h.contracts.result, logger);
      const canary = 'CANARY_PRIVATE_SOURCE_TOKEN';
      expect(await consumer.apply(JSON.stringify({ schema_version: '1.0', event: 'started', submission_id: canary, source_code: canary, input: canary, expected_output: canary }))).toBe('invalid');
      expect(logs).not.toContain(canary);
      expect(logs).toContain('GradingEvent');
    });

    it('replays stale unfinished current attempts only; dry-run does not publish duplicates', async () => {
      const { replayUnfinished } = await import('../../src/services/queue-replay.js');
      const response = await request(h.app).post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId, language: 'python', sourceCode: 'print(1)' }).expect(202);
      const sid = response.body.id as string;
      await h.pool.query(`UPDATE outbox_events SET published_at = now() - interval '3 hours' WHERE aggregate_id = $1`, [sid]);
      const before = await h.pool.query<{ id: string }>('SELECT id FROM outbox_events WHERE aggregate_id = $1', [sid]);
      const oid = before.rows[0]!.id;
      expect(await replayUnfinished(h.pool, 7500)).toContain(oid);
      expect((await h.pool.query('SELECT published_at FROM outbox_events WHERE id=$1', [oid])).rows[0].published_at).not.toBeNull();
      expect(await replayUnfinished(h.pool, 7500, true)).toContain(oid);
      expect((await h.pool.query('SELECT published_at FROM outbox_events WHERE id=$1', [oid])).rows[0].published_at).toBeNull();
      await h.pool.query(`UPDATE outbox_events SET published_at = now() - interval '3 hours' WHERE id=$1`, [oid]);
      await h.pool.query('UPDATE submissions SET attempt = 2 WHERE id=$1', [sid]);
      expect(await replayUnfinished(h.pool, 7500, true)).not.toContain(oid);
      await h.pool.query(`UPDATE submissions SET status = 'accepted', attempt = 1 WHERE id=$1`, [sid]);
      expect(await replayUnfinished(h.pool, 7500, true)).not.toContain(oid);
      await expect(replayUnfinished(h.pool, 10, true)).rejects.toThrow();
    });

    it('Redis lỗi khi relay -> sự kiện outbox còn nguyên, gửi được khi Redis trở lại (4.3)', async () => {
      await request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${student}`)
        .send({ problemId, language: 'python', sourceCode: 'print(1)' });
      const { Redis } = await import('ioredis');
      const deadRedis = new Redis('redis://127.0.0.1:1', {
        lazyConnect: true,
        maxRetriesPerRequest: 0,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      });
      const { OutboxRelay } = await import('../../src/services/outbox-relay.js');
      const { pino } = await import('pino');
      const broken = new OutboxRelay(h.pool, deadRedis, h.keys.pending, pino({ level: 'silent' }));
      await expect(broken.publishOnce()).rejects.toThrow();
      const { rows } = await h.pool.query<{ n: string }>(
        'SELECT count(*) AS n FROM outbox_events WHERE published_at IS NULL',
      );
      expect(Number(rows[0]!.n)).toBeGreaterThan(0);
      expect(await h.relay.publishOnce()).toBeGreaterThan(0);
      await h.redis.del(h.keys.pending);
    });

    it('recovers an orphan job with no inflight marker and no Worker process', async () => {
      const orphan = `${h.keys.workerProcessingPrefix}:worker-gone`;
      const alive = `${h.keys.workerProcessingPrefix}:worker-still-alive`;
      await h.redis.lpush(orphan, 'orphan-job');
      await h.redis.lpush(alive, 'active-job');
      await h.redis.set(`${h.keys.heartbeatPrefix}:worker-still-alive`, '1', 'EX', 30);
      expect(await h.reaper.reapWorkersOnce()).toBe(1);
      expect(await h.redis.rpop(h.keys.pending)).toBe('orphan-job');
      expect(await h.redis.llen(alive)).toBe(1);
      expect(await h.redis.llen(orphan)).toBe(0);
      await h.redis.del(alive);
    });

    it('reaper trả kết quả của Backend đã chết về results, bỏ qua Backend còn heartbeat', async () => {
      const deadKey = `${h.keys.resultsProcessingPrefix}:backend-dead`;
      const aliveKey = `${h.keys.resultsProcessingPrefix}:backend-alive`;
      await h.redis.lpush(deadKey, 'm1', 'm2');
      await h.redis.lpush(aliveKey, 'm3');
      await h.redis.set(`${h.keys.heartbeatPrefix}:backend-alive`, '1', 'EX', 30);
      expect(await h.reaper.reapOnce()).toBe(2);
      expect(await h.redis.lrange(h.keys.results, 0, -1)).toEqual(['m2', 'm1']);
      expect(await h.redis.llen(aliveKey)).toBe(1);
      await h.redis.del(h.keys.results, aliveKey);
    });
  });
});

describe.skipIf(!hasInfra)('giới hạn nộp bài (4.4)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({ rateLimit: 2 });
  });
  afterAll(async () => {
    await h?.close();
  });

  it('nộp quá N bài/phút -> 429 kèm Retry-After', async () => {
    const token = await registerAndLogin(h, 'nhanh@example.edu');
    const { rows } = await h.pool.query<{ id: string }>(`SELECT id FROM problems WHERE slug = 'sample-sum'`);
    const send = () =>
      request(h.app)
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${token}`)
        .send({ problemId: rows[0]!.id, language: 'python', sourceCode: 'print(1)' });
    expect((await send()).status).toBe(202);
    expect((await send()).status).toBe(202);
    const limited = await send();
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });
});
