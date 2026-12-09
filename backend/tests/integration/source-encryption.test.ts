import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pino } from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OutboxRelay } from '../../src/services/outbox-relay.js';
import { PlainSourceVault, VaultTransitVault, VaultUnavailableError } from '../../src/services/source-vault.js';
import { FAKE_JWT, FAKE_ROLE, startFakeVault, type FakeVault } from '../support/fake-vault.js';
import { createHarness, hasInfra, type Harness } from './setup.js';

const password = 'mat-khau-du-dai-123';
const SECRET = 'MA_NGUON_BI_MAT_7731';
const PROGRAM = `# ${SECRET}\nprint(sum(map(int, input().split())))\n`;

interface Job {
  submission_id: string;
  attempt: number;
  source_code: string;
}

describe.skipIf(!hasInfra)('mã hoá mã nguồn bằng Vault Transit (CSDL, outbox, relay, rejudge)', () => {
  let h: Harness;
  let fake: FakeVault;
  let dir: string;
  let student: string;
  let admin: string;
  let problemId: string;

  const submit = (sourceCode: string, language = 'python') =>
    request(h.app)
      .post('/api/v1/submissions')
      .set('Authorization', `Bearer ${student}`)
      .send({ problemId, language, sourceCode });

  async function login(email: string): Promise<string> {
    const res = await request(h.app).post('/api/v1/auth/login').send({ email, password }).expect(200);
    return res.body.accessToken as string;
  }

  /** Relay đẩy mọi sự kiện chưa gửi; trả các job trong Redis rồi dọn hàng đợi. */
  async function drain(): Promise<Job[]> {
    while ((await h.relay.publishOnce()) > 0);
    const jobs = (await h.redis.lrange(h.keys.pending, 0, -1)).map((raw) => JSON.parse(raw) as Job);
    await h.redis.del(h.keys.pending);
    return jobs;
  }

  const count = async (sql: string, params: unknown[] = []): Promise<number> =>
    Number((await h.pool.query<{ n: string }>(sql, params)).rows[0]!.n);

  beforeAll(async () => {
    fake = await startFakeVault();
    dir = await mkdtemp(join(tmpdir(), 'cj-enc-'));
    const tokenFile = join(dir, 'token');
    await writeFile(tokenFile, FAKE_JWT);
    const vault = new VaultTransitVault({
      addr: fake.url,
      authPath: 'auth/kubernetes',
      role: FAKE_ROLE,
      tokenFile,
      mount: 'transit',
      key: 'cloudjudge-source',
      timeoutMs: 2000,
    });
    h = await createHarness({ vault });

    for (const [name, role] of [['sv-enc', 'student'], ['admin-enc', 'admin']] as const) {
      await request(h.app)
        .post('/api/v1/auth/register')
        .send({ email: `${name}@example.edu`, password, fullName: name })
        .expect(201);
      if (role !== 'student') await h.pool.query('UPDATE users SET role = $2 WHERE email = $1', [`${name}@example.edu`, role]);
    }
    student = await login('sv-enc@example.edu');
    admin = await login('admin-enc@example.edu');
    const { rows } = await h.pool.query<{ id: string }>(`SELECT id FROM problems WHERE slug = 'sample-sum'`);
    problemId = rows[0]!.id;
  });

  afterAll(async () => {
    await h?.close();
    await fake?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    fake.failWith(null);
    await h.redis.del(h.keys.pending);
  });

  it('nộp bài: cột mã nguồn và payload outbox đều là bản mã, không nơi nào trong CSDL chứa bản rõ', async () => {
    const res = await submit(PROGRAM);
    expect(res.status).toBe(202);
    const sub = (await h.pool.query(`SELECT source_code, source_encrypted FROM submissions WHERE id = $1`, [res.body.id])).rows[0];
    expect(sub.source_encrypted).toBe(true);
    expect(sub.source_code).toMatch(/^vault:v1:/);
    expect(sub.source_code).not.toContain(SECRET);

    const ob = (await h.pool.query(`SELECT payload, source_encrypted FROM outbox_events WHERE aggregate_id = $1`, [res.body.id])).rows[0];
    expect(ob.source_encrypted).toBe(true);
    expect(ob.payload.source_code).toBe(sub.source_code);

    expect(await count(`SELECT count(*) AS n FROM submissions WHERE source_code LIKE '%' || $1 || '%'`, [SECRET])).toBe(0);
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE payload::text LIKE '%' || $1 || '%'`, [SECRET])).toBe(0);
  });

  it('relay giải mã trước khi đẩy vào Redis: Worker nhận đúng mã nguồn và job vẫn đúng hợp đồng', async () => {
    const res = await submit(PROGRAM);
    const job = (await drain()).find((j) => j.submission_id === res.body.id);
    expect(job).toBeDefined();
    expect(job!.source_code).toBe(PROGRAM);
    expect(h.contracts.job(job)).toBe(true);
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE aggregate_id = $1 AND published_at IS NOT NULL`, [res.body.id])).toBe(1);
  });

  it('API không bao giờ trả mã nguồn (bản rõ lẫn bản mã)', async () => {
    const res = await submit(PROGRAM);
    const detail = await request(h.app).get(`/api/v1/submissions/${res.body.id}`).set('Authorization', `Bearer ${student}`);
    expect(JSON.stringify(detail.body)).not.toContain(SECRET);
    expect(JSON.stringify(detail.body)).not.toContain('vault:v1:');
  });

  it('bài đúng 64 KiB nộp được: bản mã dài hơn 64 KiB vẫn qua ràng buộc cột mới; 64 KiB + 1 byte bị 413', async () => {
    const big = `${'#'.repeat(65536 - 1)}\n`;
    expect(Buffer.byteLength(big)).toBe(65536);
    const ok = await submit(big);
    expect(ok.status).toBe(202);
    const stored = (await h.pool.query<{ len: number }>(`SELECT octet_length(source_code) AS len FROM submissions WHERE id = $1`, [ok.body.id])).rows[0]!.len;
    expect(stored).toBeGreaterThan(65536);
    expect(stored).toBeLessThanOrEqual(131072);
    const job = (await drain()).find((j) => j.submission_id === ok.body.id)!;
    expect(Buffer.byteLength(job.source_code)).toBe(65536);

    const tooBig = await submit(`${big}#`);
    expect(tooBig.status).toBe(413);
  });

  it('Vault lỗi lúc nộp -> 503, không ghi bài nộp lẫn outbox; Vault hồi phục -> nộp được', async () => {
    const before = [await count('SELECT count(*) AS n FROM submissions'), await count('SELECT count(*) AS n FROM outbox_events')];
    fake.failWith(503);
    const res = await submit(PROGRAM);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
    expect([await count('SELECT count(*) AS n FROM submissions'), await count('SELECT count(*) AS n FROM outbox_events')]).toEqual(before);

    fake.failWith(null);
    expect((await submit(PROGRAM)).status).toBe(202);
  });

  it('Vault lỗi lúc relay -> rollback, sự kiện còn nguyên chưa gửi; hồi phục -> gửi đúng bản rõ (không mất bài)', async () => {
    await drain();
    const res = await submit(PROGRAM);
    fake.failWith(503);
    await expect(h.relay.publishOnce()).rejects.toBeInstanceOf(VaultUnavailableError);
    expect(await h.redis.llen(h.keys.pending)).toBe(0);
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE aggregate_id = $1 AND published_at IS NULL`, [res.body.id])).toBe(1);

    fake.failWith(null);
    const job = (await drain()).find((j) => j.submission_id === res.body.id);
    expect(job?.source_code).toBe(PROGRAM);
  });

  it('bản mã hỏng vĩnh viễn: bài đó thành system_error, KHÔNG chặn các bài khác trong cùng lô', async () => {
    await drain();
    const bad = await submit(PROGRAM);
    const good = await submit(PROGRAM);
    // Bản mã đúng định dạng nhưng sai nội dung (GCM không xác thực được)
    await h.pool.query(
      `UPDATE outbox_events SET payload = jsonb_set(payload, '{source_code}', '"vault:v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"') WHERE aggregate_id = $1`,
      [bad.body.id],
    );
    const jobs = await drain();
    expect(jobs.map((j) => j.submission_id)).toEqual([good.body.id]);
    const row = (await h.pool.query(`SELECT status, system_message FROM submissions WHERE id = $1`, [bad.body.id])).rows[0];
    expect(row.status).toBe('system_error');
    expect(row.system_message).toMatch(/nộp lại/);
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE aggregate_id = $1 AND published_at IS NOT NULL`, [bad.body.id])).toBe(1);
  });

  it('chạy với SOURCE_ENCRYPTION=off mà CSDL còn bản mã: relay từ chối, không đẩy bản mã cho Worker', async () => {
    await drain();
    const res = await submit(PROGRAM);
    const plainRelay = new OutboxRelay(h.pool, h.redis, h.keys.pending, pino({ level: 'silent' }), { vault: new PlainSourceVault() });
    await expect(plainRelay.publishOnce()).rejects.toBeInstanceOf(VaultUnavailableError);
    expect(await h.redis.llen(h.keys.pending)).toBe(0);
    expect(await count(`SELECT count(*) AS n FROM outbox_events WHERE aggregate_id = $1 AND published_at IS NULL`, [res.body.id])).toBe(1);
    await drain();
  });

  describe('rejudge (admin)', () => {
    async function finished(): Promise<{ id: string; stored: string }> {
      const res = await submit(PROGRAM);
      await drain();
      await h.pool.query(`UPDATE submissions SET status = 'accepted', finished_at = now() WHERE id = $1`, [res.body.id]);
      const stored = (await h.pool.query<{ source_code: string }>(`SELECT source_code FROM submissions WHERE id = $1`, [res.body.id])).rows[0]!.source_code;
      return { id: res.body.id as string, stored };
    }

    it('giải mã để kiểm hợp đồng, giữ nguyên bản mã trong CSDL; Worker nhận bản rõ', async () => {
      const { id, stored } = await finished();
      const res = await request(h.app).post(`/api/v1/admin/submissions/${id}/rejudge`).set('Authorization', `Bearer ${admin}`);
      expect(res.status).toBe(202);
      expect(res.body.attempt).toBe(2);

      expect((await h.pool.query(`SELECT source_code FROM submissions WHERE id = $1`, [id])).rows[0].source_code).toBe(stored);
      const ob = (await h.pool.query(`SELECT payload, source_encrypted FROM outbox_events WHERE aggregate_id = $1 AND published_at IS NULL`, [id])).rows[0];
      expect(ob.source_encrypted).toBe(true);
      expect(ob.payload.source_code).toBe(stored);
      const job = (await drain()).find((j) => j.submission_id === id)!;
      expect(job.attempt).toBe(2);
      expect(job.source_code).toBe(PROGRAM);
    });

    it('Vault lỗi lúc rejudge -> 503 và bài nộp không đổi trạng thái/attempt', async () => {
      const { id } = await finished();
      fake.failWith(503);
      const res = await request(h.app).post(`/api/v1/admin/submissions/${id}/rejudge`).set('Authorization', `Bearer ${admin}`);
      expect(res.status).toBe(503);
      const row = (await h.pool.query(`SELECT status, attempt FROM submissions WHERE id = $1`, [id])).rows[0];
      expect(row).toEqual({ status: 'accepted', attempt: 1 });
    });
  });

  describe('ràng buộc CSDL của migration 002', () => {
    const insert = (source: string, encrypted: boolean) =>
      h.pool.query(
        `INSERT INTO submissions (user_id, problem_id, problem_version, language, source_code, source_encrypted)
         SELECT u.id, $1, 1, 'python', $2, $3 FROM users u LIMIT 1`,
        [problemId, source, encrypted],
      );

    it('cờ mã hoá chỉ chấp nhận chuỗi dạng Transit', async () => {
      await expect(insert('print(1)', true)).rejects.toThrow(/submissions_encrypted_source_format_check/);
      await expect(insert('vault:v1:AAAA', true)).resolves.toBeDefined();
    });

    it('bản rõ vẫn bị giới hạn 64 KiB; bản mã tới 128 KiB', async () => {
      await expect(insert('a'.repeat(65537), false)).rejects.toThrow(/submissions_plain_source_size_check/);
      await expect(insert('a'.repeat(65536), false)).resolves.toBeDefined();
      await expect(insert(`vault:v1:${'A'.repeat(131072)}`, true)).rejects.toThrow(/submissions_source_code_size_check/);
    });

    it('dữ liệu cũ (không chỉ định cột) mặc định là bản rõ', async () => {
      const { rows } = await h.pool.query(
        `INSERT INTO submissions (user_id, problem_id, problem_version, language, source_code)
         SELECT u.id, $1, 1, 'python', 'print(1)' FROM users u LIMIT 1 RETURNING source_encrypted`,
        [problemId],
      );
      expect(rows[0].source_encrypted).toBe(false);
    });
  });
});
