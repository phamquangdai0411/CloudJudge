import { API_BASE_URL, ApiError } from './api'
export type Language = 'c' | 'cpp' | 'python'
export interface Problem {
  id: string
  slug: string
  title: string
  difficulty: string
  allowedLanguages: Language[]
  timeLimitMs: number
  memoryLimitKb: number
  statementMd?: string
  samples?: { order: number; input: string; expectedOutput: string }[]
}
export interface Submission {
  id: string
  problemSlug: string
  language: string
  status: string
  score: number | null
  maxTimeMs: number | null
  maxMemoryKb: number | null
  compileOutput?: string | null
  systemMessage?: string | null
  testResults?: {
    order: number
    verdict: string
    timeMs: number | null
    memoryKb: number | null
  }[]
}
export interface Page<T> {
  data: T[]
  meta: { page: number; pageSize: number; total: number }
}
export class JudgeError extends ApiError {
  readonly retryAfter: number
  constructor(status: number, message: string, retryAfter: number) {
    super(status, message)
    this.retryAfter = retryAfter
  }
}
export async function request<T>(
  path: string,
  token: string,
  signal?: AbortSignal,
  body?: unknown,
): Promise<T> {
  const response = await fetch(API_BASE_URL + path, {
    method: body === undefined ? 'GET' : 'POST',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!response.ok) {
    const fallback: Record<number, string> = {
      401: 'Phiên đã hết hạn. Vui lòng đăng nhập lại.',
      403: 'Bạn không có quyền thực hiện thao tác này.',
      404: 'Không tìm thấy dữ liệu hoặc bạn không có quyền truy cập.',
      409: 'Dữ liệu bị trùng.',
      413: 'Mã nguồn vượt giới hạn cho phép.',
      429: 'Bạn gửi quá nhanh. Vui lòng thử lại sau.',
    }
    const error = (await response.json().catch(() => null)) as {
      error?: { message?: string }
    } | null
    const header = response.headers.get('Retry-After')
    const seconds = header ? Number(header) : 0
    const retryAfter = Number.isFinite(seconds)
      ? Math.max(0, seconds)
      : Math.max(0, (Date.parse(header ?? '') - Date.now()) / 1000) || 0
    throw new JudgeError(
      response.status,
      fallback[response.status] ??
        error?.error?.message ??
        'Không thể kết nối dịch vụ.',
      retryAfter,
    )
  }
  return response.json() as Promise<T>
}
export const terminal = (status: string) =>
  !['queued', 'running'].includes(status)
