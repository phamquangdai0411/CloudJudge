import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth, requireRole } from '../auth/middleware.js';
import type { AuthUser, TokenService } from '../auth/tokens.js';
import { withTransaction, type Pool, type PoolClient } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import { parse } from '../middleware/validate.js';
import { isUniqueViolation } from './auth.js';

const LANGUAGES = ['c', 'cpp', 'python'] as const;
const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;

const listQuery = z.object({
  search: z.string().trim().max(100).optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  tag: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const testCaseSchema = z.object({
  input: z.string().max(1_048_576),
  expectedOutput: z.string().max(1_048_576),
  weight: z.number().int().min(0).max(1000).default(1),
  isSample: z.boolean().default(false),
});

const createSchema = z
  .object({
    slug: z
      .string()
      .max(100)
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: 'slug chỉ gồm a-z, 0-9 và dấu gạch ngang' }),
    title: z.string().trim().min(1).max(200),
    statementMd: z.string().min(1).max(100_000),
    difficulty: z.enum(DIFFICULTIES),
    tags: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
    allowedLanguages: z.array(z.enum(LANGUAGES)).min(1).default(['c', 'cpp', 'python']),
    timeLimitMs: z.number().int().min(100).max(10_000).default(1000),
    memoryLimitKb: z.number().int().min(16_384).max(524_288).default(262_144),
    outputLimitKb: z.number().int().min(1).max(65_536).default(64),
    checker: z.enum(['exact', 'token', 'float']).default('token'),
    floatTolerance: z.number().gt(0).max(1).optional(),
    isPublished: z.boolean().default(false),
    testCases: z.array(testCaseSchema).min(1).max(100),
  })
  .refine((p) => p.checker !== 'float' || p.floatTolerance !== undefined, {
    message: 'checker float cần floatTolerance',
    path: ['floatTolerance'],
  });

const updateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    statementMd: z.string().min(1).max(100_000),
    difficulty: z.enum(DIFFICULTIES),
    tags: z.array(z.string().trim().min(1).max(50)).max(20),
    allowedLanguages: z.array(z.enum(LANGUAGES)).min(1),
    timeLimitMs: z.number().int().min(100).max(10_000),
    memoryLimitKb: z.number().int().min(16_384).max(524_288),
    outputLimitKb: z.number().int().min(1).max(65_536),
    checker: z.enum(['exact', 'token', 'float']),
    floatTolerance: z.number().gt(0).max(1).nullable(),
    isPublished: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, { message: 'Cần ít nhất một trường để sửa' });

const testCaseUpdateSchema = z
  .object({
    input: z.string().max(1_048_576),
    expectedOutput: z.string().max(1_048_576),
    weight: z.number().int().min(0).max(1000),
    isSample: z.boolean(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, { message: 'Cần ít nhất một trường để sửa' });

const SQL_DELETE_PROBLEM = 'DELETE FROM problems WHERE id = $1';
const SQL_DELETE_TEST_CASE = 'DELETE FROM test_cases WHERE problem_id = $1 AND id = $2';

const uuidParam = z.uuid({ message: 'id phải là UUID' });

interface OwnedProblem {
  id: string;
  author_id: string | null;
  version: number;
  checker: string;
  float_tolerance: number | null;
}

/** Đề + khóa hàng; chỉ tác giả hoặc admin được sửa (docs/api.md mục 8). */
async function lockOwnedProblem(client: PoolClient, id: string, user: AuthUser): Promise<OwnedProblem> {
  const { rows } = await client.query<OwnedProblem>(
    'SELECT id, author_id, version, checker, float_tolerance FROM problems WHERE id = $1 FOR UPDATE',
    [id],
  );
  const problem = rows[0];
  if (!problem) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
  if (user.role !== 'admin' && problem.author_id !== user.id) {
    throw new HttpError(403, 'FORBIDDEN', 'Chỉ tác giả của đề hoặc admin được sửa đề này');
  }
  return problem;
}

/** Đổi bộ test/giới hạn/checker -> tăng version: bài nộp cũ vẫn biết đã chấm với bộ test nào. */
async function bumpVersion(client: PoolClient, id: string): Promise<number> {
  const { rows } = await client.query<{ version: number }>(
    'UPDATE problems SET version = version + 1 WHERE id = $1 RETURNING version',
    [id],
  );
  return rows[0]!.version;
}

interface TestCaseRow {
  id: string;
  ord: number;
  input: string;
  expected_output: string;
  weight: number;
  is_sample: boolean;
}

const testCaseView = (t: TestCaseRow) => ({
  id: t.id,
  order: t.ord,
  input: t.input,
  expectedOutput: t.expected_output,
  weight: t.weight,
  isSample: t.is_sample,
});

interface ProblemRow {
  id: string;
  slug: string;
  title: string;
  difficulty: string;
  tags: string[];
  allowed_languages: string[];
  time_limit_ms: number;
  memory_limit_kb: number;
  output_limit_kb: number;
  checker: string;
  is_published: boolean;
  created_at: Date;
}

interface ProblemDetailRow extends ProblemRow {
  statement_md: string;
  float_tolerance: number | null;
  version: number;
}

function problemSummary(row: ProblemRow) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    difficulty: row.difficulty,
    tags: row.tags,
    allowedLanguages: row.allowed_languages,
    timeLimitMs: row.time_limit_ms,
    memoryLimitKb: row.memory_limit_kb,
    isPublished: row.is_published,
    createdAt: row.created_at.toISOString(),
  };
}

