import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { ValidateFunction } from 'ajv';
import { withTransaction, type Pool } from '../db/pool.js';
import { describeErrors } from './contracts.js';
import type { QueueKeys } from './queue-keys.js';

interface EventBase {
  event: 'started' | 'completed';
  job_id: string;
  submission_id: string;
  attempt: number;
  worker_id: string;
  emitted_at: string;
}

interface TestResult {
  test_case_id: string | null;
  order: number;
  verdict: string;
  time_ms: number | null;
  memory_kb: number | null;
  exit_code: number | null;
  signal: number | null;
  message: string | null;
}

interface CompletedEvent extends EventBase {
  event: 'completed';
  verdict: string;
  score: number;
  passed_count: number;
  total_count: number;
  max_time_ms: number | null;
  max_memory_kb: number | null;
  compile_output: string | null;
  system_message: string | null;
  started_at: string;
  finished_at: string;
  test_results: TestResult[];
}

type GradingEvent = EventBase | CompletedEvent;

function safeSubmissionId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value : undefined;
}

export type ApplyOutcome = 'applied' | 'ignored' | 'invalid';

/** Lỗi dữ liệu/ràng buộc của PostgreSQL (lớp 22, 23): thử lại cũng không qua -> bỏ message, không lặp vô hạn. */
function isPermanentDbError(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' && (code.startsWith('22') || code.startsWith('23'));
}

const truncate = (value: string | null | undefined, max: number): string | null =>
  value == null ? null : value.length > max ? value.slice(0, max) : value;

/**
 * Nhận GradingEvent từ Worker (docs/worker-contract.md bước 5–6) và ghi vào CSDL.
 *
 * BLMOVE results -> results:processing:<backend> (nguyên tử), ghi CSDL, rồi LREM. Backend chết giữa chừng thì
 * message còn trong results:processing:<backend>; ResultReaper của replica khác trả về `results`.
 * Ghi idempotent: chỉ cập nhật khi đúng `attempt` và bài nộp chưa ở trạng thái kết thúc.
 */
export class ResultConsumer {
  private readonly processingKey: string;

  constructor(
    private readonly pool: Pool,
    /** Kết nối riêng cho lệnh chặn BLMOVE (không dùng chung với lệnh thường). */
    private readonly blockingRedis: Redis,
    private readonly redis: Redis,
    private readonly keys: QueueKeys,
    instanceId: string,
    private readonly validate: ValidateFunction,
    private readonly logger: Logger,
  ) {
    this.processingKey = `${keys.resultsProcessingPrefix}:${instanceId}`;
  }

  /** Trả các message còn trong list của chính mình về `results` (lúc khởi động / sau lỗi). */
  async requeueOwn(): Promise<number> {
    let moved = 0;
    while ((await this.redis.lmove(this.processingKey, this.keys.results, 'LEFT', 'RIGHT')) !== null) {
      moved += 1;
    }
    if (moved > 0) this.logger.warn({ moved }, 'Trả kết quả chưa ghi xong về hàng đợi results');
    return moved;
  }

  /** Ghi một message vào CSDL. Ném lỗi khi lỗi tạm thời (CSDL mất kết nối...) để message được thử lại. */
  async apply(raw: string): Promise<ApplyOutcome> {
    let event: GradingEvent;
    try {
      event = JSON.parse(raw) as GradingEvent;
    } catch {
      this.logger.warn('Bỏ kết quả không phải JSON');
      return 'invalid';
    }
    if (!this.validate(event)) {
      this.logger.warn(
        { submissionId: safeSubmissionId((event as Partial<EventBase>)?.submission_id), errors: describeErrors(this.validate) },
        'Bỏ kết quả sai hợp đồng GradingEvent',
      );
      return 'invalid';
    }
    try {
      return event.event === 'started'
        ? await this.applyStarted(event)
        : await this.applyCompleted(event as CompletedEvent);
    } catch (error) {
      if (isPermanentDbError(error)) {
        this.logger.error({ err: error, submissionId: event.submission_id }, 'Không ghi được kết quả, bỏ qua');
        return 'invalid';
      }
      throw error;
    }
  }

  private async applyStarted(e: EventBase): Promise<ApplyOutcome> {
    const { rowCount } = await this.pool.query(
      `UPDATE submissions SET status = 'running', started_at = COALESCE(started_at, $3), worker_id = $4
       WHERE id = $1 AND attempt = $2 AND status = 'queued'`,
      [e.submission_id, e.attempt, e.emitted_at, e.worker_id],
    );
    return rowCount ? 'applied' : 'ignored';
  }

  private applyCompleted(e: CompletedEvent): Promise<ApplyOutcome> {
    return withTransaction(this.pool, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE submissions SET status = $3, score = $4, passed_count = $5, total_count = $6,
           max_time_ms = $7, max_memory_kb = $8, compile_output = $9, system_message = $10,
           worker_id = $11, started_at = COALESCE(started_at, $12), finished_at = $13
         WHERE id = $1 AND attempt = $2 AND status IN ('queued', 'running')`,
        [
          e.submission_id,
          e.attempt,
          e.verdict,
          e.score,
          e.passed_count,
          e.total_count,
          e.max_time_ms,
          e.max_memory_kb,
          truncate(e.compile_output, 8192),
          truncate(e.system_message, 2000),
          e.worker_id,
          e.started_at,
          e.finished_at,
        ],
      );
      // Trùng `completed` hoặc attempt cũ (sau rejudge): giữ nguyên kết quả đã ghi (mục 5)
      if (!rowCount) return 'ignored';
      await client.query('DELETE FROM submission_test_results WHERE submission_id = $1', [e.submission_id]);
      for (const t of e.test_results) {
        await client.query(
          `INSERT INTO submission_test_results
             (submission_id, ord, test_case_id, verdict, time_ms, memory_kb, exit_code, signal, message)
           VALUES ($1, $2, (SELECT id FROM test_cases WHERE id = $3::uuid), $4, $5, $6, $7, $8, $9)`,
          [
            e.submission_id,
            t.order,
            t.test_case_id,
            t.verdict,
            t.time_ms,
            t.memory_kb,
            t.exit_code,
            t.signal,
            truncate(t.message, 1024),
          ],
        );
      }
      return 'applied';
    });
  }

  start(signal: AbortSignal, blockTimeoutS = 2): Promise<void> {
    return (async () => {
      let dirty = true; // lúc khởi động: thu hồi phần còn sót của chính mình
      while (!signal.aborted) {
        try {
          if (dirty) {
            await this.requeueOwn();
            dirty = false;
          }
          const raw = await this.blockingRedis.blmove(
            this.keys.results,
            this.processingKey,
            'RIGHT',
            'LEFT',
            blockTimeoutS,
          );
          if (raw === null) continue;
          dirty = true;
          await this.apply(raw);
          await this.redis.lrem(this.processingKey, 1, raw);
          dirty = false;
        } catch (err) {
          if (signal.aborted) break;
          this.logger.warn({ err }, 'Lỗi khi nhận kết quả chấm, thử lại sau 1 s');
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    })();
  }
}
