import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { withTransaction, type Pool } from '../db/pool.js';

export const GRADING_JOB_EVENT = 'grading.job';

/**
 * Outbox relay (ADR-05): POST /submissions ghi bài nộp + outbox_events trong cùng transaction; relay đọc các sự kiện
 * chưa gửi, LPUSH vào `pending`, rồi đánh dấu published_at — cũng trong một transaction có khóa hàng.
 *
 *  - Redis lỗi -> rollback, sự kiện còn nguyên trong CSDL, lượt sau gửi lại (tiêu chí 4.3).
 *  - Đã LPUSH nhưng commit lỗi -> job bị gửi 2 lần; Worker chấm 2 lần, Backend ghi kết quả idempotent
 *    (docs/worker-contract.md mục 5).
 *  - FOR UPDATE SKIP LOCKED: nhiều replica Backend (HPA) chạy relay song song mà không gửi trùng.
 */
export class OutboxRelay {
  private wakeUp: (() => void) | null = null;
  private pendingWake = false;
  private running: Promise<void> | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly redis: Redis,
    private readonly pendingKey: string,
    private readonly logger: Logger,
    private readonly options: { batchSize?: number; pollIntervalMs?: number } = {},
  ) {}

  /** Gửi tối đa một lô. Trả về số sự kiện đã gửi. */
  async publishOnce(): Promise<number> {
    const batchSize = this.options.batchSize ?? 50;
    return withTransaction(this.pool, async (client) => {
      const { rows } = await client.query<{ id: string; payload: unknown }>(
        `SELECT id, payload FROM outbox_events
         WHERE published_at IS NULL AND event_type = $1
         ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED`,
        [GRADING_JOB_EVENT, batchSize],
      );
      if (rows.length === 0) return 0;
      // LPUSH nhiều giá trị: phần tử cuối nằm bên trái nhất; Worker lấy từ bên phải -> sự kiện cũ nhất được chấm trước.
      await this.redis.lpush(this.pendingKey, ...rows.map((row) => JSON.stringify(row.payload)));
      await client.query(
        'UPDATE outbox_events SET published_at = now(), attempts = attempts + 1 WHERE id = ANY ($1::bigint[])',
        [rows.map((row) => row.id)],
      );
      return rows.length;
    });
  }

  /** Báo có sự kiện mới (sau khi commit bài nộp) để relay gửi ngay thay vì chờ lượt poll. */
  notify(): void {
    this.pendingWake = true;
    this.wakeUp?.();
  }

  start(signal: AbortSignal): Promise<void> {
    const pollIntervalMs = this.options.pollIntervalMs ?? 1000;
    this.running = (async () => {
      let backoffMs = 0;
      while (!signal.aborted) {
        try {
          const sent = await this.publishOnce();
          backoffMs = 0;
          if (sent > 0) continue; // có thể còn lô tiếp theo
        } catch (err) {
          backoffMs = Math.min(Math.max(backoffMs * 2, 500), 10_000);
          this.logger.warn({ err, retryInMs: backoffMs }, 'Outbox relay lỗi, sẽ thử lại');
        }
        await this.sleep(backoffMs || pollIntervalMs, signal);
      }
    })();
    return this.running;
  }

  private sleep(ms: number, signal: AbortSignal): Promise<void> {
    if (this.pendingWake) {
      this.pendingWake = false;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        this.wakeUp = null;
        this.pendingWake = false;
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener('abort', done, { once: true });
      this.wakeUp = done;
    });
  }
}
