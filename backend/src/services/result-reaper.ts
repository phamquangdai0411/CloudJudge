import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { QueueKeys } from './queue-keys.js';

export const HEARTBEAT_TTL_S = 30;
export const HEARTBEAT_INTERVAL_MS = 10_000;
export const REAPER_INTERVAL_MS = 15_000;

/**
 * Heartbeat của Backend và reaper cho list kết quả (docs/worker-contract.md mục 1.3, dòng "Backend chết").
 * Replica Backend chết giữa lúc ghi kết quả -> message còn trong results:processing:<id>; replica khác thấy
 * heartbeat:<id> đã hết hạn thì LMOVE LEFT RIGHT trả từng message về đầu `results` (giữ thứ tự: cũ nhất được
 * xử lý trước).
 */
export class ResultReaper {
  constructor(
    private readonly redis: Redis,
    private readonly keys: QueueKeys,
    private readonly instanceId: string,
    private readonly logger: Logger,
  ) {}

  beat(): Promise<unknown> {
    return this.redis.set(`${this.keys.heartbeatPrefix}:${this.instanceId}`, '1', 'EX', HEARTBEAT_TTL_S);
  }

  async reapOnce(): Promise<number> {
    const prefix = `${this.keys.resultsProcessingPrefix}:`;
    let moved = 0;
    let cursor = '0';
    do {
      const [next, keys] = await this.redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
      cursor = next;
      for (const key of keys) {
        const owner = key.slice(prefix.length);
        if (owner === this.instanceId) continue;
        if (await this.redis.exists(`${this.keys.heartbeatPrefix}:${owner}`)) continue;
        let count = 0;
        while ((await this.redis.lmove(key, this.keys.results, 'LEFT', 'RIGHT')) !== null) count += 1;
        if (count > 0) {
          this.logger.warn({ owner, count }, 'Backend không còn heartbeat: trả kết quả về hàng đợi results');
        }
        moved += count;
      }
    } while (cursor !== '0');
    return moved;
  }

  /** Runs in Backend (min=1), including when KEDA has removed every Worker.
   * Recovery is based on processing lists, NOT the optional inflight marker.
   * A lost heartbeat can cause duplicate delivery; completion remains idempotent.
   */
  async reapWorkersOnce(): Promise<number> {
    const prefix = `${this.keys.workerProcessingPrefix}:`;
    let moved = 0;
    let cursor = '0';
    do {
      const [next, found] = await this.redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
      cursor = next;
      for (const key of found) {
        const owner = key.slice(prefix.length);
        if (await this.redis.exists(`${this.keys.heartbeatPrefix}:${owner}`)) continue;
        while ((await this.redis.lmove(key, this.keys.pending, 'LEFT', 'RIGHT')) !== null) moved += 1;
        await this.redis.lrem(this.keys.inflight, 0, owner);
      }
    } while (cursor !== '0');
    return moved;
  }

  start(signal: AbortSignal): void {
    const safe = (label: string, fn: () => Promise<unknown>) => () => {
      fn().catch((err: unknown) => this.logger.warn({ err }, label));
    };
    safe('Không gửi được heartbeat', () => this.beat())();
    const heartbeat = setInterval(safe('Không gửi được heartbeat', () => this.beat()), HEARTBEAT_INTERVAL_MS);
    safe('Worker recovery failed', () => this.reapWorkersOnce())();
    const workerReaper = setInterval(safe('Worker recovery failed', () => this.reapWorkersOnce()), REAPER_INTERVAL_MS);
    const reaper = setInterval(safe('Lỗi reaper kết quả', () => this.reapOnce()), REAPER_INTERVAL_MS);
    signal.addEventListener(
      'abort',
      () => {
        clearInterval(heartbeat);
        clearInterval(reaper);
        clearInterval(workerReaper);
      },
      { once: true },
    );
  }
}
