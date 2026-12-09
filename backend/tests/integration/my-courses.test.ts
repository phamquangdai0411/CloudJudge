import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, hasInfra, type Harness } from './setup.js';

const password = 'mat-khau-du-dai-123';

interface Job {
  job_id: string;
  submission_id: string;
  attempt: number;
  test_cases: { id: string; order: number }[];
}

interface MyProblem {
  slug: string;
  state: string;
  bestScore: number | null;
  solved: boolean;
  submissions: number;
}

describe.skipIf(!hasInfra)('Lớp của tôi (sinh viên)', () => {
  let h: Harness;
  const token: Record<string, string> = {};
  const problem: Record<string, string> = {};
  let course: string;
  let archived: string;

  const api = (who: string) => ({
    get: (url: string) => request(h.app).get(`/api/v1${url}`).set('Authorization', `Bearer ${token[who]}`),
    post: (url: string, body?: object) =>
      request(h.app)
        .post(`/api/v1${url}`)
        .set('Authorization', `Bearer ${token[who]}`)
        .send(body ?? {}),
    put: (url: string, body?: object) =>
      request(h.app)
        .put(`/api/v1${url}`)
        .set('Authorization', `Bearer ${token[who]}`)
        .send(body ?? {}),
    patch: (url: string, body: object) =>
      request(h.app).patch(`/api/v1${url}`).set('Authorization', `Bearer ${token[who]}`).send(body),
  });

  async function addUser(name: string, role: string) {
    const email = `${name}@example.edu`;
    const reg = await request(h.app).post('/api/v1/auth/register').send({ email, password, fullName: name });
    if (role !== 'student') await h.pool.query('UPDATE users SET role = $2 WHERE id = $1', [reg.body.user.id, role]);
    token[name] = (await request(h.app).post('/api/v1/auth/login').send({ email, password })).body.accessToken;
  }

  async function takeJob(submissionId: string): Promise<Job> {
    while ((await h.relay.publishOnce()) > 0);
    const jobs = (await h.redis.lrange(h.keys.pending, 0, -1)).map((raw) => JSON.parse(raw) as Job);
    await h.redis.del(h.keys.pending);
    const job = jobs.find((j) => j.submission_id === submissionId);
    expect(job).toBeDefined();
    return job!;
  }

  async function completeAccepted(job: Job) {
    const now = new Date().toISOString();
    await h.consumer.apply(
      JSON.stringify({
        schema_version: '1.0',
        event: 'completed',
        job_id: job.job_id,
        submission_id: job.submission_id,
        attempt: job.attempt,
        worker_id: 'worker-my-courses',
        emitted_at: now,
        verdict: 'accepted',
        score: 100,
        passed_count: job.test_cases.length,
        total_count: job.test_cases.length,
        max_time_ms: 10,
        max_memory_kb: 2000,
        compile_output: null,
        system_message: null,
        started_at: now,
        finished_at: now,
        test_results: job.test_cases.map((t) => ({
          test_case_id: t.id,
          order: t.order,
          verdict: 'accepted',
          time_ms: 10,
          memory_kb: 2000,
          exit_code: 0,
          signal: null,
          message: null,
        })),
      }),
    );
  }

  beforeAll(async () => {
    h = await createHarness();
    await addUser('gv', 'lecturer');
    await addUser('sv1', 'student');
    await addUser('sv2', 'student');
    const { rows } = await h.pool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM problems WHERE slug IN ('sample-sum', 'array-sum', 'array-max')`,
    );
    for (const r of rows) problem[r.slug] = r.id;
    expect(Object.keys(problem)).toHaveLength(3);

    course = (await api('gv').post('/lecturer/courses', { code: 'MY-01', name: 'Lớp của tôi' })).body.id;
    archived = (await api('gv').post('/lecturer/courses', { code: 'OLD-01', name: 'Lớp cũ' })).body.id;
    for (const id of [course, archived]) {
      await api('gv').post(`/lecturer/courses/${id}/students`, { identifiers: ['sv1@example.edu'] });
    }
    const day = 86_400_000;
    const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
    await api('gv').put(`/lecturer/courses/${course}/problems/${problem['sample-sum']}`, { dueAt: iso(day) });
    await api('gv').put(`/lecturer/courses/${course}/problems/${problem['array-sum']}`, {
      opensAt: iso(day),
      dueAt: iso(2 * day),
    });
    await api('gv').put(`/lecturer/courses/${course}/problems/${problem['array-max']}`, {
      opensAt: iso(-2 * day),
      dueAt: iso(-day),
    });
    await api('gv').patch(`/lecturer/courses/${archived}`, { isArchived: true });
  });

  afterAll(async () => {
    await h?.close();
  });

  it('chỉ liệt kê lớp chưa lưu trữ mà sinh viên là thành viên, kèm số bài đang mở và hạn gần nhất', async () => {
    const res = await api('sv1').get('/courses');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    const c = res.body.data[0];
    expect(c).toMatchObject({ id: course, code: 'MY-01', lecturer: { fullName: 'gv' }, problemCount: 3, openCount: 1 });
    expect(Date.parse(c.nextDueAt)).toBeGreaterThan(Date.now());
    expect((await api('sv2').get('/courses')).body.data).toEqual([]);
  });

  it('không phải thành viên hoặc lớp đã lưu trữ -> 404; id sai -> 400; chưa đăng nhập -> 401', async () => {
    expect((await api('sv2').get(`/courses/${course}`)).status).toBe(404);
    expect((await api('sv1').get(`/courses/${archived}`)).status).toBe(404);
    expect((await api('sv1').get('/courses/khong-phai-uuid')).status).toBe(400);
    expect((await request(h.app).get('/api/v1/courses')).status).toBe(401);
  });

  it('chi tiết lớp: trạng thái theo giờ máy chủ, chưa có bài nộp', async () => {
    const res = await api('sv1').get(`/courses/${course}`);
    expect(res.status).toBe(200);
    const bySlug = Object.fromEntries((res.body.problems as MyProblem[]).map((p) => [p.slug, p]));
    expect(bySlug['sample-sum']).toMatchObject({ state: 'open', bestScore: null, solved: false, submissions: 0 });
    expect(bySlug['array-sum']?.state).toBe('upcoming');
    expect(bySlug['array-max']?.state).toBe('closed');
  });

  it('nộp bài kèm courseId được tính cho lớp: sinh viên và giảng viên cùng thấy', async () => {
    const res = await api('sv1').post('/submissions', {
      problemId: problem['sample-sum'],
      language: 'python',
      sourceCode: 'print(1)',
      courseId: course,
    });
    expect(res.status).toBe(202);
    await completeAccepted(await takeJob(res.body.id));

    const mine = (await api('sv1').get(`/courses/${course}`)).body.problems as MyProblem[];
    expect(mine.find((p) => p.slug === 'sample-sum')).toMatchObject({ bestScore: 100, solved: true, submissions: 1 });

    const subs = await api('gv').get(`/lecturer/courses/${course}/submissions`);
    expect(subs.body.meta.total).toBe(1);
    const stats = await api('gv').get(`/lecturer/courses/${course}/stats`);
    expect(stats.body.problems.find((p: { slug: string }) => p.slug === 'sample-sum')).toMatchObject({
      attempted: 1,
      solved: 1,
      submissions: 1,
    });
  });

  it('bài chưa mở / đã hết hạn / lớp không thuộc -> 403', async () => {
    const send = (who: string, slug: string, courseId: string) =>
      api(who).post('/submissions', { problemId: problem[slug], language: 'python', sourceCode: 'print(1)', courseId });
    expect((await send('sv1', 'array-sum', course)).status).toBe(403);
    expect((await send('sv1', 'array-max', course)).status).toBe(403);
    expect((await send('sv2', 'sample-sum', course)).status).toBe(403);
  });
});
