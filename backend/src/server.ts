import { Redis } from 'ioredis';
import { ConfigError, loadConfig, requireRuntimeConfig, type RuntimeConfig } from './config/env.js';
import { createApp } from './app.js';
import { createLogger } from './logger.js';
import { RefreshTokenService } from './auth/refresh-tokens.js';
import { TokenService } from './auth/tokens.js';
import { createPool } from './db/pool.js';
import { loadContracts } from './services/contracts.js';
import { OutboxRelay } from './services/outbox-relay.js';
import { queueKeys } from './services/queue-keys.js';
import { SubmissionRateLimiter } from './services/rate-limit.js';
import { ResultConsumer } from './services/result-consumer.js';
import { ResultReaper } from './services/result-reaper.js';
import { seedAdmin } from './services/seed-admin.js';
import { PlainSourceVault, createVaultFromConfig, type SourceVault } from './services/source-vault.js';
import { OpsMonitor } from './services/ops/monitor.js';
import { KubeClient, PrometheusClient, nodeHttpGet } from './services/ops/sources.js';
import { readFile } from 'node:fs/promises';

function loadOrExit(): RuntimeConfig {
  try {
    return requireRuntimeConfig(loadConfig());
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

async function main(): Promise<void> {
  const config = loadOrExit();
  const logger = createLogger(config);
  const keys = queueKeys(config);
  const contracts = loadContracts(config.CONTRACTS_DIR);

  const pool = createPool(config.DATABASE_URL, config.DATABASE_POOL_MAX);
  pool.on('error', (err) => logger.warn({ err }, 'Lỗi kết nối PostgreSQL rảnh'));
  // Redis dừng: lệnh báo lỗi ngay (không xếp hàng chờ) để relay/rate limit xử lý; ioredis tự kết nối lại
  // enableReadyCheck: false — ready check của ioredis gọi INFO, ACL `backend` không cho phép (@dangerous)
  const redisOptions = { maxRetriesPerRequest: 1, enableOfflineQueue: false, enableReadyCheck: false };
  const redis = new Redis(config.REDIS_URL, redisOptions);
  const blockingRedis = new Redis(config.REDIS_URL, { ...redisOptions, maxRetriesPerRequest: null });
  for (const client of [redis, blockingRedis]) {
    client.on('error', (err: Error) => logger.warn({ err: err.message }, 'Lỗi kết nối Redis'));
  }

  seedAdmin(
    pool,
    { email: config.ADMIN_EMAIL, password: config.ADMIN_PASSWORD, fullName: config.ADMIN_FULL_NAME },
    logger,
  ).catch((err: unknown) => logger.error({ err }, 'Không seed được tài khoản admin'));

  let sourceVault: SourceVault;
  if (config.SOURCE_ENCRYPTION === 'vault') {
    // requireRuntimeConfig đã bảo đảm VAULT_ADDR và VAULT_TOKEN_FILE
    sourceVault = await createVaultFromConfig({
      ...config,
      VAULT_ADDR: config.VAULT_ADDR!,
      VAULT_TOKEN_FILE: config.VAULT_TOKEN_FILE!,
    });
    logger.info('Mã nguồn bài nộp được mã hoá bằng Vault Transit');
  } else {
    sourceVault = new PlainSourceVault();
    logger.warn('SOURCE_ENCRYPTION=off: mã nguồn bài nộp lưu dạng rõ trong CSDL (chỉ dùng khi phát triển cục bộ)');
  }

  const stop = new AbortController();
  const relay = new OutboxRelay(pool, redis, keys.pending, logger, { vault: sourceVault });
  const consumer = new ResultConsumer(
    pool,
    blockingRedis,
    redis,
    keys,
    config.BACKEND_INSTANCE_ID,
    contracts.result,
    logger,
  );
  const reaper = new ResultReaper(redis, keys, config.BACKEND_INSTANCE_ID, logger);

  // Trang vận hành trực tiếp: chỉ đọc Kubernetes API + Prometheus (infrastructure/kubernetes/ops/rbac.yaml)
  let ops: OpsMonitor | undefined;
  if (config.OPS_MONITOR_ENABLED) {
    const vaultCa = config.VAULT_CACERT ? await readFile(config.VAULT_CACERT, 'utf8').catch(() => undefined) : undefined;
    ops = new OpsMonitor({
      kube: new KubeClient({
        baseUrl: config.OPS_KUBE_API_URL,
        tokenFile: config.OPS_KUBE_TOKEN_FILE,
        caFile: config.OPS_KUBE_CA_FILE,
      }),
      prometheus: config.OPS_PROMETHEUS_URL ? new PrometheusClient(config.OPS_PROMETHEUS_URL) : null,
      pool,
      redis,
      keys,
      namespaces: config.OPS_NAMESPACES,
      intervalMs: config.OPS_INTERVAL_MS,
      instance: config.BACKEND_INSTANCE_ID,
      logger,
      vault: {
        encryption: config.SOURCE_ENCRYPTION,
        addr: config.VAULT_ADDR,
        transitMount: config.VAULT_TRANSIT_MOUNT,
        httpGet: config.VAULT_ADDR ? nodeHttpGet({ caPem: vaultCa, timeoutMs: 3000, maxBytes: 64 * 1024 }) : undefined,
      },
    });
    logger.info({ namespaces: config.OPS_NAMESPACES }, 'Trang vận hành trực tiếp đã bật');
  }

  const app = createApp({
    config,
    logger,
    readinessChecks: [
      async () => {
        await pool.query('SELECT 1');
        return { name: 'postgres', ok: true };
      },
      async () => {
        try {
          await redis.ping();
          return { name: 'redis', ok: true, critical: false };
        } catch (error) {
          return {
            name: 'redis',
            ok: false,
            critical: false,
            detail: error instanceof Error ? error.message : String(error),
          };
        }
      },
    ],
    api: {
      pool,
      tokens: new TokenService(config.JWT_SECRET, config.JWT_EXPIRES_IN),
      rateLimiter: new SubmissionRateLimiter(
        redis,
        keys.rateLimitPrefix,
        config.SUBMISSION_RATE_LIMIT_PER_MIN,
        logger,
      ),
      validateJob: contracts.job,
      refreshTokens: new RefreshTokenService(pool, config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
      sourceVault,
      redis,
      keys,
      onQueued: () => relay.notify(),
      ops,
    },
  });

  const background = [relay.start(stop.signal)];
  if (config.RESULT_CONSUMER_ENABLED) background.push(consumer.start(stop.signal));
  reaper.start(stop.signal);

  const server = app.listen(config.BACKEND_PORT, () => {
    logger.info(
      { port: config.BACKEND_PORT, env: config.NODE_ENV, instance: config.BACKEND_INSTANCE_ID },
      'CloudJudge backend đã khởi động',
    );
  });

  // Graceful shutdown: Kubernetes gửi SIGTERM trước khi dừng Pod
  const shutdown = (signal: NodeJS.Signals): void => {
    logger.info({ signal }, 'Đang dừng server...');
    stop.abort();
    ops?.shutdown();
    setTimeout(() => {
      logger.warn('Quá thời gian dừng, buộc thoát');
      process.exit(1);
    }, 15_000).unref();
    server.close((err) => {
      // BLMOVE đang chờ tối đa 2 s; đợi vòng nền kết thúc để message đang ghi dở được LREM hoặc còn trong list
      void Promise.allSettled(background)
        .then(() => Promise.allSettled([redis.quit(), blockingRedis.quit(), pool.end()]))
        .then(() => {
          if (err) {
            logger.error({ err }, 'Lỗi khi dừng server');
            process.exit(1);
          }
          process.exit(0);
        });
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err: unknown) => {
  process.stderr.write(`Không khởi động được backend: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
