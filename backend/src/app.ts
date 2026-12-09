import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createHealthRouter, type ReadinessCheck } from './routes/health.js';
import { createAuthRouter } from './routes/auth.js';
import { createProblemsRouter } from './routes/problems.js';
import { createSubmissionsRouter } from './routes/submissions.js';
import { createLecturerRouter } from './routes/lecturer.js';
import { createCoursesRouter } from './routes/courses.js';
import { createAdminRouter } from './routes/admin.js';
import { createOpsRouter } from './routes/ops.js';
import type { OpsMonitor } from './services/ops/monitor.js';
import { createHttpMetrics } from './services/metrics.js';
import type { Redis } from 'ioredis';
import type { QueueKeys } from './services/queue-keys.js';
import type { TokenService } from './auth/tokens.js';
import type { Pool } from './db/pool.js';
import type { SubmissionRateLimiter } from './services/rate-limit.js';
import type { ValidateFunction } from 'ajv';
import type { RefreshTokenService } from './auth/refresh-tokens.js';
import type { SourceVault } from './services/source-vault.js';

/** Phụ thuộc của các route /api/v1 cần CSDL. Không truyền -> chỉ có route health (unit test). */
export interface ApiDependencies {
  pool: Pool;
  tokens: TokenService;
  rateLimiter: SubmissionRateLimiter;
  validateJob: ValidateFunction;
  refreshTokens: RefreshTokenService;
  /** Mã hoá mã nguồn bài nộp (Vault Transit) hoặc PlainSourceVault khi SOURCE_ENCRYPTION=off. */
  sourceVault: SourceVault;
  /** Redis cho trang admin (độ dài hàng đợi, Worker, list dead). */
  redis: Redis;
  keys: QueueKeys;
  /** Gọi sau khi một bài nộp được commit (đánh thức outbox relay). */
  onQueued: () => void;
  /** Trang vận hành trực tiếp (OPS_MONITOR_ENABLED). Không có -> /admin/ops/stream trả 503. */
  ops?: OpsMonitor;
}

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  readinessChecks?: ReadinessCheck[];
  api?: ApiDependencies;
}

/** Factory tạo Express app — tách khỏi việc listen để kiểm thử bằng supertest. */
export function createApp({ config, logger, readinessChecks = [], api }: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Chạy sau Ingress/Load Balancer trên Kubernetes

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && incoming.length <= 128 ? incoming : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url?.startsWith('/health/') ?? false },
      // Chỉ log thông tin cần thiết — không ghi header (có thể chứa token/cookie)
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: '512kb' })); // mã nguồn ≤ 64 KiB, sau khi escape JSON có thể dài hơn nhiều

  // /metrics không được Ingress định tuyến ra ngoài (infrastructure/kubernetes/base/ingress.yaml); Prometheus thu trực tiếp từ Pod
  if (config.METRICS_ENABLED) {
    const metrics = createHttpMetrics();
    app.use(metrics.middleware);
    app.get('/metrics', metrics.handler);
  }

  app.use(createHealthRouter(readinessChecks));
  if (api) {
    app.use(
      '/api/v1',
      createAuthRouter({
        ...api,
        allowRegistration: config.ALLOW_REGISTRATION,
        refreshCookie: {
          maxAgeMs: config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
          secure: config.REFRESH_COOKIE_SECURE ?? config.NODE_ENV === 'production',
        },
      }),
    );
    app.use('/api/v1', createProblemsRouter(api));
    app.use('/api/v1', createSubmissionsRouter(api));
    app.use('/api/v1', createCoursesRouter(api));
    app.use('/api/v1', createLecturerRouter(api));
    app.use('/api/v1', createOpsRouter(api));
    app.use('/api/v1', createAdminRouter(api));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
