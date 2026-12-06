import { SignJWT, jwtVerify, errors } from 'jose';

export type UserRole = 'student' | 'lecturer' | 'admin';

export interface AuthUser {
  id: string;
  role: UserRole;
}

const ISSUER = 'cloudjudge';
const AUDIENCE = 'cloudjudge-api';
const ROLES: readonly UserRole[] = ['student', 'lecturer', 'admin'];

export class TokenService {
  private readonly key: Uint8Array;

  constructor(
    secret: string,
    private readonly expiresIn: string,
  ) {
    this.key = new TextEncoder().encode(secret);
  }

  sign(user: AuthUser): Promise<string> {
    return new SignJWT({ role: user.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(this.expiresIn)
      .sign(this.key);
  }

  /** Trả về người dùng nếu token hợp lệ, null nếu sai/hết hạn. */
  async verify(token: string): Promise<AuthUser | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      const role = payload['role'];
      if (typeof payload.sub !== 'string' || !ROLES.includes(role as UserRole)) return null;
      return { id: payload.sub, role: role as UserRole };
    } catch (error) {
      if (error instanceof errors.JOSEError) return null;
      throw error;
    }
  }
}
