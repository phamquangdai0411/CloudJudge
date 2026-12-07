import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { HttpError } from '../middleware/error-handler.js';
import type { AuthUser, TokenService, UserRole } from './tokens.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

/** Bắt buộc header Authorization: Bearer <JWT>. */
export function requireAuth(tokens: TokenService): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer (\S+)$/.exec(header) : null;
    if (!match?.[1]) {
      next(new HttpError(401, 'UNAUTHENTICATED', 'Cần đăng nhập'));
      return;
    }
    tokens
      .verify(match[1])
      .then((user) => {
        if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
        req.user = user;
        next();
      })
      .catch(next);
  };
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      next(new HttpError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này'));
      return;
    }
    next();
  };
}

export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, 'UNAUTHENTICATED', 'Cần đăng nhập');
  return req.user;
}
