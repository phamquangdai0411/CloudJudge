import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Giới hạn số bài nộp theo cửa sổ cố định 60 s, đếm trong Redis (dùng chung giữa các replica Backend).
 * Redis lỗi -> cho qua (fail-open): bài nộp vẫn được ghi vào CSDL + outbox (tiêu chí 4.3) thay vì báo lỗi.
 */
export class SubmissionRateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
    private readonly limitPerMinute: number,
    private readonly logger: Logger,
  ) {}

  async check(userId: string): Promise<RateLimitResult> {
    if (this.limitPerMinute === 0) return { allowed: true, retryAfterSeconds: 0 };
    const key = `${this.prefix}:submit:${userId}`;
    try {
      // Pipeline (không dùng MULTI: ACL `backend` không có @transaction). EXPIRE NX chạy mỗi lần nên khóa luôn có hạn
      // kể cả khi tiến trình chết giữa INCR và EXPIRE.
      const results = await this.redis.pipeline().incr(key).expire(key, 60, 'NX').ttl(key).exec();
      const failed = results?.find(([error]) => error);
      if (failed?.[0]) throw failed[0];
      const count = Number(results?.[0]?.[1] ?? 0);
      const ttl = Number(results?.[2]?.[1] ?? 60);
      return { allowed: count <= this.limitPerMinute, retryAfterSeconds: Math.max(ttl, 1) };
    } catch (err) {
      this.logger.warn({ err }, 'Không kiểm tra được giới hạn nộp bài (Redis lỗi), cho qua');
      return { allowed: true, retryAfterSeconds: 0 };
    }
  }
}
