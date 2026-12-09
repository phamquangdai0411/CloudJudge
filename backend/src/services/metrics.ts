import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';

/** Nhãn route khi request không khớp route nào (404) — tránh nổ cardinality bởi URL tuỳ ý. */
export const UNMATCHED_ROUTE = 'unmatched';

const SKIPPED_PATHS = new Set(['/metrics']);
const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export interface HttpMetrics {
  registry: Registry;
  /** Middleware đo số request và độ trễ theo (method, route, status). */
  middleware: RequestHandler;
  /** Handler cho GET /metrics (định dạng Prometheus). */
  handler: RequestHandler;
}

/** Route khớp dạng mẫu (vd. /api/v1/submissions/:id), không bao giờ là URL thật có ID. */
export function routeLabel(req: Pick<Request, 'baseUrl' | 'route'>): string {
  const path: unknown = req.route?.path;
  return typeof path === 'string' ? `${req.baseUrl}${path}` : UNMATCHED_ROUTE;
}

/**
 * Registry riêng cho mỗi app (không dùng registry toàn cục) để test độc lập.
 * Không ghi URL thật, header hay body vào nhãn.
 */
export function createHttpMetrics(options: { collectDefault?: boolean } = {}): HttpMetrics {
  const registry = new Registry();
  if (options.collectDefault ?? true) {
    collectDefaultMetrics({ register: registry, prefix: 'cloudjudge_backend_' });
  }

  const requests = new Counter({
    name: 'cloudjudge_http_requests_total',
    help: 'Tổng số request HTTP đã xử lý, theo method, route và mã trạng thái',
    labelNames: ['method', 'route', 'status'] as const,
    registers: [registry],
  });
  const duration = new Histogram({
    name: 'cloudjudge_http_request_duration_seconds',
    help: 'Độ trễ xử lý request HTTP (giây), theo method, route và mã trạng thái',
    labelNames: ['method', 'route', 'status'] as const,
    buckets: LATENCY_BUCKETS,
    registers: [registry],
  });

  const middleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    if (SKIPPED_PATHS.has(req.path)) {
      next();
      return;
    }
    const stop = duration.startTimer();
    res.on('finish', () => {
      const labels = { method: req.method, route: routeLabel(req), status: String(res.statusCode) };
      requests.inc(labels);
      stop(labels);
    });
    next();
  };

  const handler: RequestHandler = async (_req, res, next) => {
    try {
      res.setHeader('Content-Type', registry.contentType);
      res.send(await registry.metrics());
    } catch (error) {
      next(error);
    }
  };

  return { registry, middleware, handler };
}
