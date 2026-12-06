import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth, requireRole } from '../auth/middleware.js';
import type { TokenService } from '../auth/tokens.js';
import { withTransaction, type Pool } from '../db/pool.js';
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

  return router;
}
