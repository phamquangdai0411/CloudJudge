import { Router } from 'express';
import { SERVICE_VERSION } from '../version.js';

export type ReadinessCheck = () => Promise<{ name: string; ok: boolean; detail?: string }>;

/**
 * Health check:
 *  - /health/live  : liveness probe cho Kubernetes (tiến trình còn phản hồi).
 *  - /health/ready : readiness probe — kiểm tra các phụ thuộc (DB, Redis từ Giai đoạn 2).
 *  - /api/v1/health: thông tin tổng quan cho Frontend / giám sát.
 */
export function createHealthRouter(checks: ReadinessCheck[] = []): Router {
  const router = Router();

  router.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/health/ready', async (_req, res) => {
    const results = await Promise.all(
      checks.map(async (check) => {
        try {
          return await check();
        } catch (error) {
          return {
            name: 'unknown',
            ok: false,
            detail: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
    const ready = results.every((result) => result.ok);
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', checks: results });
  });

  router.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'cloudjudge-backend',
      version: SERVICE_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
