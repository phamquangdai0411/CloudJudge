import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { ValidateFunction } from 'ajv';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/middleware.js';
import type { AuthUser, TokenService } from '../auth/tokens.js';
import { withTransaction, type Pool } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import { parse } from '../middleware/validate.js';
import { describeErrors } from '../services/contracts.js';
import { GRADING_JOB_EVENT } from '../services/outbox-relay.js';
import type { SubmissionRateLimiter } from '../services/rate-limit.js';

const MAX_SOURCE_BYTES = 65_536;
/** docs/worker-contract.md mục 2: tổng message ≤ 8 MiB. */
const MAX_JOB_BYTES = 8 * 1024 * 1024;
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
});

const listQuery = z.object({
  problemId: z.uuid().optional(),
  status: z.enum(STATUSES).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

interface ProblemForJob {
  id: string;
  slug: string;
  version: number;
  is_published: boolean;
  allowed_languages: string[];
  time_limit_ms: number;
  memory_limit_kb: number;
  output_limit_kb: number;
  checker: 'exact' | 'token' | 'float';
  float_tolerance: number | null;
}

interface SubmissionRow {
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

function submissionView(row: SubmissionRow) {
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

const SUBMISSION_COLUMNS = `s.id, s.user_id, s.problem_id, p.slug AS problem_slug, s.language, s.status, s.score,
  s.passed_count, s.total_count, s.max_time_ms, s.max_memory_kb, s.compile_output, s.system_message,
  s.attempt, s.created_at, s.started_at, s.finished_at`;

function canView(user: AuthUser, row: SubmissionRow): boolean {
  if (user.role === 'admin' || row.user_id === user.id) return true;
  return user.role === 'lecturer' && row.course_lecturer_id === user.id;
}

export function createSubmissionsRouter(deps: {
  pool: Pool;
  tokens: TokenService;
  rateLimiter: SubmissionRateLimiter;
  validateJob: ValidateFunction;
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

    const created = await withTransaction(pool, async (client) => {
      // FOR SHARE: đề không bị đổi bộ test giữa lúc đọc test và ghi bài nộp (problem_version khớp bộ test gửi đi)
      const { rows } = await client.query<ProblemForJob>(
        `SELECT id, slug, version, is_published, allowed_languages::text[] AS allowed_languages, time_limit_ms,
           memory_limit_kb, output_limit_kb, checker, float_tolerance
         FROM problems WHERE id = $1 FOR SHARE`,
        [body.problemId],
      );
      const problem = rows[0];
      if (!problem || (!problem.is_published && user.role === 'student')) {
        throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
      }
      if (!problem.allowed_languages.includes(body.language)) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Bài tập này không cho phép ngôn ngữ đã chọn', [
          { field: 'language', message: `Cho phép: ${problem.allowed_languages.join(', ')}` },
        ]);
      }
      const tests = await client.query<{
        id: string;
        ord: number;
        input: string;
        expected_output: string;
        weight: number;
      }>(
        'SELECT id, ord, input, expected_output, weight FROM test_cases WHERE problem_id = $1 ORDER BY ord',
        [problem.id],
      );
      if (tests.rows.length === 0 || tests.rows.length > 100) {
        throw new HttpError(409, 'CONFLICT', 'Bài tập chưa có bộ test hợp lệ, chưa thể nộp bài');
      }

      const inserted = await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO submissions (user_id, problem_id, problem_version, language, source_code)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at`,
        [user.id, problem.id, problem.version, body.language, body.sourceCode],
      );
      const submission = inserted.rows[0]!;

      const job = {
        schema_version: '1.0',
        job_id: randomUUID(),
        submission_id: submission.id,
        attempt: 1,
        created_at: submission.created_at.toISOString(),
        language: body.language,
        source_code: body.sourceCode,
        problem: {
          id: problem.id,
          slug: problem.slug,
          version: problem.version,
          limits: {
            time_limit_ms: problem.time_limit_ms,
            memory_limit_kb: problem.memory_limit_kb,
            output_limit_kb: problem.output_limit_kb,
          },
          checker:
            problem.checker === 'float'
              ? { type: 'float', float_tolerance: problem.float_tolerance }
              : { type: problem.checker },
        },
        test_cases: tests.rows.map((t) => ({
          id: t.id,
          order: t.ord,
          input: t.input,
          expected_output: t.expected_output,
          weight: t.weight,
        })),
      };
      if (!deps.validateJob(job)) {
        // Lỗi lập trình (dữ liệu CSDL lệch hợp đồng) — không gửi job hỏng cho Worker
        throw new Error(`GradingJob sai hợp đồng: ${describeErrors(deps.validateJob)}`);
      }
      const payload = JSON.stringify(job);
      if (Buffer.byteLength(payload, 'utf8') > MAX_JOB_BYTES) {
        throw new HttpError(409, 'CONFLICT', 'Bộ test của bài quá lớn để gửi chấm (> 8 MiB)');
      }
      await client.query(
        'INSERT INTO outbox_events (aggregate_id, event_type, payload) VALUES ($1, $2, $3::jsonb)',
        [submission.id, GRADING_JOB_EVENT, payload],
      );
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
