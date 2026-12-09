import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Vault giả cho test: Kubernetes auth + Transit (AES-256-GCM thật, bản mã dạng 'vault:v1:<base64>').
 * Mô phỏng lỗi để kiểm tra Backend: sealed (503), thu hồi token (403), lease ngắn.
 */
export interface FakeVault {
  url: string;
  stats: { logins: number; encrypts: number; decrypts: number; lastToken: string | null; lastLoginBody: unknown };
  /** Mọi bản rõ từng gặp — test dùng để chắc chắn bản rõ không lọt vào chỗ không được phép. */
  failWith: (status: number | null) => void;
  revokeTokens: () => void;
  setLeaseSeconds: (n: number) => void;
  close: () => Promise<void>;
}

export const FAKE_ROLE = 'backend';
export const FAKE_JWT = 'jwt-gia-lap-cua-serviceaccount';

export async function startFakeVault(options: { key?: string; role?: string; jwt?: string } = {}): Promise<FakeVault> {
  const keyName = options.key ?? 'cloudjudge-source';
  const role = options.role ?? FAKE_ROLE;
  const jwt = options.jwt ?? FAKE_JWT;
  const aesKey = randomBytes(32);
  const valid = new Set<string>();
  let failStatus: number | null = null;
  let lease = 3600;
  const stats: FakeVault['stats'] = { logins: 0, encrypts: 0, decrypts: 0, lastToken: null, lastLoginBody: null };

  const reply = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (failStatus !== null) return reply(res, failStatus, { errors: ['gia lap loi'] });
      let body: Record<string, string> = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        return reply(res, 400, { errors: ['json hong'] });
      }
      const url = req.url ?? '';
      if (url === '/v1/auth/kubernetes/login') {
        stats.lastLoginBody = body;
        if (body['role'] !== role || body['jwt'] !== jwt) return reply(res, 403, { errors: ['permission denied'] });
        stats.logins++;
        const token = `hvs.${randomBytes(12).toString('hex')}`;
        valid.add(token);
        return reply(res, 200, { auth: { client_token: token, lease_duration: lease } });
      }
      const token = req.headers['x-vault-token'];
      stats.lastToken = typeof token === 'string' ? token : null;
      if (typeof token !== 'string' || !valid.has(token)) return reply(res, 403, { errors: ['permission denied'] });

      if (url === `/v1/transit/encrypt/${keyName}`) {
        stats.encrypts++;
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', aesKey, iv);
        const ct = Buffer.concat([cipher.update(Buffer.from(body['plaintext'] ?? '', 'base64')), cipher.final()]);
        const blob = Buffer.concat([iv, ct, cipher.getAuthTag()]).toString('base64');
        return reply(res, 200, { data: { ciphertext: `vault:v1:${blob}`, key_version: 1 } });
      }
      if (url === `/v1/transit/decrypt/${keyName}`) {
        stats.decrypts++;
        const m = /^vault:v1:(.+)$/.exec(body['ciphertext'] ?? '');
        if (!m) return reply(res, 400, { errors: ['invalid ciphertext'] });
        try {
          const raw = Buffer.from(m[1]!, 'base64');
          const decipher = createDecipheriv('aes-256-gcm', aesKey, raw.subarray(0, 12));
          decipher.setAuthTag(raw.subarray(raw.length - 16));
          const pt = Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]);
          return reply(res, 200, { data: { plaintext: pt.toString('base64') } });
        } catch {
          return reply(res, 400, { errors: ['message authentication failed'] });
        }
      }
      return reply(res, 404, { errors: ['unsupported path'] });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    stats,
    failWith: (status) => {
      failStatus = status;
    },
    revokeTokens: () => valid.clear(),
    setLeaseSeconds: (n) => {
      lease = n;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