// Mảng enum của PostgreSQL (programming_language[]) được trả về dạng chuỗi "{c,cpp}" — ép sang text[].
const SUMMARY_COLUMNS = `id, slug, title, difficulty, tags, allowed_languages::text[] AS allowed_languages,
  time_limit_ms, memory_limit_kb, output_limit_kb, checker, is_published, created_at`;

export function createProblemsRouter(deps: { pool: Pool; tokens: TokenService }): Router {
  const { pool } = deps;
  const router = Router();
  router.use('/problems', requireAuth(deps.tokens));

  router.get('/problems', async (req, res) => {
    const q = parse(listQuery, req.query);
    const user = currentUser(req);
    const where: string[] = [];
    const params: unknown[] = [];
    if (user.role === 'student') where.push('is_published');
    if (q.search) {
      params.push(`%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      where.push(`title ILIKE $${params.length}`);
    }
    if (q.difficulty) {
      params.push(q.difficulty);
      where.push(`difficulty = $${params.length}`);
    }
    if (q.tag) {
      params.push(q.tag);
      where.push(`$${params.length} = ANY (tags)`);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const total = await pool.query<{ count: string }>(
      `SELECT count(*) FROM problems ${whereSql}`,
      params,
    );
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query<ProblemRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM problems ${whereSql}
       ORDER BY created_at DESC, slug LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json({
      data: rows.map(problemSummary),
      meta: { page: q.page, pageSize: q.pageSize, total: Number(total.rows[0]?.count ?? 0) },
    });
  });

  router.get('/problems/:slug', async (req, res) => {
    const user = currentUser(req);
    const { rows } = await pool.query<ProblemDetailRow>(
      `SELECT ${SUMMARY_COLUMNS}, statement_md, float_tolerance, version FROM problems WHERE slug = $1`,
      [req.params.slug],
    );
    const problem = rows[0];
    if (!problem || (!problem.is_published && user.role === 'student')) {
      throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
    }
    // Tiêu chí 2.4: chỉ trả test mẫu (is_sample), không bao giờ trả test ẩn cho bất kỳ ai qua route này.
    const samples = await pool.query<{ ord: number; input: string; expected_output: string }>(
      `SELECT ord, input, expected_output FROM test_cases
       WHERE problem_id = $1 AND is_sample ORDER BY ord`,
      [problem.id],
    );
    res.json({
      ...problemSummary(problem),
      statementMd: problem.statement_md,
      outputLimitKb: problem.output_limit_kb,
      checker: problem.checker,
      floatTolerance: problem.float_tolerance,
      version: problem.version,
      samples: samples.rows.map((t) => ({
        order: t.ord,
        input: t.input,
        expectedOutput: t.expected_output,
      })),
    });
  });

  router.post('/problems', requireRole('lecturer', 'admin'), async (req, res) => {
    const body = parse(createSchema, req.body);
    const user = currentUser(req);
    try {
      const created = await withTransaction(pool, async (client) => {
        const { rows } = await client.query<ProblemRow>(
          `INSERT INTO problems (slug, title, statement_md, difficulty, tags, allowed_languages,
             time_limit_ms, memory_limit_kb, output_limit_kb, checker, float_tolerance, is_published, author_id)
           VALUES ($1, $2, $3, $4, $5, $6::programming_language[], $7, $8, $9, $10, $11, $12, $13)
           RETURNING ${SUMMARY_COLUMNS}`,
          [
            body.slug,
            body.title,
            body.statementMd,
            body.difficulty,
            body.tags,
            body.allowedLanguages,
            body.timeLimitMs,
            body.memoryLimitKb,
            body.outputLimitKb,
            body.checker,
            body.floatTolerance ?? null,
            body.isPublished,
            user.id,
          ],
        );
        const problem = rows[0]!;
        for (const [index, t] of body.testCases.entries()) {
          await client.query(
            `INSERT INTO test_cases (problem_id, ord, input, expected_output, weight, is_sample)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [problem.id, index + 1, t.input, t.expectedOutput, t.weight, t.isSample],
          );
        }
        return problem;
      });
      res.status(201).json(problemSummary(created));
    } catch (error) {
      if (isUniqueViolation(error)) throw new HttpError(409, 'CONFLICT', 'slug đã tồn tại');
      throw error;
    }
  });

  router.patch('/problems/:id', requireRole('lecturer', 'admin'), async (req, res) => {
    const id = parse(uuidParam, req.params.id);
    const body = parse(updateSchema, req.body);
    const user = currentUser(req);
    const updated = await withTransaction(pool, async (client) => {
      const current = await lockOwnedProblem(client, id, user);
      const checker = body.checker ?? current.checker;
      const tolerance = body.floatTolerance !== undefined ? body.floatTolerance : current.float_tolerance;
      if (checker === 'float' && tolerance === null) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ', [
          { field: 'floatTolerance', message: 'checker float cần floatTolerance' },
        ]);
      }
      const columns: [string, unknown][] = [
        ['title', body.title],
        ['statement_md', body.statementMd],
        ['difficulty', body.difficulty],
        ['tags', body.tags],
        ['allowed_languages', body.allowedLanguages],
        ['time_limit_ms', body.timeLimitMs],
        ['memory_limit_kb', body.memoryLimitKb],
        ['output_limit_kb', body.outputLimitKb],
        ['checker', body.checker],
        ['float_tolerance', body.floatTolerance],
        ['is_published', body.isPublished],
      ];
      const sets: string[] = [];
      const params: unknown[] = [id];
      for (const [column, value] of columns) {
        if (value === undefined) continue;
        params.push(value);
        const cast = column === 'allowed_languages' ? '::programming_language[]' : '';
        sets.push(`${column} = $${params.length}${cast}`);
      }
      // Giới hạn hoặc cách chấm đổi -> kết quả chấm có thể khác -> tăng version
      const gradingKeys = ['timeLimitMs', 'memoryLimitKb', 'outputLimitKb', 'checker', 'floatTolerance'];
      if (gradingKeys.some((key) => key in body)) sets.push('version = version + 1');
      const { rows } = await client.query<ProblemRow>(
        `UPDATE problems SET ${sets.join(', ')} WHERE id = $1 RETURNING ${SUMMARY_COLUMNS}`,
        params,
      );
      return rows[0]!;
    });
    res.json(problemSummary(updated));
  });

  /** Đề đã có bài nộp chỉ bị ẩn (bài nộp tham chiếu đề, ON DELETE RESTRICT); chưa có thì xoá hẳn. */
  router.delete('/problems/:id', requireRole('lecturer', 'admin'), async (req, res) => {
    const id = parse(uuidParam, req.params.id);
    const user = currentUser(req);
    const result = await withTransaction(pool, async (client) => {
      await lockOwnedProblem(client, id, user);
      const used = await client.query('SELECT 1 FROM submissions WHERE problem_id = $1 LIMIT 1', [id]);
      if (used.rowCount) {
        await client.query('UPDATE problems SET is_published = false WHERE id = $1', [id]);
        return 'hidden' as const;
      }
      await client.query(SQL_DELETE_PROBLEM, [id]);
      return 'deleted' as const;
    });
    res.json({ id, result });
  });

  router.get('/problems/:id/test-cases', requireRole('lecturer', 'admin'), async (req, res) => {
    const id = parse(uuidParam, req.params.id);
    const user = currentUser(req);
    const rows = await withTransaction(pool, async (client) => {
      await lockOwnedProblem(client, id, user);
      const tests = await client.query<TestCaseRow>(
        `SELECT id, ord, input, expected_output, weight, is_sample FROM test_cases
         WHERE problem_id = $1 ORDER BY ord`,
        [id],
      );
      return tests.rows;
    });
    res.json({ data: rows.map(testCaseView) });
  });

  router.post('/problems/:id/test-cases', requireRole('lecturer', 'admin'), async (req, res) => {
    const id = parse(uuidParam, req.params.id);
    const body = parse(testCaseSchema, req.body);
    const user = currentUser(req);
    const created = await withTransaction(pool, async (client) => {
      await lockOwnedProblem(client, id, user);
      const { rows } = await client.query<TestCaseRow>(
        `INSERT INTO test_cases (problem_id, ord, input, expected_output, weight, is_sample)
         SELECT $1, COALESCE(max(ord), 0) + 1, $2, $3, $4, $5 FROM test_cases WHERE problem_id = $1
         HAVING count(*) < 100
         RETURNING id, ord, input, expected_output, weight, is_sample`,
        [id, body.input, body.expectedOutput, body.weight, body.isSample],
      );
      if (!rows[0]) throw new HttpError(409, 'CONFLICT', 'Mỗi đề tối đa 100 test case');
      return { test: rows[0], version: await bumpVersion(client, id) };
    });
    res.status(201).json({ ...testCaseView(created.test), problemVersion: created.version });
  });

  router.put('/problems/:id/test-cases/:testId', requireRole('lecturer', 'admin'), async (req, res) => {
    const id = parse(uuidParam, req.params.id);
    const testId = parse(uuidParam, req.params.testId);
    const body = parse(testCaseUpdateSchema, req.body);
    const user = currentUser(req);
    const updated = await withTransaction(pool, async (client) => {
      await lockOwnedProblem(client, id, user);
      const { rows } = await client.query<TestCaseRow>(
        `UPDATE test_cases SET input = COALESCE($3, input), expected_output = COALESCE($4, expected_output),
           weight = COALESCE($5, weight), is_sample = COALESCE($6, is_sample)
         WHERE id = $2 AND problem_id = $1
         RETURNING id, ord, input, expected_output, weight, is_sample`,
        [id, testId, body.input ?? null, body.expectedOutput ?? null, body.weight ?? null, body.isSample ?? null],
      );
      if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy test case');
      return { test: rows[0], version: await bumpVersion(client, id) };
    });
    res.json({ ...testCaseView(updated.test), problemVersion: updated.version });
  });

  router.delete('/problems/:id/test-cases/:testId', requireRole('lecturer', 'admin'), async (req, res) => {
    const id = parse(uuidParam, req.params.id);
    const testId = parse(uuidParam, req.params.testId);
    const user = currentUser(req);
    const version = await withTransaction(pool, async (client) => {
      await lockOwnedProblem(client, id, user);
      const count = await client.query<{ n: string }>(
        'SELECT count(*) AS n FROM test_cases WHERE problem_id = $1',
        [id],
      );
      const removed = await client.query(SQL_DELETE_TEST_CASE, [id, testId]);
      if (!removed.rowCount) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy test case');
      if (Number(count.rows[0]!.n) <= 1) {
        throw new HttpError(409, 'CONFLICT', 'Đề phải còn ít nhất một test case');
      }
      return bumpVersion(client, id);
    });
    res.json({ id: testId, deleted: true, problemVersion: version });
  });

  return router;
}
