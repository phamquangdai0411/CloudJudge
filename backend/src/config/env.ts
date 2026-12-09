import { hostname } from 'node:os';
import { z } from 'zod';

/**
 * Cấu hình được đọc từ biến môi trường và kiểm tra ngay khi khởi động (fail-fast).
 * Không có giá trị bí mật mặc định nào được định nghĩa ở đây.
 *
 * DATABASE_URL, REDIS_URL, JWT_SECRET là tuỳ chọn ở mức schema để unit test dựng app không cần hạ tầng;
 * server.ts gọi requireRuntimeConfig() để bắt buộc chúng khi chạy thật.
 */
const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    )
    .pipe(z.array(z.url({ message: 'CORS_ORIGINS phải là danh sách URL hợp lệ' }))),

  /** Bật GET /metrics (Prometheus). Ingress không công bố đường này ra ngoài. */
  METRICS_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  RESULT_CONSUMER_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  DATABASE_URL: optionalString,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  REDIS_URL: optionalString,
  JWT_SECRET: optionalString.pipe(
    z
      .string()
      .min(32, { message: 'JWT_SECRET phải dài ít nhất 32 ký tự (openssl rand -base64 48)' })
      .optional(),
  ),
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^\d+[smhd]$/, { message: 'JWT_EXPIRES_IN dạng 15m, 1h, 1d' })
    .default('1h'),

  /**
   * Mã hoá mã nguồn bài nộp trước khi ghi CSDL. `vault` = Vault Transit (cần VAULT_ADDR, VAULT_TOKEN_FILE);
   * `off` chỉ dành cho phát triển cục bộ — mã nguồn nằm dạng rõ trong CSDL.
   */
  SOURCE_ENCRYPTION: z.enum(['off', 'vault']).default('off'),
  VAULT_ADDR: optionalString.pipe(z.url({ message: 'VAULT_ADDR phải là URL hợp lệ' }).optional()),
  /** Đường dẫn file CA (PEM) để tin cậy chứng chỉ của Vault (TLS nội bộ). */
  VAULT_CACERT: optionalString,
  VAULT_AUTH_PATH: z.string().default('auth/kubernetes'),
  VAULT_ROLE: z.string().default('backend'),
  /** File chứa JWT của ServiceAccount (projected, audience vault) — đọc lại mỗi lần đăng nhập. */
  VAULT_TOKEN_FILE: optionalString,
  VAULT_TRANSIT_MOUNT: z.string().default('transit'),
  VAULT_TRANSIT_KEY: z.string().default('cloudjudge-source'),
  VAULT_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(5000),

  /** Seed admin đầu tiên khi khởi động (cần cả hai; bỏ trống = không seed). Không ghi đè tài khoản đã có. */
  ADMIN_EMAIL: optionalString.pipe(z.email({ message: 'ADMIN_EMAIL không hợp lệ' }).max(254).optional()),
  ADMIN_PASSWORD: optionalString.pipe(
    z.string().min(12, { message: 'ADMIN_PASSWORD phải dài ít nhất 12 ký tự' }).max(128).optional(),
  ),
  ADMIN_FULL_NAME: z.string().trim().min(1).max(120).default('Quản trị viên'),

  /** Refresh token (cookie HttpOnly): thời hạn tính bằng ngày; cookie `Secure` mặc định bật khi NODE_ENV=production. */
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  REFRESH_COOKIE_SECURE: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),

  /** Số bài nộp tối đa mỗi người dùng trong 60 giây (tiêu chí 4.4). 0 = tắt. */
  SUBMISSION_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(0).max(1000).default(10),
  /** Cho phép tự đăng ký tài khoản sinh viên qua POST /auth/register. */
  ALLOW_REGISTRATION: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  /** Định danh tiến trình trong Redis (heartbeat, results:processing:<id>) — tên Pod trên Kubernetes. */
  BACKEND_INSTANCE_ID: z
    .string()
    .max(128)
    .optional()
    .transform((value) => (value && value.trim().length > 0 ? value.trim() : hostname())),
  CONTRACTS_DIR: optionalString,

  /**
   * Trang "Vận hành trực tiếp" của admin (GET /admin/ops/stream). Backend chỉ ĐỌC Kubernetes API bằng token
   * projected riêng (RBAC infrastructure/kubernetes/ops/rbac.yaml, không đọc Secret) và truy vấn Prometheus.
   */
  OPS_MONITOR_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  OPS_KUBE_API_URL: z.url().default('https://kubernetes.default.svc'),
  OPS_KUBE_TOKEN_FILE: z.string().default('/var/run/secrets/kube-api/token'),
  OPS_KUBE_CA_FILE: z.string().default('/var/run/secrets/kube-api/ca.crt'),
  OPS_PROMETHEUS_URL: optionalString.pipe(z.url({ message: 'OPS_PROMETHEUS_URL phải là URL hợp lệ' }).optional()),
  /** Namespace được theo dõi (Pod, sự kiện, workload). Phải khớp các Role trong rbac.yaml. */
  OPS_NAMESPACES: z
    .string()
    .default('cloudjudge,cloudjudge-judge,keda,gatekeeper-system,vault')
    .transform((v) => v.split(',').map((s) => s.trim()).filter((s) => s.length > 0)),
  /** Chu kỳ cập nhật trạng thái (ms); biểu đồ Prometheus cập nhật mỗi 15 s. */
  OPS_INTERVAL_MS: z.coerce.number().int().min(1000).max(60_000).default(3000),

  REDIS_QUEUE_PENDING: z.string().default('cloudjudge:grading:pending'),
  REDIS_QUEUE_PROCESSING_PREFIX: z.string().default('cloudjudge:grading:processing'),
  REDIS_QUEUE_DEAD: z.string().default('cloudjudge:grading:dead'),
  REDIS_QUEUE_INFLIGHT: z.string().default('cloudjudge:grading:inflight'),
  REDIS_RESULTS: z.string().default('cloudjudge:grading:results'),
  REDIS_RESULTS_PROCESSING_PREFIX: z.string().default('cloudjudge:grading:results:processing'),
  REDIS_HEARTBEAT_PREFIX: z.string().default('cloudjudge:grading:heartbeat'),
  REDIS_RATE_LIMIT_PREFIX: z.string().default('cloudjudge:ratelimit'),
});

export type AppConfig = z.infer<typeof envSchema>;

export interface RuntimeConfig extends AppConfig {
  DATABASE_URL: string;
  REDIS_URL: string;
  JWT_SECRET: string;
}

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Cấu hình môi trường không hợp lệ:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  return result.data;
}

/** Bắt buộc các biến cần cho server thật (CSDL, Redis, JWT). */
export function requireRuntimeConfig(config: AppConfig): RuntimeConfig {
  const missing = (['DATABASE_URL', 'REDIS_URL', 'JWT_SECRET'] as const).filter(
    (key) => config[key] === undefined,
  );
  if (missing.length > 0) {
    throw new ConfigError(missing.map((key) => `${key}: bắt buộc khi chạy server`));
  }
  if (config.SOURCE_ENCRYPTION === 'vault') {
    const missingVault = (['VAULT_ADDR', 'VAULT_TOKEN_FILE'] as const).filter((key) => config[key] === undefined);
    if (missingVault.length > 0) {
      throw new ConfigError(missingVault.map((key) => `${key}: bắt buộc khi SOURCE_ENCRYPTION=vault`));
    }
  }
  return config as RuntimeConfig;
}
