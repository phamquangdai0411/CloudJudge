import { randomUUID } from 'node:crypto';
import type { ValidateFunction } from 'ajv';
import type { PoolClient } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import { describeErrors } from './contracts.js';
import { GRADING_JOB_EVENT } from './outbox-relay.js';

/** docs/worker-contract.md mục 2: tổng message ≤ 8 MiB; attempt 1–5. */
const MAX_JOB_BYTES = 8 * 1024 * 1024;
export const MAX_ATTEMPT = 5;

export interface ProblemForJob {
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

/** Đọc đề + khóa FOR SHARE: bộ test không đổi giữa lúc đọc test và ghi bài nộp/outbox. */
export async function loadProblemForJob(
  client: PoolClient,
  problemId: string,
): Promise<ProblemForJob | undefined> {
  const { rows } = await client.query<ProblemForJob>(
    `SELECT id, slug, version, is_published, allowed_languages::text[] AS allowed_languages, time_limit_ms,
       memory_limit_kb, output_limit_kb, checker, float_tolerance
     FROM problems WHERE id = $1 FOR SHARE`,
    [problemId],
  );
  return rows[0];
}

/**
 * Dựng GradingJob (bộ test hiện tại của đề), kiểm tra theo hợp đồng và ghi vào outbox trong transaction của caller.
 * Outbox relay sẽ đẩy job vào Redis sau khi transaction commit.
 */
export async function enqueueGradingJob(
  client: PoolClient,
  validateJob: ValidateFunction,
  problem: ProblemForJob,
  submission: {
    id: string;
    createdAt: Date;
    attempt: number;
    language: string;
    /** Bản rõ — chỉ dùng để kiểm hợp đồng (độ dài, định dạng); KHÔNG ghi xuống CSDL khi bật mã hoá. */
    sourceCode: string;
    /** Giá trị sẽ lưu trong outbox: bản mã Vault nếu `encrypted`, ngược lại là bản rõ. */
    storedSource: string;
    encrypted: boolean;
  },
): Promise<void> {
  const tests = await client.query<{
    id: string;
    ord: number;
    input: string;
    expected_output: string;
    weight: number;
  }>('SELECT id, ord, input, expected_output, weight FROM test_cases WHERE problem_id = $1 ORDER BY ord', [
    problem.id,
  ]);
  if (tests.rows.length === 0 || tests.rows.length > 100) {
    throw new HttpError(409, 'CONFLICT', 'Bài tập chưa có bộ test hợp lệ, chưa thể chấm');
  }
  const job = {
    schema_version: '1.0',
    job_id: randomUUID(),
    submission_id: submission.id,
    attempt: submission.attempt,
    created_at: submission.createdAt.toISOString(),
    language: submission.language,
    source_code: submission.sourceCode,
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
  if (!validateJob(job)) {
    // Lỗi lập trình (dữ liệu CSDL lệch hợp đồng) — không gửi job hỏng cho Worker
    throw new Error(`GradingJob sai hợp đồng: ${describeErrors(validateJob)}`);
  }
  // Job đã hợp lệ theo bản rõ; trong CSDL chỉ lưu bản mã. Outbox relay giải mã ngay trước khi đẩy vào Redis.
  const payload = JSON.stringify({ ...job, source_code: submission.storedSource });
  if (Buffer.byteLength(payload, 'utf8') > MAX_JOB_BYTES) {
    throw new HttpError(409, 'CONFLICT', 'Bộ test của bài quá lớn để gửi chấm (> 8 MiB)');
  }
  await client.query(
    `INSERT INTO outbox_events (aggregate_id, event_type, payload, source_encrypted)
     VALUES ($1, $2, $3::jsonb, $4)`,
    [submission.id, GRADING_JOB_EVENT, payload, submission.encrypted],
  );
}
