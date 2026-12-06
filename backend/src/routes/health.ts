import { Router } from 'express';
import { SERVICE_VERSION } from '../version.js';

/**
 * critical = false: lỗi chỉ được báo trong `checks`, không làm Pod mất trạng thái Ready. Dùng cho Redis: khi Redis
 * dừng, Backend vẫn phải nhận bài nộp (outbox giữ job, tiêu chí 4.3) thay vì bị Ingress gỡ khỏi Service.
 */
export type ReadinessCheck = () => Promise<{
  name: string;
  ok: boolean;
  detail?: string;
  critical?: boolean;
}>;

/**
 * Health check:
 *  - /health/live  : liveness probe cho Kubernetes (tiến trình còn phản hồi).
 *  - /health/ready : readiness probe — kiểm tra các phụ thuộc (PostgreSQL bắt buộc; Redis chỉ báo cáo).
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
    const ready = results.every((result) => result.ok || result.critical === false);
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
