import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseStudentCsv } from '../../src/routes/lecturer.js';
import { createHarness, hasInfra, type Harness } from './setup.js';

const password = 'mat-khau-du-dai-123';

interface Job {
  job_id: string;
  submission_id: string;
  attempt: number;
  test_cases: { id: string; order: number }[];
}

describe('parseStudentCsv', () => {
  it('lấy email hoặc mã SV mỗi dòng, bỏ tiêu đề và dòng trống', () => {
    const csv = 'STT,Họ tên,Email,MSSV\n1,An,an@sv.edu,SV001\n2,"Bình",,SV002\n\n3,Không có gì,,\n';
    expect(parseStudentCsv(csv)).toEqual(['an@sv.edu', 'SV002']);
  });
});

describe.skipIf(!hasInfra)('giảng viên & quản trị (GĐ5)', () => {
  let h: Harness;
  const token: Record<string, string> = {};
  const userId: Record<string, string> = {};
  let problemId: string;
  let course1: string;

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
    del: (url: string) => request(h.app).delete(`/api/v1${url}`).set('Authorization', `Bearer ${token[who]}`),
  });

  async function addUser(name: string, role: string, studentCode?: string) {
    const email = `${name}@example.edu`;
    const reg = await request(h.app)
      .post('/api/v1/auth/register')
      .send({ email, password, fullName: name, ...(studentCode ? { studentCode } : {}) });
    userId[name] = reg.body.user.id;
    if (role !== 'student') await h.pool.query('UPDATE users SET role = $2 WHERE id = $1', [userId[name], role]);
    token[name] = (await request(h.app).post('/api/v1/auth/login').send({ email, password })).body.accessToken;
  }

  /** Relay đẩy mọi sự kiện outbox chưa gửi; lấy job của đúng bài nộp, bỏ phần còn lại khỏi pending. */
  async function takeJob(submissionId: string): Promise<Job> {
    while ((await h.relay.publishOnce()) > 0);
    const jobs = (await h.redis.lrange(h.keys.pending, 0, -1)).map((raw) => JSON.parse(raw) as Job);
    await h.redis.del(h.keys.pending);
    const job = jobs.find((j) => j.submission_id === submissionId);
    expect(job).toBeDefined();
    return job!;
  }

  /** Nộp bài trong lớp, đẩy job qua relay, trả job Worker nhận được. */
  async function submitInCourse(who: string, courseId: string): Promise<Job> {
    const res = await api(who).post('/submissions', {
      problemId,
      language: 'python',
      sourceCode: 'print(1)',
      courseId,
    });
    expect(res.status).toBe(202);
    return takeJob(res.body.id);
  }

  /** Giả lập Worker gửi `completed`. */
  async function complete(job: Job, verdict: string, score: number) {
    const now = new Date().toISOString();
    return h.consumer.apply(
      JSON.stringify({
        schema_version: '1.0',
        event: 'completed',
        job_id: job.job_id,
        submission_id: job.submission_id,
        attempt: job.attempt,
        worker_id: 'worker-gd5',
        emitted_at: now,
        verdict,
        score,
        passed_count: verdict === 'accepted' ? 3 : 1,
        total_count: 3,
        max_time_ms: 10,
        max_memory_kb: 2000,
        compile_output: null,
        system_message: null,
        started_at: now,
        finished_at: now,
        test_results: job.test_cases.map((t) => ({
          test_case_id: t.id,
          order: t.order,
          verdict: verdict === 'accepted' || t.order === 1 ? 'accepted' : 'wrong_answer',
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
    await addUser('gvA', 'lecturer');
    await addUser('gvB', 'lecturer');
    await addUser('admin1', 'admin');
    await addUser('sv1', 'student', 'SV001');
    await addUser('sv2', 'student', 'SV002');
    await addUser('sv3', 'student', 'SV003');
    problemId = (await h.pool.query<{ id: string }>(`SELECT id FROM problems WHERE slug = 'sample-sum'`)).rows[0]!
      .id;
  });

  afterAll(async () => {
    await h?.close();
  });

  describe('lớp học và phân quyền (5.1)', () => {
    it('giảng viên tạo lớp; chỉ thấy lớp của mình; sinh viên bị 403', async () => {
      const c1 = await api('gvA').post('/lecturer/courses', { code: 'CTDL-01', name: 'Cấu trúc dữ liệu' });
      expect(c1.status).toBe(201);
      course1 = c1.body.id;
      expect((await api('gvB').post('/lecturer/courses', { code: 'OOP-02', name: 'Lập trình OOP' })).status).toBe(
        201,
      );
      expect((await api('gvB').post('/lecturer/courses', { code: 'CTDL-01', name: 'Trùng' })).status).toBe(409);

      const listA = await api('gvA').get('/lecturer/courses');
      expect(listA.body.data.map((c: { code: string }) => c.code)).toEqual(['CTDL-01']);
      const listAdmin = await api('admin1').get('/lecturer/courses');
      expect(listAdmin.body.data).toHaveLength(2);
      expect((await api('gvB').get(`/lecturer/courses/${course1}`)).status).toBe(404);
      expect((await api('sv1').get('/lecturer/courses')).status).toBe(403);
    });

    it('thêm sinh viên theo email / mã SV / CSV; lớp người khác -> 404', async () => {
      const add = await api('gvA').post(`/lecturer/courses/${course1}/students`, {
        identifiers: ['SV1@example.edu', 'SV002', 'khong-co@example.edu'],
      });
      expect(add.status).toBe(200);
      expect(add.body).toEqual({
        added: ['SV1@example.edu', 'SV002'],
        alreadyMember: [],
        inactive: [],
        notFound: ['khong-co@example.edu'],
      });
      const again = await api('gvA').post(`/lecturer/courses/${course1}/students`, {
        csv: 'email\nsv1@example.edu\n',
      });
      expect(again.body.alreadyMember).toEqual(['sv1@example.edu']);
      // Giảng viên không được thêm vào lớp như sinh viên
      const lecturerAsStudent = await api('gvA').post(`/lecturer/courses/${course1}/students`, {
        identifiers: ['gvB@example.edu'],
      });
      expect(lecturerAsStudent.body.notFound).toEqual(['gvB@example.edu']);

      const students = await api('gvA').get(`/lecturer/courses/${course1}/students`);
      expect(students.body.data.map((s: { studentCode: string }) => s.studentCode).sort()).toEqual(['SV001', 'SV002']);
      expect((await api('gvB').get(`/lecturer/courses/${course1}/students`)).status).toBe(404);
      expect(
        (await api('gvB').post(`/lecturer/courses/${course1}/students`, { identifiers: ['SV003'] })).status,
      ).toBe(404);
    });


    it('sinh viên bị khoá: báo riêng ở `inactive`, không gộp vào "không tìm thấy" và không được thêm vào lớp', async () => {
      await addUser('svLocked', 'student', 'SV099');
      await h.pool.query('UPDATE users SET is_active = false WHERE id = $1', [userId['svLocked']]);
      const res = await api('gvA').post(`/lecturer/courses/${course1}/students`, {
        identifiers: ['SV099', 'svLocked@example.edu', 'khong-co@example.edu'],
      });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        added: [],
        alreadyMember: [],
        inactive: ['SV099', 'svLocked@example.edu'],
        notFound: ['khong-co@example.edu'],
      });
      const members = await h.pool.query(
        `SELECT 1 FROM course_members WHERE course_id = $1 AND user_id = $2`,
        [course1, userId['svLocked']],
      );
      expect(members.rowCount).toBe(0);
    });
    it('giao bài; chỉ thành viên nộp được trong thời gian mở', async () => {
      const due = new Date(Date.now() + 86_400_000).toISOString();
      const assign = await api('gvA').put(`/lecturer/courses/${course1}/problems/${problemId}`, { dueAt: due });
      expect(assign.status).toBe(200);
      const list = await api('gvA').get(`/lecturer/courses/${course1}/problems`);
      expect(list.body.data[0]).toMatchObject({ slug: 'sample-sum', dueAt: due });

      const outsider = await api('sv3').post('/submissions', {
        problemId,
        language: 'python',
        sourceCode: 'print(1)',
        courseId: course1,
      });
      expect(outsider.status).toBe(403);

      const future = new Date(Date.now() + 3_600_000).toISOString();
      await api('gvA').put(`/lecturer/courses/${course1}/problems/${problemId}`, { opensAt: future, dueAt: due });
      const early = await api('sv1').post('/submissions', {
        problemId,
        language: 'python',
        sourceCode: 'print(1)',
        courseId: course1,
      });
      expect(early.status).toBe(403);
      expect(early.body.error.message).toMatch(/chưa đến thời gian mở/);
      await api('gvA').put(`/lecturer/courses/${course1}/problems/${problemId}`, { dueAt: due });
    });
  });

  describe('theo dõi bài nộp và thống kê (5.1, 5.2)', () => {
    let sv1First: Job;

    beforeAll(async () => {
      sv1First = await submitInCourse('sv1', course1);
      await complete(sv1First, 'wrong_answer', 50);
      await complete(await submitInCourse('sv1', course1), 'accepted', 100);
      await complete(await submitInCourse('sv2', course1), 'wrong_answer', 25);
      // Bài nộp không gắn lớp: không được tính vào lớp
      const free = await api('sv2').post('/submissions', { problemId, language: 'python', sourceCode: 'print(2)' });
      expect(free.status).toBe(202);
    });

    it('giảng viên thấy bài nộp của lớp mình, giảng viên khác thì không', async () => {
      const subs = await api('gvA').get(`/lecturer/courses/${course1}/submissions?pageSize=50`);
      expect(subs.status).toBe(200);
      expect(subs.body.meta.total).toBe(3);
      expect(new Set(subs.body.data.map((s: { student: { email: string } }) => s.student.email))).toEqual(
        new Set(['sv1@example.edu', 'sv2@example.edu']),
      );
      expect((await api('gvB').get(`/lecturer/courses/${course1}/submissions`)).status).toBe(404);
      expect((await api('gvA').get(`/submissions/${sv1First.submission_id}`)).status).toBe(200);
      expect((await api('gvB').get(`/submissions/${sv1First.submission_id}`)).status).toBe(404);
      const filtered = await api('gvA').get(
        `/lecturer/courses/${course1}/submissions?userId=${userId['sv2']}&status=wrong_answer`,
      );
      expect(filtered.body.meta.total).toBe(1);
    });

    it('thống kê khớp truy vấn SQL kiểm chứng độc lập (5.2)', async () => {
      const stats = await api('gvA').get(`/lecturer/courses/${course1}/stats`);
      expect(stats.status).toBe(200);

      // Kiểm chứng độc lập: tính lại từ bảng gốc, không dùng truy vấn của API
      const independent = await h.pool.query<{ user_id: string; best: string; solved: boolean }>(
        `SELECT user_id, max(score) AS best, bool_or(status = 'accepted') AS solved
         FROM submissions WHERE course_id = $1 AND problem_id = $2 AND score IS NOT NULL
         GROUP BY user_id`,
        [course1, problemId],
      );
      const bests = independent.rows.map((r) => Number(r.best));
      const avg = Math.round((bests.reduce((a, b) => a + b, 0) / bests.length) * 100) / 100;
      expect(stats.body.problems).toEqual([
        {
          problemId,
          slug: 'sample-sum',
          title: expect.any(String),
          attempted: independent.rows.length,
          solved: independent.rows.filter((r) => r.solved).length,
          submissions: 3,
          avgBestScore: avg,
        },
      ]);
      expect(avg).toBe(62.5); // (100 + 25) / 2

      const byUser = Object.fromEntries(
        stats.body.students.map((s: { userId: string }) => [s.userId, s]),
      ) as Record<string, { solved: number; progress: number; averageScore: number }>;
      expect(byUser[userId['sv1']!]).toMatchObject({ solved: 1, progress: 100, averageScore: 100 });
      expect(byUser[userId['sv2']!]).toMatchObject({ solved: 0, progress: 0, averageScore: 25 });

      const counts = Object.fromEntries(
        stats.body.scoreDistribution.map((b: { from: number; count: number }) => [b.from, b.count]),
      );
      expect(counts).toMatchObject({ 20: 1, 90: 1 });
      expect(stats.body.scoreDistribution.reduce((s: number, b: { count: number }) => s + b.count, 0)).toBe(
        bests.length,
      );
    });
  });

  describe('quản lý đề và test case', () => {
    let draftId: string;

    it('tác giả sửa giới hạn / thêm test -> tăng version; người khác bị 403', async () => {
      const created = await api('gvA').post('/problems', {
        slug: 'binh-phuong',
        title: 'Bình phương',
        statementMd: 'In n*n',
        difficulty: 'easy',
        testCases: [{ input: '2\n', expectedOutput: '4\n', isSample: true }],
      });
      expect(created.status).toBe(201);
      draftId = created.body.id;
      const version = async () =>
        (await h.pool.query<{ version: number }>('SELECT version FROM problems WHERE id = $1', [draftId])).rows[0]!
          .version;

      expect((await api('gvA').patch(`/problems/${draftId}`, { title: 'Bình phương số' })).status).toBe(200);
      expect(await version()).toBe(1); // đổi tiêu đề không ảnh hưởng chấm
      expect((await api('gvA').patch(`/problems/${draftId}`, { timeLimitMs: 2000 })).body.timeLimitMs).toBe(2000);
      expect(await version()).toBe(2);
      expect((await api('gvA').patch(`/problems/${draftId}`, { checker: 'float' })).status).toBe(400);

      const added = await api('gvA').post(`/problems/${draftId}/test-cases`, {
        input: '3\n',
        expectedOutput: '9\n',
      });
      expect(added.status).toBe(201);
      expect(added.body).toMatchObject({ order: 2, isSample: false, problemVersion: 3 });
      const edited = await api('gvA').put(`/problems/${draftId}/test-cases/${added.body.id}`, { weight: 5 });
      expect(edited.body).toMatchObject({ weight: 5, problemVersion: 4 });
      const all = await api('gvA').get(`/problems/${draftId}/test-cases`);
      expect(all.body.data).toHaveLength(2);

      expect((await api('gvB').patch(`/problems/${draftId}`, { title: 'X' })).status).toBe(403);
      expect((await api('gvB').get(`/problems/${draftId}/test-cases`)).status).toBe(403);
      expect((await api('sv1').get(`/problems/${draftId}/test-cases`)).status).toBe(403);
      expect((await api('admin1').patch(`/problems/${draftId}`, { isPublished: true })).status).toBe(200);
    });

    it('xoá test (không được xoá test cuối cùng); xoá đề chưa có bài nộp, ẩn đề đã có bài nộp', async () => {
      const tests = (await api('gvA').get(`/problems/${draftId}/test-cases`)).body.data as { id: string }[];
      expect((await api('gvA').del(`/problems/${draftId}/test-cases/${tests[1]!.id}`)).status).toBe(200);
      expect((await api('gvA').del(`/problems/${draftId}/test-cases/${tests[0]!.id}`)).status).toBe(409);
      expect((await api('gvA').del(`/problems/${draftId}`)).body.result).toBe('deleted');
      expect((await api('admin1').del(`/problems/${problemId}`)).body.result).toBe('hidden');
      await h.pool.query('UPDATE problems SET is_published = true WHERE id = $1', [problemId]);
    });
  });

  describe('quản trị (5.3, 5.4)', () => {
    it('chỉ admin vào được /admin', async () => {
      expect((await api('sv1').get('/admin/queue')).status).toBe(403);
      expect((await api('gvA').get('/admin/queue')).status).toBe(403);
    });

    it('độ dài hàng đợi khớp LLEN trên Redis (5.3)', async () => {
      await h.redis.lpush(h.keys.pending, 'a', 'b', 'c');
      await h.redis.lpush(`${h.keys.workerProcessingPrefix}:worker-x`, 'j');
      await h.redis.lpush(h.keys.inflight, 'worker-x');
      const q = await api('admin1').get('/admin/queue');
      expect(q.status).toBe(200);
      expect(q.body.pending).toBe(await h.redis.llen(h.keys.pending));
      expect(q.body.pending).toBe(3);
      expect(q.body.inflight).toBe(1);
      expect(q.body.processing).toEqual([{ workerId: 'worker-x', length: 1 }]);

      const workers = await api('admin1').get('/admin/workers');
      const ids = workers.body.data.map((w: { workerId: string }) => w.workerId);
      expect(ids).toEqual(expect.arrayContaining(['worker-gd5', 'worker-x']));
      expect(workers.body.data.find((w: { workerId: string }) => w.workerId === 'worker-x')).toMatchObject({
        alive: false,
        holdingJobs: 1,
      });
      await h.redis.del(h.keys.pending, `${h.keys.workerProcessingPrefix}:worker-x`, h.keys.inflight);

      const system = await api('admin1').get('/admin/system');
      expect(system.status).toBe(200);
      expect(system.body.windows.map((w: { period: string }) => w.period)).toEqual(['1h', '24h']);
      expect(system.body.users).toMatchObject({ admin: 1, lecturer: 2 });
    });

    it('rejudge tạo attempt mới, kết quả attempt cũ bị bỏ qua, attempt mới được ghi (5.4)', async () => {
      const job = await submitInCourse('sv2', course1);
      await complete(job, 'wrong_answer', 25);
      const busy = await submitInCourse('sv2', course1);
      expect((await api('admin1').post(`/admin/submissions/${busy.submission_id}/rejudge`)).status).toBe(409);
      expect((await api('gvA').post(`/admin/submissions/${job.submission_id}/rejudge`)).status).toBe(403);

      const rejudge = await api('admin1').post(`/admin/submissions/${job.submission_id}/rejudge`);
      expect(rejudge.status).toBe(202);
      expect(rejudge.body).toEqual({ id: job.submission_id, attempt: 2, status: 'queued' });
      const reset = await api('sv2').get(`/submissions/${job.submission_id}`);
      expect(reset.body).toMatchObject({ status: 'queued', attempt: 2, score: null, testResults: [] });

      const job2 = await takeJob(job.submission_id);
      expect(h.contracts.job(job2)).toBe(true);
      expect(job2).toMatchObject({ submission_id: job.submission_id, attempt: 2 });
      expect(job2.job_id).not.toBe(job.job_id);

      expect(await complete(job, 'accepted', 100)).toBe('ignored'); // kết quả muộn của attempt 1
      expect(await complete(job2, 'accepted', 100)).toBe('applied');
      const done = await api('sv2').get(`/submissions/${job.submission_id}`);
      expect(done.body).toMatchObject({ status: 'accepted', attempt: 2, score: 100 });
    });

    it('đưa lại job lỗi: job đọc được -> chấm lại, message hỏng giữ trong dead', async () => {
      const job = await submitInCourse('sv1', course1);
      await complete(job, 'system_error', 0);
      await h.redis.lpush(h.keys.dead, JSON.stringify(job), '{hỏng');
      const list = await api('admin1').get('/admin/dlq');
      expect(list.body.total).toBe(2);
      expect(list.body.data.map((e: { valid: boolean }) => e.valid).sort()).toEqual([false, true]);
      expect(JSON.stringify(list.body)).not.toContain('print(1)'); // không lộ mã nguồn

      const requeue = await api('admin1').post('/admin/dlq/requeue');
      expect(requeue.body.requeued).toEqual([{ submissionId: job.submission_id, attempt: 2 }]);
      expect(requeue.body.skipped).toHaveLength(1);
      expect(await h.redis.lrange(h.keys.dead, 0, -1)).toEqual(['{hỏng']);
      const again = await takeJob(job.submission_id);
      expect(again).toMatchObject({ submission_id: job.submission_id, attempt: 2 });
      await h.redis.del(h.keys.dead);
    });

    it('đổi role, khoá tài khoản; không tự khoá mình', async () => {
      expect((await api('admin1').patch(`/admin/users/${userId['admin1']}`, { isActive: false })).status).toBe(409);
      const locked = await api('admin1').patch(`/admin/users/${userId['sv3']}`, { isActive: false });
      expect(locked.body).toMatchObject({ isActive: false, role: 'student' });
      const login = await request(h.app)
        .post('/api/v1/auth/login')
        .send({ email: 'sv3@example.edu', password });
      expect(login.status).toBe(401);
      expect((await api('sv3').get('/auth/me')).status).toBe(401);
      const promoted = await api('admin1').patch(`/admin/users/${userId['sv2']}`, { role: 'lecturer' });
      expect(promoted.body.role).toBe('lecturer');
      const search = await api('admin1').get('/admin/users?role=lecturer&search=gv');
      expect(search.body.meta.total).toBe(2);
    });
  });
});
