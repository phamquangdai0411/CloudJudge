import { Router } from 'express';
import type { ValidateFunction } from 'ajv';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/middleware.js';
import type { AuthUser, TokenService } from '../auth/tokens.js';
import { withTransaction, type Pool, type PoolClient } from '../db/pool.js';
import { VaultUnavailableError, type SourceVault } from '../services/source-vault.js';
import { HttpError } from '../middleware/error-handler.js';
import { parse } from '../middleware/validate.js';
import { enqueueGradingJob, loadProblemForJob } from '../services/grading-job.js';
import type { SubmissionRateLimiter } from '../services/rate-limit.js';

const MAX_SOURCE_BYTES = 65_536;
const STATUSES = [
  'queued',
  'running',
  'accepted',
  'wrong_answer',
  'time_limit_exceeded',
  'memory_limit_exceeded',
  'output_limit_exceeded',
  'runtime_error',
  'compile_error',
  'system_error',
] as const;

const createSchema = z.object({
  problemId: z.uuid({ message: 'problemId phải là UUID' }),
  language: z.enum(['c', 'cpp', 'python'], { message: 'Ngôn ngữ phải là c, cpp hoặc python' }),
  sourceCode: z.string().min(1, { message: 'Mã nguồn không được để trống' }),
  /** Nộp trong ngữ cảnh lớp: phải là thành viên lớp và bài đã được giao, trong thời gian mở. */
  courseId: z.uuid({ message: 'courseId phải là UUID' }).optional(),
});

