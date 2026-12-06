import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { withTransaction, type Pool } from '../db/pool.js';

/** Định dạng problems/<slug>/problem.yaml v1 — problems/README.md. */
const problemYaml = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(100),
  title: z.string().min(1).max(200),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  tags: z.array(z.string()).default([]),
  allowed_languages: z.array(z.enum(['c', 'cpp', 'python'])).min(1).default(['c', 'cpp', 'python']),
  limits: z.object({
    time_limit_ms: z.number().int().min(100).max(10_000),
    memory_limit_kb: z.number().int().min(16_384).max(524_288),
    output_limit_kb: z.number().int().min(1).max(65_536),
  }),
  checker: z.object({
    type: z.enum(['exact', 'token', 'float']),
    float_tolerance: z.number().gt(0).max(1).optional(),
  }),
  tests: z
    .array(
      z.object({
        order: z.number().int().min(1),
        input: z.string(),
        output: z.string(),
        weight: z.number().int().min(0).max(1000).default(1),
        sample: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(100),
});

export interface ImportedProblem {
  slug: string;
  action: 'created' | 'updated' | 'unchanged';
  version: number;
}

interface LoadedProblem {
  meta: z.infer<typeof problemYaml>;
  statement: string;
  tests: { ord: number; input: string; expected: string; weight: number; sample: boolean }[];
}

async function loadProblem(dir: string): Promise<LoadedProblem> {
  const meta = problemYaml.parse(parseYaml(await readFile(join(dir, 'problem.yaml'), 'utf8')));
  if (meta.checker.type === 'float' && meta.checker.float_tolerance === undefined) {
    throw new Error(`${meta.slug}: checker float cần float_tolerance`);
  }
  // Đường dẫn test phải nằm trong thư mục đề
  const safe = (p: string) => {
    if (p.startsWith('/') || p.split('/').includes('..')) throw new Error(`${meta.slug}: đường dẫn test không hợp lệ: ${p}`);
    return join(dir, p);
  };
  const tests = await Promise.all(
    [...meta.tests]
      .sort((a, b) => a.order - b.order)
      .map(async (t) => ({
        ord: t.order,
        input: await readFile(safe(t.input), 'utf8'),
        expected: await readFile(safe(t.output), 'utf8'),
        weight: t.weight,
        sample: t.sample,
      })),
  );
  return { meta, statement: await readFile(join(dir, 'statement.md'), 'utf8'), tests };
}

/**
 * Nạp mọi thư mục đề trong `root` vào CSDL (upsert theo slug, công bố luôn). Đề đã có mà đổi giới hạn/checker/test
 * thì thay bộ test và tăng `version` (Worker và bài nộp cũ biết bộ test nào được dùng). Chạy lại nhiều lần an toàn.
 */
export async function importProblems(pool: Pool, root: string): Promise<ImportedProblem[]> {
  const entries = await readdir(root);
  const result: ImportedProblem[] = [];
  for (const name of entries.sort()) {
    const dir = join(root, name);
    if (!(await stat(dir)).isDirectory()) continue;
    try {
      await stat(join(dir, 'problem.yaml'));
    } catch {
      continue;
    }
    const p = await loadProblem(dir);
    result.push(await upsertProblem(pool, p));
  }
  return result;
}

async function upsertProblem(pool: Pool, p: LoadedProblem): Promise<ImportedProblem> {
  const { meta } = p;
  return withTransaction(pool, async (client) => {
    const existing = await client.query<{
      id: string;
      version: number;
      fingerprint: string;
    }>(
      `SELECT pr.id, pr.version,
         json_build_object('limits', json_build_array(pr.time_limit_ms, pr.memory_limit_kb, pr.output_limit_kb),
           'checker', json_build_array(pr.checker, pr.float_tolerance),
           'tests', COALESCE((SELECT json_agg(json_build_array(t.ord, t.input, t.expected_output, t.weight, t.is_sample)
                     ORDER BY t.ord) FROM test_cases t WHERE t.problem_id = pr.id), '[]'::json))::text AS fingerprint
       FROM problems pr WHERE pr.slug = $1 FOR UPDATE`,
      [meta.slug],
    );
    const fingerprint = JSON.stringify({
      limits: [meta.limits.time_limit_ms, meta.limits.memory_limit_kb, meta.limits.output_limit_kb],
      checker: [meta.checker.type, meta.checker.float_tolerance ?? null],
      tests: p.tests.map((t) => [t.ord, t.input, t.expected, t.weight, t.sample]),
    });
    const values = [
      meta.slug,
      meta.title,
      p.statement,
      meta.difficulty,
      meta.tags,
      meta.allowed_languages,
      meta.limits.time_limit_ms,
      meta.limits.memory_limit_kb,
      meta.limits.output_limit_kb,
      meta.checker.type,
      meta.checker.float_tolerance ?? null,
    ];
    const row = existing.rows[0];
    let id: string;
    let version: number;
    let action: ImportedProblem['action'];
    if (!row) {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO problems (slug, title, statement_md, difficulty, tags, allowed_languages, time_limit_ms,
           memory_limit_kb, output_limit_kb, checker, float_tolerance, is_published)
         VALUES ($1, $2, $3, $4, $5, $6::programming_language[], $7, $8, $9, $10, $11, true) RETURNING id`,
        values,
      );
      id = ins.rows[0]!.id;
      version = 1;
      action = 'created';
    } else {
      // So sánh dạng JSON chuẩn hoá của PostgreSQL với bản tính ở đây
      const changed = normalize(row.fingerprint) !== normalize(fingerprint);
      version = changed ? row.version + 1 : row.version;
      id = row.id;
      await client.query(
        `UPDATE problems SET title = $2, statement_md = $3, difficulty = $4, tags = $5,
           allowed_languages = $6::programming_language[], time_limit_ms = $7, memory_limit_kb = $8,
           output_limit_kb = $9, checker = $10, float_tolerance = $11, version = $12
         WHERE slug = $1`,
        [...values, version],
      );
      if (!changed) return { slug: meta.slug, action: 'unchanged', version };
      // Giữ hàng test cũ không được: bài nộp cũ tham chiếu test_case_id (ON DELETE SET NULL) — chấp nhận mất liên kết
      await client.query('DELETE FROM test_cases WHERE problem_id = $1', [id]);
      action = 'updated';
    }
    for (const t of p.tests) {
      await client.query(
        `INSERT INTO test_cases (problem_id, ord, input, expected_output, weight, is_sample)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, t.ord, t.input, t.expected, t.weight, t.sample],
      );
    }
    return { slug: meta.slug, action, version };
  });
}

function normalize(json: string): string {
  return JSON.stringify(JSON.parse(json));
}
