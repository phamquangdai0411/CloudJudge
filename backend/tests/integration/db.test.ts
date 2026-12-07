import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, hasInfra, repoPath, type Harness } from './setup.js';
import { runMigrations } from '../../src/db/migrate.js';
import { importProblems } from '../../src/services/problem-import.js';

describe.skipIf(!hasInfra)('migration và nạp đề', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('chạy lại migration không áp dụng lại file đã chạy', async () => {
    const again = await runMigrations(h.pool, repoPath('database/migrations'));
    expect(again.applied).toEqual([]);
    expect(again.skipped).toContain('001_init.sql');
  });

  it('nạp lại đề không đổi -> unchanged; đổi bộ test -> tăng version', async () => {
    expect(await importProblems(h.pool, repoPath('problems'))).toEqual([
      { slug: 'sample-sum', action: 'unchanged', version: 1 },
    ]);
    await h.pool.query(
      `UPDATE test_cases SET expected_output = 'sai' WHERE ord = 2
         AND problem_id = (SELECT id FROM problems WHERE slug = 'sample-sum')`,
    );
    expect(await importProblems(h.pool, repoPath('problems'))).toEqual([
      { slug: 'sample-sum', action: 'updated', version: 2 },
    ]);
    const { rows } = await h.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM test_cases t JOIN problems p ON p.id = t.problem_id WHERE p.slug = 'sample-sum'`,
    );
    expect(Number(rows[0]!.n)).toBe(3);
  });
});
