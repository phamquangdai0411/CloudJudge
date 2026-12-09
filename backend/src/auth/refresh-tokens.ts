import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { withTransaction, type Pool, type PoolClient } from '../db/pool.js';

export const REFRESH_COOKIE = 'cj_refresh';
/** Đường dẫn cookie: trình duyệt chỉ gửi kèm tới các endpoint xác thực, không gửi cho API khác. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
/**
 * Hai tab cùng làm mới với một cookie cùng lúc: request thứ hai thấy token vừa bị xoay vòng. Trong khoảng ân hạn này
 * coi là chạy đua (từ chối request đó, không thu hồi cả họ); quá khoảng này mới coi là dùng lại token bị đánh cắp.
 */
export const ROTATION_GRACE_MS = 10_000;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
  familyId: string;
}

export type RotateResult =
  | { ok: true; userId: string; issued: IssuedRefreshToken }
  | { ok: false; reason: 'missing' | 'expired' | 'revoked' | 'reused' | 'race' };

/** Cắt giá trị cookie `name` từ header Cookie. Không cần cookie-parser. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      const value = part.slice(eq + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export class RefreshTokenService {
  constructor(
    private readonly pool: Pool,
    private readonly ttlMs: number,
  ) {}

  /** Mở họ mới (đăng nhập). Dọn luôn token hết hạn của người dùng này. */
  async issueNewFamily(userId: string): Promise<IssuedRefreshToken> {
    await this.pool.query('DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at < now()', [userId]);
    return this.insert(this.pool, userId, randomUUID());
  }

  /** Xoay vòng: thu hồi token cũ, cấp token mới cùng họ. Atomic (khoá hàng token). */
  rotate(token: string): Promise<RotateResult> {
    return withTransaction(this.pool, async (client) => {
      const { rows } = await client.query<{
        id: string;
        user_id: string;
        family_id: string;
        expires_at: Date;
        revoked_at: Date | null;
        replaced_by: string | null;
      }>(
        `SELECT id, user_id, family_id, expires_at, revoked_at, replaced_by
         FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
        [hashToken(token)],
      );
      const row = rows[0];
      if (!row) return { ok: false, reason: 'missing' } as const;

      if (row.revoked_at) {
        const sinceRevoke = Date.now() - row.revoked_at.getTime();
        if (row.replaced_by && sinceRevoke <= ROTATION_GRACE_MS) return { ok: false, reason: 'race' } as const;
        if (row.replaced_by) {
          // Token đã xoay vòng mà vẫn bị dùng lại sau ân hạn -> nghi bị đánh cắp: thu hồi cả họ
          await client.query(
            'UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE family_id = $1',
            [row.family_id],
          );
          return { ok: false, reason: 'reused' } as const;
        }
        return { ok: false, reason: 'revoked' } as const; // đã đăng xuất / bị thu hồi
      }
      if (row.expires_at.getTime() <= Date.now()) return { ok: false, reason: 'expired' } as const;

      const issued = await this.insert(client, row.user_id, row.family_id);
      await client.query(
        `UPDATE refresh_tokens SET revoked_at = now(),
           replaced_by = (SELECT id FROM refresh_tokens WHERE token_hash = $2)
         WHERE id = $1`,
        [row.id, hashToken(issued.token)],
      );
      return { ok: true, userId: row.user_id, issued } as const;
    });
  }

  /** Đăng xuất: thu hồi cả họ chứa token này (mọi token chưa thu hồi của phiên đó). Token lạ -> không làm gì. */
  async revokeByToken(token: string): Promise<void> {
    await this.pool.query(
      `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now())
       WHERE family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)`,
      [hashToken(token)],
    );
  }

  /** Khoá tài khoản / đặt lại: thu hồi mọi phiên của người dùng. */
  async revokeAllForUser(userId: string, db: Pick<Pool, 'query'> = this.pool): Promise<void> {
    await db.query('UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = $1', [userId]);
  }

  private async insert(
    db: Pick<Pool | PoolClient, 'query'>,
    userId: string,
    familyId: string,
  ): Promise<IssuedRefreshToken> {
    const token = newToken();
    const expiresAt = new Date(Date.now() + this.ttlMs);
    await db.query(
      'INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)',
      [userId, familyId, hashToken(token), expiresAt],
    );
    return { token, expiresAt, familyId };
  }
}