const listQuery = z.object({
  problemId: z.uuid().optional(),
  status: z.enum(STATUSES).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export interface SubmissionRow {
  id: string;
  user_id: string;
  problem_id: string;
  problem_slug: string;
  language: string;
  status: string;
  score: string | null;
  passed_count: number | null;
  total_count: number | null;
  max_time_ms: number | null;
  max_memory_kb: number | null;
  compile_output: string | null;
  system_message: string | null;
  attempt: number;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  course_lecturer_id: string | null;
}

export function submissionView(row: SubmissionRow) {
  return {
    id: row.id,
    problemId: row.problem_id,
    problemSlug: row.problem_slug,
    language: row.language,
    status: row.status,
    score: row.score === null ? null : Number(row.score),
    passedCount: row.passed_count,
    totalCount: row.total_count,
    maxTimeMs: row.max_time_ms,
    maxMemoryKb: row.max_memory_kb,
    attempt: row.attempt,
    createdAt: row.created_at.toISOString(),
    startedAt: row.started_at?.toISOString() ?? null,
    finishedAt: row.finished_at?.toISOString() ?? null,
  };
}

export const SUBMISSION_COLUMNS = `s.id, s.user_id, s.problem_id, p.slug AS problem_slug, s.language, s.status, s.score,
  s.passed_count, s.total_count, s.max_time_ms, s.max_memory_kb, s.compile_output, s.system_message,
  s.attempt, s.created_at, s.started_at, s.finished_at`;

/** Bài nộp theo lớp: người nộp là thành viên lớp, đề được giao cho lớp và đang trong thời gian mở. */
async function checkCourseSubmission(
  client: PoolClient,
  courseId: string,
  problemId: string,
  userId: string,
): Promise<void> {
  const { rows } = await client.query<{ member: boolean; opens_at: Date | null; due_at: Date | null }>(
    `SELECT EXISTS (SELECT 1 FROM course_members m WHERE m.course_id = cp.course_id AND m.user_id = $3) AS member,
       cp.opens_at, cp.due_at
     FROM course_problems cp JOIN courses c ON c.id = cp.course_id
     WHERE cp.course_id = $1 AND cp.problem_id = $2 AND NOT c.is_archived`,
    [courseId, problemId, userId],
  );
  const assignment = rows[0];
  if (!assignment || !assignment.member) {
    throw new HttpError(403, 'FORBIDDEN', 'Bạn không thuộc lớp này hoặc bài chưa được giao cho lớp');
  }
  const now = Date.now();
  if (assignment.opens_at && assignment.opens_at.getTime() > now) {
    throw new HttpError(403, 'FORBIDDEN', 'Bài tập chưa đến thời gian mở');
  }
  if (assignment.due_at && assignment.due_at.getTime() < now) {
    throw new HttpError(403, 'FORBIDDEN', 'Bài tập đã hết hạn nộp');
  }
}

/** Vault không dùng được -> 503 tạm thời, người dùng nộp lại sau; lỗi khác vẫn là lỗi máy chủ (500). */
async function encryptSource(vault: SourceVault, sourceCode: string): Promise<string> {
  try {
    return await vault.encrypt(sourceCode);
  } catch (error) {
    if (error instanceof VaultUnavailableError) {
      throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'Dịch vụ mã hoá tạm thời không khả dụng, vui lòng thử lại sau');
    }
    throw error;
  }
}

function canView(user: AuthUser, row: SubmissionRow): boolean {
  if (user.role === 'admin' || row.user_id === user.id) return true;
  return user.role === 'lecturer' && row.course_lecturer_id === user.id;
}

export function createSubmissionsRouter(deps: {
  pool: Pool;
  tokens: TokenService;
  rateLimiter: SubmissionRateLimiter;
  validateJob: ValidateFunction;
  sourceVault: SourceVault;
  onQueued: () => void;
}): Router {
  const { pool } = deps;
  const router = Router();
  router.use('/submissions', requireAuth(deps.tokens));

  router.post('/submissions', async (req, res) => {
    const user = currentUser(req);
    const body = parse(createSchema, req.body);
    if (Buffer.byteLength(body.sourceCode, 'utf8') > MAX_SOURCE_BYTES) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Mã nguồn vượt quá 64 KiB');
    }
    const limit = await deps.rateLimiter.check(user.id);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      throw new HttpError(
        429,
        'RATE_LIMITED',
        `Bạn nộp bài quá nhanh, thử lại sau ${limit.retryAfterSeconds} giây`,
      );
    }

    // Mã hoá TRƯỚC transaction: Vault lỗi -> 503, chưa ghi gì (không mất bài, không giữ khoá hàng khi chờ mạng)
    const storedSource = await encryptSource(deps.sourceVault, body.sourceCode);
    const encrypted = deps.sourceVault.enabled;

    const created = await withTransaction(pool, async (client) => {
      const problem = await loadProblemForJob(client, body.problemId);
      if (!problem || (!problem.is_published && user.role === 'student')) {
        throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
      }
      if (!problem.allowed_languages.includes(body.language)) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Bài tập này không cho phép ngôn ngữ đã chọn', [
          { field: 'language', message: `Cho phép: ${problem.allowed_languages.join(', ')}` },
        ]);
      }
      if (body.courseId) await checkCourseSubmission(client, body.courseId, problem.id, user.id);

      const inserted = await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO submissions (user_id, problem_id, problem_version, course_id, language, source_code, source_encrypted)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
        [user.id, problem.id, problem.version, body.courseId ?? null, body.language, storedSource, encrypted],
      );
      const submission = inserted.rows[0]!;
      await enqueueGradingJob(client, deps.validateJob, problem, {
        id: submission.id,
        createdAt: submission.created_at,
        attempt: 1,
        language: body.language,
        sourceCode: body.sourceCode,
        storedSource,
        encrypted,
      });
      return submission;
    });

    deps.onQueued();
    res.status(202).json({ id: created.id, status: 'queued', createdAt: created.created_at.toISOString() });
  });

  router.get('/submissions', async (req, res) => {
    const user = currentUser(req);
    const q = parse(listQuery, req.query);
    const params: unknown[] = [user.id];
    const where = ['s.user_id = $1'];
    if (q.problemId) {
      params.push(q.problemId);
      where.push(`s.problem_id = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status);
      where.push(`s.status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const total = await pool.query<{ count: string }>(
      `SELECT count(*) FROM submissions s WHERE ${whereSql}`,
      params,
    );
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query<SubmissionRow>(
      `SELECT ${SUBMISSION_COLUMNS}, NULL AS course_lecturer_id
       FROM submissions s JOIN problems p ON p.id = s.problem_id
       WHERE ${whereSql} ORDER BY s.created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json({
      data: rows.map(submissionView),
      meta: { page: q.page, pageSize: q.pageSize, total: Number(total.rows[0]?.count ?? 0) },
    });
  });

  router.get('/submissions/:id', async (req, res) => {
    const user = currentUser(req);
    const id = parse(z.uuid(), req.params.id);
    const { rows } = await pool.query<SubmissionRow>(
      `SELECT ${SUBMISSION_COLUMNS}, c.lecturer_id AS course_lecturer_id
       FROM submissions s JOIN problems p ON p.id = s.problem_id
       LEFT JOIN courses c ON c.id = s.course_id
       WHERE s.id = $1`,
      [id],
    );
    const row = rows[0];
    // Không phân biệt "không tồn tại" và "không có quyền": không lộ id bài nộp của người khác
    if (!row || !canView(user, row)) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy bài nộp');
    const tests = await pool.query<{
      ord: number;
      verdict: string;
      time_ms: number | null;
      memory_kb: number | null;
      message: string | null;
    }>(
      `SELECT ord, verdict, time_ms, memory_kb, message FROM submission_test_results
       WHERE submission_id = $1 ORDER BY ord`,
      [id],
    );
    res.json({
      ...submissionView(row),
      compileOutput: row.compile_output,
      systemMessage: row.system_message,
      // Chỉ verdict/thời gian/bộ nhớ từng test — không trả input/output (test ẩn, tiêu chí 2.4)
      testResults: tests.rows.map((t) => ({
        order: t.ord,
        verdict: t.verdict,
        timeMs: t.time_ms,
        memoryKb: t.memory_kb,
        message: t.message,
      })),
    });
  });

  return router;
}
