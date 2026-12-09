import { Router, type CookieOptions, type Request, type Response } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/middleware.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import type { TokenService, UserRole } from '../auth/tokens.js';
import { REFRESH_COOKIE, REFRESH_COOKIE_PATH, readCookie, type RefreshTokenService } from '../auth/refresh-tokens.js';
import type { Pool } from '../db/pool.js';
import { HttpError } from '../middleware/error-handler.js';
import { parse } from '../middleware/validate.js';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  student_code: string | null;
  role: UserRole;
  is_active: boolean;
  password_hash: string;
  created_at: Date;
}

const registerSchema = z.object({
  email: z.email({ message: 'Email không hợp lệ' }).max(254),
  password: z
    .string()
    .min(8, { message: 'Mật khẩu tối thiểu 8 ký tự' })
    .max(128, { message: 'Mật khẩu tối đa 128 ký tự' }),
  fullName: z.string().trim().min(1, { message: 'Cần nhập họ tên' }).max(120),
  studentCode: z
    .string()
    .regex(/^[A-Za-z0-9]{3,20}$/, { message: 'Mã sinh viên gồm 3–20 chữ hoặc số' })
    .optional(),
});

const loginSchema = z.object({
  email: z.string().max(254),
  password: z.string().max(128),
});

export function publicUser(row: Omit<UserRow, 'password_hash' | 'is_active'>) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    studentCode: row.student_code,
    role: row.role,
    createdAt: row.created_at.toISOString(),
  };
}

const USER_COLUMNS = 'id, email, full_name, student_code, role, is_active, created_at';

export function createAuthRouter(deps: {
  pool: Pool;
  tokens: TokenService;
  allowRegistration: boolean;
  refreshTokens: RefreshTokenService;
  /** Cookie refresh: thời hạn (ms) và cờ Secure. */
  refreshCookie: { maxAgeMs: number; secure: boolean };
}): Router {
  const { pool, tokens, refreshTokens } = deps;
  const cookieOptions = (): CookieOptions => ({
    httpOnly: true,
    secure: deps.refreshCookie.secure,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    maxAge: deps.refreshCookie.maxAgeMs,
  });
  const setRefreshCookie = (res: Response, token: string) => res.cookie(REFRESH_COOKIE, token, cookieOptions());
  const clearRefreshCookie = (res: Response) =>
    res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(), maxAge: undefined });
  /** Chặn CSRF: form HTML chéo trang không thể thêm header tuỳ ý (và cookie là SameSite=Strict). */
  const requireClientHeader = (req: Request) => {
    if (req.get('x-requested-with') !== 'cloudjudge') {
      throw new HttpError(400, 'BAD_REQUEST', 'Thiếu header X-Requested-With: cloudjudge');
    }
  };
  const router = Router();
  // Hash giả để so sánh khi email không tồn tại: thời gian phản hồi không lộ email nào đã đăng ký.
  const dummyHash = hashPassword('cloudjudge-dummy-password');

  router.post('/auth/register', async (req, res) => {
    if (!deps.allowRegistration) {
      throw new HttpError(403, 'FORBIDDEN', 'Hệ thống đang tắt tự đăng ký tài khoản');
    }
    const body = parse(registerSchema, req.body);
    const passwordHash = await hashPassword(body.password);
    try {
      const { rows } = await pool.query<UserRow>(
        `INSERT INTO users (email, password_hash, full_name, student_code, role)
         VALUES ($1, $2, $3, $4, 'student') RETURNING ${USER_COLUMNS}`,
        [body.email, passwordHash, body.fullName, body.studentCode ?? null],
      );
      const user = rows[0]!;
      res.status(201).json({ user: publicUser(user) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HttpError(409, 'CONFLICT', 'Email hoặc mã sinh viên đã được sử dụng');
      }
      throw error;
    }
  });

  router.post('/auth/login', async (req, res) => {
    const body = parse(loginSchema, req.body);
    const { rows } = await pool.query<UserRow>(
      `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`,
      [body.email],
    );
    const user = rows[0];
    const ok = await verifyPassword(user?.password_hash ?? (await dummyHash), body.password);
    if (!user || !ok || !user.is_active) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'Email hoặc mật khẩu không đúng');
    }
    await pool.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    const accessToken = await tokens.sign({ id: user.id, role: user.role });
    setRefreshCookie(res, (await refreshTokens.issueNewFamily(user.id)).token);
    res.json({ accessToken, tokenType: 'Bearer', user: publicUser(user) });
  });

  /** Làm mới phiên: đổi refresh token (cookie) lấy access token mới; refresh token được xoay vòng. */
  router.post('/auth/refresh', async (req, res) => {
    requireClientHeader(req);
    const presented = readCookie(req.headers.cookie, REFRESH_COOKIE);
    const unauthenticated = () => new HttpError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại');
    if (!presented) throw unauthenticated();
    const result = await refreshTokens.rotate(presented);
    if (!result.ok) {
      // Chạy đua giữa hai tab: giữ nguyên cookie (tab thắng đã nhận cookie mới); các lỗi khác xoá cookie
      if (result.reason !== 'race') clearRefreshCookie(res);
      throw unauthenticated();
    }
    const { rows } = await pool.query<UserRow>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [result.userId]);
    const user = rows[0];
    if (!user?.is_active) {
      await refreshTokens.revokeByToken(result.issued.token);
      clearRefreshCookie(res);
      throw unauthenticated();
    }
    setRefreshCookie(res, result.issued.token);
    // Vai trò lấy lại từ CSDL: đổi role/khoá tài khoản có hiệu lực ở lần làm mới kế tiếp
    const accessToken = await tokens.sign({ id: user.id, role: user.role });
    res.json({ accessToken, tokenType: 'Bearer', user: publicUser(user) });
  });

  /** Đăng xuất phía server: thu hồi cả phiên (refresh token) và xoá cookie. Luôn 204 để không lộ token có hợp lệ không. */
  router.post('/auth/logout', async (req, res) => {
    requireClientHeader(req);
    const presented = readCookie(req.headers.cookie, REFRESH_COOKIE);
    if (presented) await refreshTokens.revokeByToken(presented);
    clearRefreshCookie(res);
    res.status(204).end();
  });

  router.get('/auth/me', requireAuth(tokens), async (req, res) => {
    const { rows } = await pool.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
      [currentUser(req).id],
    );
    const user = rows[0];
    if (!user || !user.is_active) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'Tài khoản không còn hoạt động');
    }
    res.json({ user: publicUser(user) });
  });

  return router;
}

export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';
}
