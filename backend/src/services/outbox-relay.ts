import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { withTransaction, type Pool } from '../db/pool.js';
import { PlainSourceVault, VaultUnavailableError, type SourceVault } from './source-vault.js';

export const GRADING_JOB_EVENT = 'grading.job';

/**
 * Outbox relay (ADR-05): POST /submissions ghi bài nộp + outbox_events trong cùng transaction; relay đọc các sự kiện
 * chưa gửi, LPUSH vào `pending`, rồi đánh dấu published_at — cũng trong một transaction có khóa hàng.
 *
 *  - Redis lỗi -> rollback, sự kiện còn nguyên trong CSDL, lượt sau gửi lại (tiêu chí 4.3).
 *  - Đã LPUSH nhưng commit lỗi -> job bị gửi 2 lần; Worker chấm 2 lần, Backend ghi kết quả idempotent
 *    (docs/worker-contract.md mục 5).
 *  - FOR UPDATE SKIP LOCKED: nhiều replica Backend (HPA) chạy relay song song mà không gửi trùng.
 *  - Sự kiện có `source_encrypted`: payload trong CSDL mang bản mã; relay giải mã ngay trước khi LPUSH. Vault tạm lỗi ->
 *    rollback và thử lại (không mất bài). Bản mã hỏng vĩnh viễn -> bài nộp đó thành `system_error`, không chặn các sự
 *    kiện khác trong lô.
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
    private readonly options: { batchSize?: number; pollIntervalMs?: number; vault?: SourceVault } = {},
  ) {
    this.vault = options.vault ?? new PlainSourceVault();
  }

  private readonly vault: SourceVault;

  /** Gửi tối đa một lô. Trả về số sự kiện đã gửi. */
  async publishOnce(): Promise<number> {
    const batchSize = this.options.batchSize ?? 50;
    return withTransaction(this.pool, async (client) => {
      const { rows } = await client.query<{
        id: string;
        aggregate_id: string;
        payload: unknown;
        source_encrypted: boolean;
      }>(
        `SELECT id, aggregate_id, payload, source_encrypted FROM outbox_events
         WHERE published_at IS NULL AND event_type = $1
         ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED`,
        [GRADING_JOB_EVENT, batchSize],
      );
      if (rows.length === 0) return 0;
      const jobs: string[] = [];
      for (const row of rows) {
        try {
          jobs.push(JSON.stringify(await this.plainPayload(row)));
        } catch (error) {
          if (error instanceof VaultUnavailableError) throw error; // tạm thời: rollback cả lô, lượt sau thử lại
          // Hỏng vĩnh viễn: không để một sự kiện chặn cả hàng đợi. Không ghi nội dung/bản mã vào log.
          this.logger.error({ outboxId: row.id, submissionId: row.aggregate_id }, 'Không giải mã được mã nguồn của job');
          await client.query(
            `UPDATE submissions SET status = 'system_error', finished_at = now(),
               system_message = 'Không giải mã được mã nguồn đã lưu; hãy nộp lại bài'
             WHERE id = $1 AND status = 'queued'`,
            [row.aggregate_id],
          );
        }
      }
      // LPUSH nhiều giá trị: phần tử cuối nằm bên trái nhất; Worker lấy từ bên phải -> sự kiện cũ nhất được chấm trước.
      if (jobs.length > 0) await this.redis.lpush(this.pendingKey, ...jobs);
      await client.query(
        'UPDATE outbox_events SET published_at = now(), attempts = attempts + 1 WHERE id = ANY ($1::bigint[])',
        [rows.map((row) => row.id)],
      );
      return rows.length;
    });
  }

  /** Payload gửi Worker: giải mã `source_code` nếu sự kiện mang bản mã. */
  private async plainPayload(row: { payload: unknown; source_encrypted: boolean }): Promise<unknown> {
    if (!row.source_encrypted) return row.payload;
    const payload = row.payload as Record<string, unknown>;
    const stored = payload['source_code'];
    if (typeof stored !== 'string') throw new Error('payload thiếu source_code');
    return { ...payload, source_code: await this.vault.decrypt(stored) };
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
