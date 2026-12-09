import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';

/**
 * Mã hoá/giải mã mã nguồn bài nộp. Chỉ Backend gọi — Worker chạy mã không tin cậy nên không giữ quyền giải mã
 * (infrastructure/kubernetes/README.md mục 5).
 */
export interface SourceVault {
  /** true -> mã nguồn lưu CSDL là bản mã Vault. */
  readonly enabled: boolean;
  encrypt(plaintext: string): Promise<string>;
  decrypt(stored: string): Promise<string>;
}

/** Vault không dùng được tạm thời (sealed, 5xx, mạng, hết thời gian) -> người dùng thử lại, không mất dữ liệu. */
export class VaultUnavailableError extends Error {
  constructor(reason: string) {
    super(`Vault không khả dụng: ${reason}`);
    this.name = 'VaultUnavailableError';
  }
}

/** Vault từ chối yêu cầu (4xx ngoài 403 đã tự thử lại): bản mã hỏng, sai quyền, sai cấu hình. */
export class VaultRequestError extends Error {
  constructor(public readonly status: number, reason: string) {
    super(`Vault từ chối yêu cầu (HTTP ${status}): ${reason}`);
    this.name = 'VaultRequestError';
  }
}

/** Dùng khi SOURCE_ENCRYPTION=off (phát triển cục bộ): mã nguồn lưu dạng rõ. */
export class PlainSourceVault implements SourceVault {
  readonly enabled = false;
  encrypt(plaintext: string): Promise<string> {
    return Promise.resolve(plaintext);
  }
  decrypt(): Promise<string> {
    // Chỉ gọi cho dòng có cờ source_encrypted=true: chạy với SOURCE_ENCRYPTION=off mà CSDL còn bản mã là sai cấu hình,
    // không được đẩy bản mã cho Worker như thể đó là mã nguồn.
    return Promise.reject(new VaultUnavailableError('CSDL có mã nguồn đã mã hoá nhưng SOURCE_ENCRYPTION=off'));
  }
}

export interface VaultTransportRequest {
  method: 'POST';
  url: string;
  headers: Record<string, string>;
  body: string;
}
export interface VaultTransportResponse {
  status: number;
  body: string;
}
export type VaultTransport = (request: VaultTransportRequest) => Promise<VaultTransportResponse>;

export interface VaultTransitOptions {
  addr: string;
  authPath: string;
  role: string;
  tokenFile: string;
  mount: string;
  key: string;
  /** PEM của CA nội bộ (nội dung, không phải đường dẫn). */
  caPem?: string;
  timeoutMs?: number;
  /** Chỉ cho test. */
  transport?: VaultTransport;
  now?: () => number;
}

/** Hạn dùng token tính theo tỉ lệ lease, để làm mới trước khi Vault thu hồi. */
const LEASE_FRACTION = 0.8;
const CIPHERTEXT = /^vault:v\d+:[A-Za-z0-9+/=]+$/;

export function nodeTransport(options: { caPem?: string; timeoutMs: number }): VaultTransport {
  return (request) =>
    new Promise((resolve, reject) => {
      const url = new URL(request.url);
      const lib = url.protocol === 'https:' ? https : http;
      const req = lib.request(
        url,
        {
          method: request.method,
          headers: { ...request.headers, 'Content-Length': String(Buffer.byteLength(request.body)) },
          ...(url.protocol === 'https:' && options.caPem ? { ca: options.caPem } : {}),
          timeout: options.timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('hết thời gian chờ')));
      req.on('error', reject);
      req.end(request.body);
    });
}

/**
 * Vault Transit qua Kubernetes auth. Không bao giờ ghi log/lỗi chứa token, bản rõ, bản mã hay thân phản hồi.
 * Token được đệm tới ~80% lease; gặp 403 thì đăng nhập lại đúng một lần rồi thử lại.
 */
export class VaultTransitVault implements SourceVault {
  readonly enabled = true;
  private token: { value: string; expiresAt: number } | null = null;
  private loginInFlight: Promise<string> | null = null;
  private readonly transport: VaultTransport;
  private readonly now: () => number;
  private readonly base: string;

  constructor(private readonly options: VaultTransitOptions) {
    this.transport =
      options.transport ?? nodeTransport({ caPem: options.caPem, timeoutMs: options.timeoutMs ?? 5000 });
    this.now = options.now ?? Date.now;
    this.base = options.addr.replace(/\/+$/, '');
  }

  async encrypt(plaintext: string): Promise<string> {
    const data = await this.transit('encrypt', { plaintext: Buffer.from(plaintext, 'utf8').toString('base64') });
    const ciphertext = data['ciphertext'];
    if (typeof ciphertext !== 'string' || !CIPHERTEXT.test(ciphertext)) {
      throw new VaultRequestError(200, 'phản hồi mã hoá không đúng định dạng');
    }
    return ciphertext;
  }

