import type { ValidateFunction } from 'ajv';
import type { PoolClient } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import { enqueueGradingJob, loadProblemForJob, MAX_ATTEMPT } from './grading-job.js';
import { VaultUnavailableError, type SourceVault } from './source-vault.js';

export interface RejudgeResult {
  id: string;
  attempt: number;
  status: 'queued';
}

/**
 * Chấm lại một bài nộp (docs/worker-contract.md mục 5): `attempt + 1`, job_id mới, xoá kết quả cũ và ghi outbox trong
 * cùng transaction của caller. Dùng bộ test hiện tại của đề (problem_version cập nhật theo).
 * Kết quả của attempt cũ đến muộn bị Backend bỏ qua (chỉ ghi khi đúng attempt).
 */
export async function rejudgeSubmission(
  client: PoolClient,
  validateJob: ValidateFunction,
  submissionId: string,
  sourceVault: SourceVault,
): Promise<RejudgeResult> {
  const { rows } = await client.query<{
    id: string;
    problem_id: string;
    status: string;
    attempt: number;
    language: string;
    source_code: string;
    source_encrypted: boolean;
  }>(
    `SELECT id, problem_id, status, attempt, language, source_code, source_encrypted
     FROM submissions WHERE id = $1 FOR UPDATE`,
    [submissionId],
  );
  const submission = rows[0];
  if (!submission) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy bài nộp');
  if (submission.status === 'queued' || submission.status === 'running') {
    throw new HttpError(409, 'CONFLICT', 'Bài nộp đang chờ hoặc đang chấm, chưa thể chấm lại');
  }
  if (submission.attempt >= MAX_ATTEMPT) {
    throw new HttpError(409, 'CONFLICT', `Bài nộp đã chấm ${MAX_ATTEMPT} lần, không thể chấm lại thêm`);
  }
  const problem = await loadProblemForJob(client, submission.problem_id);
  if (!problem) throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
  // Giải mã để kiểm job theo hợp đồng; giá trị lưu lại vẫn là bản mã hiện có (không mã hoá lại)
  let plainSource: string;
  try {
    plainSource = submission.source_encrypted
      ? await sourceVault.decrypt(submission.source_code)
      : submission.source_code;
  } catch (error) {
    if (error instanceof VaultUnavailableError) {
      throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'Dịch vụ mã hoá tạm thời không khả dụng, vui lòng thử lại sau');
    }
    throw error;
  }
  const attempt = submission.attempt + 1;
  const updated = await client.query<{ now: Date }>(
    `UPDATE submissions SET attempt = $2, status = 'queued', problem_version = $3, score = NULL,
       passed_count = NULL, total_count = NULL, max_time_ms = NULL, max_memory_kb = NULL, compile_output = NULL,
       system_message = NULL, worker_id = NULL, started_at = NULL, finished_at = NULL
     WHERE id = $1 RETURNING now()`,
    [submission.id, attempt, problem.version],
  );
  await client.query(SQL_CLEAR_TEST_RESULTS, [submission.id]);
  await enqueueGradingJob(client, validateJob, problem, {
    id: submission.id,
    createdAt: updated.rows[0]!.now,
    attempt,
    language: submission.language,
    sourceCode: plainSource,
    storedSource: submission.source_code,
    encrypted: submission.source_encrypted,
  });
  return { id: submission.id, attempt, status: 'queued' };
}

const SQL_CLEAR_TEST_RESULTS = 'DELETE FROM submission_test_results WHERE submission_id = $1';
