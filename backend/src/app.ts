import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createHealthRouter, type ReadinessCheck } from './routes/health.js';

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  readinessChecks?: ReadinessCheck[];
}

/** Factory tạo Express app — tách khỏi việc listen để kiểm thử bằng supertest. */
export function createApp({ config, logger, readinessChecks = [] }: AppDependencies): Express {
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
  app.use(express.json({ limit: '256kb' }));

  app.use(createHealthRouter(readinessChecks));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