  async decrypt(stored: string): Promise<string> {
    const data = await this.transit('decrypt', { ciphertext: stored });
    const plaintext = data['plaintext'];
    if (typeof plaintext !== 'string') throw new VaultRequestError(200, 'phản hồi giải mã không đúng định dạng');
    return Buffer.from(plaintext, 'base64').toString('utf8');
  }

  private async transit(op: 'encrypt' | 'decrypt', body: Record<string, string>): Promise<Record<string, unknown>> {
    const path = `/v1/${encodeURIComponent(this.options.mount)}/${op}/${encodeURIComponent(this.options.key)}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.getToken(attempt > 0);
      const res = await this.send(path, body, { 'X-Vault-Token': token });
      if (res.status === 403 && attempt === 0) {
        this.token = null; // token bị thu hồi/hết hạn sớm: đăng nhập lại rồi thử lại
        continue;
      }
      return this.parseData(res);
    }
    throw new VaultRequestError(403, 'token bị từ chối sau khi đăng nhập lại');
  }

  private getToken(forceRefresh: boolean): Promise<string> {
    if (!forceRefresh && this.token && this.now() < this.token.expiresAt) return Promise.resolve(this.token.value);
    this.loginInFlight ??= this.login().finally(() => {
      this.loginInFlight = null;
    });
    return this.loginInFlight;
  }

  private async login(): Promise<string> {
    let jwt: string;
    try {
      jwt = (await readFile(this.options.tokenFile, 'utf8')).trim();
    } catch {
      throw new VaultUnavailableError('không đọc được file token ServiceAccount');
    }
    const path = `/v1/${this.options.authPath.replace(/^\/+|\/+$/g, '')}/login`;
    const res = await this.send(path, { role: this.options.role, jwt }, {});
    const parsed = this.parse(res);
    const auth = parsed['auth'] as { client_token?: unknown; lease_duration?: unknown } | undefined;
    if (!auth || typeof auth.client_token !== 'string') {
      throw new VaultRequestError(res.status, 'đăng nhập không trả token');
    }
    const lease = typeof auth.lease_duration === 'number' && auth.lease_duration > 0 ? auth.lease_duration : 60;
    this.token = { value: auth.client_token, expiresAt: this.now() + lease * 1000 * LEASE_FRACTION };
    return auth.client_token;
  }

  private async send(
    path: string,
    body: Record<string, string>,
    headers: Record<string, string>,
  ): Promise<VaultTransportResponse> {
    try {
      return await this.transport({
        method: 'POST',
        url: `${this.base}${path}`,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
    } catch {
      // Không đưa message gốc vào lỗi: có thể chứa địa chỉ/chi tiết kết nối
      throw new VaultUnavailableError('không kết nối được tới Vault');
    }
  }

  private parse(res: VaultTransportResponse): Record<string, unknown> {
    if (res.status >= 500) throw new VaultUnavailableError(`HTTP ${res.status}`);
    if (res.status !== 200) throw new VaultRequestError(res.status, 'bị từ chối');
    try {
      const parsed: unknown = JSON.parse(res.body);
      if (typeof parsed === 'object' && parsed !== null) return parsed as Record<string, unknown>;
    } catch {
      /* rơi xuống lỗi chung bên dưới */
    }
    throw new VaultRequestError(res.status, 'phản hồi không phải JSON hợp lệ');
  }

  private parseData(res: VaultTransportResponse): Record<string, unknown> {
    const data = this.parse(res)['data'];
    if (typeof data !== 'object' || data === null) throw new VaultRequestError(res.status, 'thiếu trường data');
    return data as Record<string, unknown>;
  }
}

/** Đọc CA (nếu có) rồi dựng Vault theo cấu hình. */
export async function createVaultFromConfig(config: {
  VAULT_ADDR: string;
  VAULT_CACERT?: string | undefined;
  VAULT_AUTH_PATH: string;
  VAULT_ROLE: string;
  VAULT_TOKEN_FILE: string;
  VAULT_TRANSIT_MOUNT: string;
  VAULT_TRANSIT_KEY: string;
  VAULT_TIMEOUT_MS: number;
}): Promise<SourceVault> {
  const caPem = config.VAULT_CACERT ? await readFile(config.VAULT_CACERT, 'utf8') : undefined;
  return new VaultTransitVault({
    addr: config.VAULT_ADDR,
    authPath: config.VAULT_AUTH_PATH,
    role: config.VAULT_ROLE,
    tokenFile: config.VAULT_TOKEN_FILE,
    mount: config.VAULT_TRANSIT_MOUNT,
    key: config.VAULT_TRANSIT_KEY,
    caPem,
    timeoutMs: config.VAULT_TIMEOUT_MS,
  });
}
