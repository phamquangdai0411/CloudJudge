import { Router } from 'express';
import type { ValidateFunction } from 'ajv';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { currentUser, requireAuth, requireRole } from '../auth/middleware.js';
import type { TokenService, UserRole } from '../auth/tokens.js';
import { withTransaction, type Pool } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import { parse } from '../middleware/validate.js';
import type { QueueKeys } from '../services/queue-keys.js';
import { rejudgeSubmission } from '../services/rejudge.js';
import type { SourceVault } from '../services/source-vault.js';
import type { RefreshTokenService } from '../auth/refresh-tokens.js';
import { publicUser } from './auth.js';

/** Chức năng quản trị (GĐ5, docs/api.md mục 7). Chỉ role admin. */

const uuid = z.uuid({ message: 'id phải là UUID' });

const usersQuery = z.object({
  role: z.enum(['student', 'lecturer', 'admin']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const userUpdateSchema = z
  .object({ role: z.enum(['student', 'lecturer', 'admin']), isActive: z.boolean() })
  .partial()
  .refine((p) => Object.keys(p).length > 0, { message: 'Cần role hoặc isActive' });

/** SCAN theo mẫu -> danh sách khóa (dùng thay KEYS: KEYS thuộc @dangerous, user Redis `backend` không có quyền). */
async function scanKeys(redis: Redis, pattern: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor = '0';
  do {
    const [next, found] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
    cursor = next;
    keys.push(...found);
  } while (cursor !== '0');
  return keys.sort();
}

interface DeadEntry {
  index: number;
  raw: string;
  jobId: string | null;
  submissionId: string | null;
  attempt: number | null;
}

function describeDead(raw: string, index: number): DeadEntry {
  try {
    const job = JSON.parse(raw) as { job_id?: unknown; submission_id?: unknown; attempt?: unknown };
    const str = (v: unknown) => (typeof v === 'string' && uuid.safeParse(v).success ? v : null);
    return {
      index,
      raw,
      jobId: str(job.job_id),
      submissionId: str(job.submission_id),
      attempt: typeof job.attempt === 'number' ? job.attempt : null,
    };
  } catch {
    return { index, raw, jobId: null, submissionId: null, attempt: null };
  }
}

export function createAdminRouter(deps: {
  pool: Pool;
  tokens: TokenService;
  redis: Redis;
  keys: QueueKeys;
  validateJob: ValidateFunction;
  sourceVault: SourceVault;
  refreshTokens: RefreshTokenService;
  onQueued: () => void;
}): Router {
  const { pool, redis, keys } = deps;
  const router = Router();
  router.use('/admin', requireAuth(deps.tokens), requireRole('admin'));

  // --- Người dùng ------------------------------------------------------------------------------

  router.get('/admin/users', async (req, res) => {
    const q = parse(usersQuery, req.query);
    const params: unknown[] = [];
    const where: string[] = [];
    if (q.role) {
      params.push(q.role);
      where.push(`role = $${params.length}`);
    }
    if (q.search) {
      params.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      where.push(
        `(email::text ILIKE $${params.length} OR full_name ILIKE $${params.length} OR student_code ILIKE $${params.length})`,
      );
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const total = await pool.query<{ count: string }>(`SELECT count(*) FROM users ${whereSql}`, params);
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      student_code: string | null;
      role: UserRole;
      is_active: boolean;
      last_login_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, email, full_name, student_code, role, is_active, last_login_at, created_at FROM users ${whereSql}
       ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json({
      data: rows.map((r) => ({
        ...publicUser(r),
        isActive: r.is_active,
        lastLoginAt: r.last_login_at?.toISOString() ?? null,
      })),
      meta: { page: q.page, pageSize: q.pageSize, total: Number(total.rows[0]?.count ?? 0) },
    });
  });

  /** Đổi role / khoá tài khoản. Token đã cấp vẫn còn hạn (tối đa JWT_EXPIRES_IN); /auth/me từ chối tài khoản bị khoá. */
  router.patch('/admin/users/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const body = parse(userUpdateSchema, req.body);
    if (id === currentUser(req).id) {
      throw new HttpError(409, 'CONFLICT', 'Không thể tự đổi role hoặc tự khoá tài khoản của mình');
    }
    const { rows } = await pool.query<{
      id: string;
      email: string;
      full_name: string;
      student_code: string | null;
      role: UserRole;
      is_active: boolean;
      created_at: Date;
    }>(
      `UPDATE users SET role = COALESCE($2::user_role, role), is_active = COALESCE($3, is_active)
       WHERE id = $1 RETURNING id, email, full_name, student_code, role, is_active, created_at`,
      [id, body.role ?? null, body.isActive ?? null],
    );
    const user = rows[0];
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy người dùng');
    // Khoá tài khoản: thu hồi mọi phiên làm mới (access token đã cấp còn hạn tối đa JWT_EXPIRES_IN)
    if (!user.is_active) await deps.refreshTokens.revokeAllForUser(user.id);
    res.json({ ...publicUser(user), isActive: user.is_active });
  });

  // --- Hàng đợi & Worker (tiêu chí 5.3: số liệu đọc trực tiếp bằng LLEN) -----------------------

  router.get('/admin/queue', async (_req, res) => {
    const processingKeys = await scanKeys(redis, `${keys.workerProcessingPrefix}:*`);
    const resultKeys = await scanKeys(redis, `${keys.resultsProcessingPrefix}:*`);
    const llen = (key: string) => redis.llen(key);
    const [pending, dead, results, inflight] = await Promise.all(
      [keys.pending, keys.dead, keys.results, keys.inflight].map(llen),
    );
    const processing = await Promise.all(
      processingKeys.map(async (key) => ({
        workerId: key.slice(keys.workerProcessingPrefix.length + 1),
        length: await llen(key),
      })),
    );
    const resultsProcessing = await Promise.all(
      resultKeys.map(async (key) => ({
        backendId: key.slice(keys.resultsProcessingPrefix.length + 1),
        length: await llen(key),
      })),
    );
    res.json({
      keys: { pending: keys.pending, dead: keys.dead, results: keys.results, inflight: keys.inflight },
      pending,
      dead,
      results,
      inflight,
      processing,
      resultsProcessing,
      measuredAt: new Date().toISOString(),
    });
  });

  /**
   * Worker: hợp của Worker đã chấm trong 24 giờ (CSDL), Worker đang giữ job (processing:*) và dấu inflight. Worker
   * vừa khởi động và chưa nhận job nào không có trong danh sách (số Pod Worker xem trên Grafana / kubectl).
   */
  router.get('/admin/workers', async (_req, res) => {
    const recent = await pool.query<{
      worker_id: string;
      graded: string;
      last_finished_at: Date | null;
      avg_grading_ms: string | null;
    }>(
      `SELECT worker_id, count(*) AS graded, max(finished_at) AS last_finished_at,
              round(avg(extract(epoch FROM finished_at - started_at)) * 1000) AS avg_grading_ms
       FROM submissions
       WHERE worker_id IS NOT NULL AND finished_at > now() - interval '24 hours'
       GROUP BY worker_id`,
    );
    const ids = new Set(recent.rows.map((r) => r.worker_id));
    for (const key of await scanKeys(redis, `${keys.workerProcessingPrefix}:*`)) {
      ids.add(key.slice(keys.workerProcessingPrefix.length + 1));
    }
    for (const id of await redis.lrange(keys.inflight, 0, -1)) ids.add(id);
    const workers = await Promise.all(
      [...ids].sort().map(async (workerId) => {
        const row = recent.rows.find((r) => r.worker_id === workerId);
        const [alive, holding] = await Promise.all([
          redis.exists(`${keys.heartbeatPrefix}:${workerId}`),
          redis.llen(`${keys.workerProcessingPrefix}:${workerId}`),
        ]);
        return {
          workerId,
          alive: alive === 1,
          holdingJobs: holding,
          graded24h: Number(row?.graded ?? 0),
          lastFinishedAt: row?.last_finished_at?.toISOString() ?? null,
          avgGradingMs: row?.avg_grading_ms === null || !row ? null : Number(row.avg_grading_ms),
        };
      }),
    );
    res.json({ data: workers });
  });

  /** Chỉ số tổng hợp từ CSDL (bài nộp, thời gian chờ/chấm, outbox). Tài nguyên cụm: Grafana. */
  router.get('/admin/system', async (_req, res) => {
    const window = await pool.query<{
      period: string;
      submissions: string;
      finished: string;
      avg_queue_wait_ms: string | null;
      p95_queue_wait_ms: string | null;
      avg_grading_ms: string | null;
    }>(
      `SELECT period, count(*) AS submissions, count(finished_at) AS finished,
              round(avg(extract(epoch FROM started_at - created_at)) * 1000) AS avg_queue_wait_ms,
              round((percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM started_at - created_at)) * 1000)::numeric)
                AS p95_queue_wait_ms,
              round(avg(extract(epoch FROM finished_at - started_at)) * 1000) AS avg_grading_ms
       FROM (VALUES ('1h', interval '1 hour'), ('24h', interval '24 hours')) AS w(period, span)
       JOIN submissions s ON s.created_at > now() - w.span
       GROUP BY period ORDER BY period`,
    );
    const statuses = await pool.query<{ status: string; count: string }>(
      `SELECT status, count(*) FROM submissions WHERE created_at > now() - interval '24 hours'
       GROUP BY status ORDER BY status`,
    );
    const outbox = await pool.query<{ unpublished: string; oldest_s: string | null }>(
      `SELECT count(*) AS unpublished, round(extract(epoch FROM now() - min(created_at))) AS oldest_s
       FROM outbox_events WHERE published_at IS NULL`,
    );
    const users = await pool.query<{ role: string; count: string }>(
      'SELECT role, count(*) FROM users GROUP BY role ORDER BY role',
    );
    const num = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v));
    res.json({
      windows: window.rows.map((r) => ({
        period: r.period,
        submissions: Number(r.submissions),
        finished: Number(r.finished),
        avgQueueWaitMs: num(r.avg_queue_wait_ms),
        p95QueueWaitMs: num(r.p95_queue_wait_ms),
        avgGradingMs: num(r.avg_grading_ms),
      })),
      statusLast24h: Object.fromEntries(statuses.rows.map((r) => [r.status, Number(r.count)])),
      outbox: {
        unpublished: Number(outbox.rows[0]?.unpublished ?? 0),
        oldestUnpublishedSeconds: num(outbox.rows[0]?.oldest_s),
      },
      users: Object.fromEntries(users.rows.map((r) => [r.role, Number(r.count)])),
      measuredAt: new Date().toISOString(),
    });
  });

  // --- Chấm lại & job lỗi -----------------------------------------------------------------------

  router.post('/admin/submissions/:id/rejudge', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const result = await withTransaction(pool, (client) => rejudgeSubmission(client, deps.validateJob, id, deps.sourceVault));
    deps.onQueued();
    res.status(202).json(result);
  });

  /** Xem list `dead` (tối đa 100 phần tử, không trả mã nguồn). */
  router.get('/admin/dlq', async (_req, res) => {
    const raw = await redis.lrange(keys.dead, 0, 99);
    res.json({
      total: await redis.llen(keys.dead),
      data: raw.map((r, i) => {
        const { raw: _omit, ...entry } = describeDead(r, i);
        return { ...entry, valid: entry.submissionId !== null };
      }),
    });
  });

  /**
   * Đưa lại job lỗi: với mỗi job trong `dead` trỏ tới một bài nộp, chấm lại bài đó (attempt + 1, job_id mới — giống
   * rejudge) rồi LREM khỏi `dead`. Không LMOVE nguyên job về pending: job vào `dead` khi đã quá 3 lần và Worker đã báo
   * `system_error` cho đúng attempt đó, nên kết quả chấm lại với cùng attempt sẽ bị bỏ qua (docs/worker-contract.md 1.3).
   * Job không đọc được hoặc không chấm lại được (bài đang chấm, đã đủ 5 lần...) được giữ nguyên trong `dead`.
   */
  router.post('/admin/dlq/requeue', async (_req, res) => {
    const entries = (await redis.lrange(keys.dead, 0, -1)).map(describeDead);
    const requeued: { submissionId: string; attempt: number }[] = [];
    const skipped: { index: number; jobId: string | null; reason: string }[] = [];
    for (const entry of entries) {
      if (!entry.submissionId) {
        skipped.push({ index: entry.index, jobId: entry.jobId, reason: 'Message không đọc được' });
        continue;
      }
      try {
        const result = await withTransaction(pool, (client) =>
          rejudgeSubmission(client, deps.validateJob, entry.submissionId!, deps.sourceVault),
        );
        await redis.lrem(keys.dead, 1, entry.raw);
        requeued.push({ submissionId: result.id, attempt: result.attempt });
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        skipped.push({ index: entry.index, jobId: entry.jobId, reason: error.message });
      }
    }
    if (requeued.length > 0) deps.onQueued();
    res.json({ requeued, skipped });
  });

  return router;
}
