import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';

/** Lỗi đọc một nguồn dữ liệu vận hành. `message` đã bằng tiếng Việt và không chứa bí mật. */
export class SourceError extends Error {
  constructor(
    message: string,
    public readonly status = 0,
  ) {
    super(message);
    this.name = 'SourceError';
  }
}

export interface HttpResponse {
  status: number;
  body: string;
}
export type HttpGet = (url: string, headers: Record<string, string>) => Promise<HttpResponse>;

/** GET qua node:http(s) — cần cho CA riêng (Kubernetes API, Vault) mà fetch của Node không nhận trực tiếp. */
export function nodeHttpGet(options: { caPem?: string; timeoutMs: number; maxBytes?: number }): HttpGet {
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  return (url, headers) =>
    new Promise((resolve, reject) => {
      const target = new URL(url);
      const lib = target.protocol === 'https:' ? https : http;
      const req = lib.request(
        target,
        {
          method: 'GET',
          headers,
          timeout: options.timeoutMs,
          ...(target.protocol === 'https:' && options.caPem ? { ca: options.caPem } : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              req.destroy(new Error('phản hồi quá lớn'));
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('hết thời gian chờ')));
      req.on('error', reject);
      req.end();
    });
}

/**
 * Client CHỈ ĐỌC cho Kubernetes API. Token projected (audience mặc định của kube-apiserver) được kubelet làm mới
 * định kỳ nên đọc lại file mỗi phút. Không bao giờ đưa token hay thân phản hồi lỗi vào message.
 */
export class KubeClient {
  private token: { value: string; readAt: number } | null = null;
  private get: HttpGet | null;
  private readonly base: string;

  constructor(
    private readonly options: {
      baseUrl: string;
      tokenFile: string;
      caFile?: string;
      timeoutMs?: number;
      /** Chỉ cho test. */
      httpGet?: HttpGet;
      readText?: (path: string) => Promise<string>;
      now?: () => number;
    },
  ) {
    this.base = options.baseUrl.replace(/\/+$/, '');
    this.get = options.httpGet ?? null;
  }

  private read(path: string): Promise<string> {
    return (this.options.readText ?? ((p: string) => readFile(p, 'utf8')))(path);
  }

  private async transport(): Promise<HttpGet> {
    if (this.get) return this.get;
    let caPem: string | undefined;
    if (this.options.caFile) {
      try {
        caPem = await this.read(this.options.caFile);
      } catch {
        throw new SourceError('Không đọc được CA của Kubernetes API (chưa mount kube-api/ca.crt)');
      }
    }
    this.get = nodeHttpGet({ caPem, timeoutMs: this.options.timeoutMs ?? 5000 });
    return this.get;
  }

  private async bearer(): Promise<string> {
    const now = (this.options.now ?? Date.now)();
    if (this.token && now - this.token.readAt < 60_000) return this.token.value;
    try {
      const value = (await this.read(this.options.tokenFile)).trim();
      this.token = { value, readAt: now };
      return value;
    } catch {
      throw new SourceError('Không đọc được token Kubernetes (chưa mount kube-api/token)');
    }
  }

  private async request(path: string, accept: string): Promise<string> {
    const get = await this.transport();
    const headers = { Authorization: `Bearer ${await this.bearer()}`, Accept: accept };
    let res: HttpResponse;
    try {
      res = await get(`${this.base}${path}`, headers);
    } catch {
      throw new SourceError('Không kết nối được Kubernetes API');
    }
    if (res.status === 200) return res.body;
    if (res.status === 401) this.token = null;
    const reason: Record<number, string> = {
      401: 'Kubernetes API từ chối token',
      403: 'Thiếu quyền RBAC',
      404: 'Không có tài nguyên (chưa cài?)',
    };
    throw new SourceError(`${reason[res.status] ?? `Kubernetes API trả HTTP ${res.status}`}: ${path.split('?')[0]}`, res.status);
  }

  async json<T>(path: string): Promise<T> {
    const body = await this.request(path, 'application/json');
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new SourceError('Kubernetes API trả dữ liệu không đọc được');
    }
  }

  text(path: string): Promise<string> {
    // pods/log: kube-apiserver trả 406 nếu Accept chỉ là text/plain
    return this.request(path, '*/*');
  }
}

export interface PromSeries {
  labels: Record<string, string>;
  points: [number, number | null][];
}

/** Truy vấn Prometheus HTTP API (trong cụm: HTTP thường, không xác thực, chỉ đọc). */
export class PrometheusClient {
  private readonly base: string;
  constructor(
    baseUrl: string,
    private readonly timeoutMs = 5000,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.base = baseUrl.replace(/\/+$/, '');
  }

  private async call(path: string, params: Record<string, string>): Promise<unknown> {
    const url = `${this.base}${path}?${new URLSearchParams(params).toString()}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch {
      throw new SourceError('Không kết nối được Prometheus');
    }
    if (!res.ok) throw new SourceError(`Prometheus trả HTTP ${res.status}`, res.status);
    const body = (await res.json().catch(() => null)) as { status?: string; data?: { result?: unknown } } | null;
    if (body?.status !== 'success') throw new SourceError('Prometheus trả lỗi truy vấn');
    return body.data?.result;
  }

  async range(query: string, start: number, end: number, step: number): Promise<PromSeries[]> {
    const result = (await this.call('/api/v1/query_range', {
      query,
      start: String(start),
      end: String(end),
      step: String(step),
    })) as { metric?: Record<string, string>; values?: [number, string][] }[] | undefined;
    return (result ?? []).map((r) => ({
      labels: r.metric ?? {},
      points: (r.values ?? []).map(([t, v]) => [t, toNumber(v)]),
    }));
  }

  async instant(query: string): Promise<{ labels: Record<string, string>; value: number | null }[]> {
    const result = (await this.call('/api/v1/query', { query })) as
      | { metric?: Record<string, string>; value?: [number, string] }[]
      | undefined;
    return (result ?? []).map((r) => ({ labels: r.metric ?? {}, value: toNumber(r.value?.[1]) }));
  }
}

function toNumber(v: string | undefined): number | null {
  if (v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
