import { Router, type Request } from 'express';
import { decodeJwt } from 'jose';
import { currentUser, requireAuth, requireRole } from '../auth/middleware.js';
import type { TokenService } from '../auth/tokens.js';
import type { Pool } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import type { OpsMonitor } from '../services/ops/monitor.js';

/**
 * Trang "Vận hành trực tiếp" của admin.
 *
 * GET /admin/ops/stream — Server-Sent Events: `snapshot` (trạng thái, mỗi OPS_INTERVAL_MS), `events` (sự kiện mới),
 * `charts` (biểu đồ Prometheus, mỗi 15 s), `reauth` (token sắp hết hạn hoặc tài khoản mất quyền: client mở lại luồng
 * sau khi làm mới token). Trình duyệt gọi bằng fetch + header Authorization (EventSource không gửi được header).
 *
 * Luồng tự đóng khi access token hết hạn và kiểm tra lại mỗi 60 s rằng tài khoản vẫn hoạt động và vẫn là admin
 * (khoá tài khoản hoặc hạ quyền thì luồng dừng, không đợi token hết hạn).
 */
const HEARTBEAT_MS = 15_000;
const RECHECK_MS = 60_000;

function bearer(req: Request): string | null {
  const match = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
  return match?.[1] ?? null;
}

export function createOpsRouter(deps: { tokens: TokenService; pool: Pool; ops?: OpsMonitor }): Router {
  const router = Router();
  router.use('/admin/ops', requireAuth(deps.tokens), requireRole('admin'));

  router.get('/admin/ops/stream', (req, res) => {
    const ops = deps.ops;
    if (!ops) throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'Trang vận hành chưa được bật trên máy chủ (OPS_MONITOR_ENABLED)');
    const user = currentUser(req);
    const token = bearer(req);
    const exp = token ? decodeJwt(token).exp : undefined;

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // ingress-nginx: không gom phản hồi
    res.flushHeaders();

    let closed = false;
    const send = (event: string, data: unknown) => {
      if (closed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const timers: NodeJS.Timeout[] = [];
    let unsubscribe: (() => void) | null = null;
    const close = (reason?: string) => {
      if (closed) return;
      if (reason) send('reauth', { reason });
      closed = true;
      for (const t of timers) clearTimeout(t);
      unsubscribe?.();
      res.end();
    };

    send('hello', { retryMs: 3000 });
    unsubscribe = ops.subscribe({
      snapshot: (s) => send('snapshot', s),
      events: (e) => send('events', e),
      charts: (c) => send('charts', c),
      close: () => close('Máy chủ đang khởi động lại'),
    });
    timers.push(setInterval(() => !closed && res.write(': ping\n\n'), HEARTBEAT_MS));
    if (exp) {
      const ms = exp * 1000 - Date.now() - 5000;
      timers.push(setTimeout(() => close('Phiên sắp hết hạn, đang làm mới'), Math.max(0, Math.min(ms, 2_147_000_000))));
    }
    timers.push(
      setInterval(() => {
        deps.pool
          .query<{ role: string; is_active: boolean }>('SELECT role, is_active FROM users WHERE id = $1', [user.id])
          .then(({ rows }) => {
            const row = rows[0];
            if (!row || !row.is_active || row.role !== 'admin') close('Tài khoản không còn quyền quản trị');
          })
          .catch(() => undefined); // CSDL tạm lỗi: giữ luồng, lần sau kiểm tra lại
      }, RECHECK_MS),
    );
    req.on('close', () => close());
  });

  return router;
}
