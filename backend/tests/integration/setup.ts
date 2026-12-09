import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { Redis } from 'ioredis';
import { pino } from 'pino';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { RefreshTokenService } from '../../src/auth/refresh-tokens.js';
import { TokenService } from '../../src/auth/tokens.js';
import { createPool, type Pool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { importProblems } from '../../src/services/problem-import.js';
import { loadContracts } from '../../src/services/contracts.js';
import { OutboxRelay } from '../../src/services/outbox-relay.js';
import { queueKeys } from '../../src/services/queue-keys.js';
import { SubmissionRateLimiter } from '../../src/services/rate-limit.js';
import { ResultConsumer } from '../../src/services/result-consumer.js';
import { ResultReaper } from '../../src/services/result-reaper.js';
import { PlainSourceVault, type SourceVault } from '../../src/services/source-vault.js';

/** Test tích hợp cần PostgreSQL + Redis thật: TEST_DATABASE_URL, TEST_REDIS_URL. Thiếu -> bỏ qua. */
export const DATABASE_URL = process.env['TEST_DATABASE_URL'];
export const REDIS_URL = process.env['TEST_REDIS_URL'];
export const hasInfra = Boolean(DATABASE_URL && REDIS_URL);

export const repoPath = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

export interface Harness {
  app: ReturnType<typeof createApp>;
  pool: Pool;
  redis: Redis;
  relay: OutboxRelay;
  consumer: ResultConsumer;
  reaper: ResultReaper;
  keys: ReturnType<typeof queueKeys>;
  contracts: ReturnType<typeof loadContracts>;
  vault: SourceVault;
  close: () => Promise<void>;
}

/** Xoá sạch schema rồi áp dụng migration + nạp đề mẫu. Khóa Redis có tiền tố ngẫu nhiên cho mỗi lần chạy. */
export async function createHarness(
  options: { rateLimit?: number; vault?: SourceVault } = {},
): Promise<Harness> {
  // Tiền tố nằm trong ~cloudjudge:* để chạy được với user ACL `backend` của cụm
  const prefix = `cloudjudge:test-${randomBytes(4).toString('hex')}`;
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    SUBMISSION_RATE_LIMIT_PER_MIN: String(options.rateLimit ?? 0),
    BACKEND_INSTANCE_ID: 'backend-test',
    REDIS_QUEUE_PENDING: `${prefix}:pending`,
    REDIS_QUEUE_PROCESSING_PREFIX: `${prefix}:processing`,
    REDIS_QUEUE_DEAD: `${prefix}:dead`,
    REDIS_QUEUE_INFLIGHT: `${prefix}:inflight`,
    REDIS_RESULTS: `${prefix}:results`,
    REDIS_RESULTS_PROCESSING_PREFIX: `${prefix}:results:processing`,
    REDIS_HEARTBEAT_PREFIX: `${prefix}:heartbeat`,
    REDIS_RATE_LIMIT_PREFIX: `${prefix}:ratelimit`,
  });
  const logger = pino({ level: 'silent' });
  const pool = createPool(DATABASE_URL!, 5);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await runMigrations(pool, repoPath('database/migrations'));
  await importProblems(pool, repoPath('problems'));
  const redis = new Redis(REDIS_URL!, { maxRetriesPerRequest: 1 });
  const keys = queueKeys(config);
  const contracts = loadContracts();
  const vault = options.vault ?? new PlainSourceVault();
  const relay = new OutboxRelay(pool, redis, keys.pending, logger, { vault });
  const consumer = new ResultConsumer(pool, redis, redis, keys, 'backend-test', contracts.result, logger);
  const reaper = new ResultReaper(redis, keys, 'backend-test', logger);
  const app = createApp({
    config,
    logger,
    api: {
      pool,
      tokens: new TokenService('x'.repeat(48), '1h'),
      rateLimiter: new SubmissionRateLimiter(
        redis,
        keys.rateLimitPrefix,
        config.SUBMISSION_RATE_LIMIT_PER_MIN,
        logger,
      ),
      validateJob: contracts.job,
      refreshTokens: new RefreshTokenService(pool, 7 * 24 * 60 * 60 * 1000),
      sourceVault: vault,
      redis,
      keys,
      onQueued: () => undefined,
    },
  });
  return {
    app,
    pool,
    redis,
    relay,
    consumer,
    reaper,
    keys,
    contracts,
    vault,
    close: async () => {
      // SCAN thay KEYS: KEYS thuộc @dangerous, user `backend` không được dùng
      let cursor = '0';
      do {
        const [next, found] = await redis.scan(cursor, 'MATCH', `${prefix}:*`, 'COUNT', 100);
        cursor = next;
        if (found.length > 0) await redis.del(...found);
      } while (cursor !== '0');
      redis.disconnect();
      await pool.end();
    },
  };
}
