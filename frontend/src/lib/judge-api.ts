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
  tags?: string[]
  outputLimitKb?: number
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
  passedCount?: number | null
  totalCount?: number | null
  createdAt?: string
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
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export const LOGIN_PATH = '/auth/login'
export const NETWORK_ERROR =
  'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.'
export async function request<T>(
  path: string,
  token: string,
  signal?: AbortSignal,
  body?: unknown,
  method?: HttpMethod,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(API_BASE_URL + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch (e) {
    // fetch rejects with a browser-specific TypeError ("Failed to fetch") when the network is down;
    // abort/timeout DOMExceptions keep their own handling in the caller.
    if (e instanceof TypeError) throw new JudgeError(0, NETWORK_ERROR, 0)
    throw e
  }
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
    // A 401 on login means rejected credentials (or a disabled account), not an expired
    // session: show the backend's Vietnamese reason instead of the session fallback.
    const message =
      path === LOGIN_PATH && response.status === 401
        ? (error?.error?.message ?? 'Email hoặc mật khẩu không đúng.')
        : (fallback[response.status] ??
          error?.error?.message ??
          'Không thể kết nối dịch vụ.')
    throw new JudgeError(response.status, message, retryAfter)
  }
  return response.json() as Promise<T>
}
export const terminal = (status: string) =>
  !['queued', 'running'].includes(status)

export interface SessionGrant {
  accessToken: string
  user: { id: string; email: string; fullName: string; role: string }
}
const CLIENT_HEADER = { 'X-Requested-With': 'cloudjudge' }

/**
 * Đổi refresh token (cookie HttpOnly, JS không đọc được) lấy access token mới. Trả null khi không có phiên
 * (chưa đăng nhập, hết hạn, bị thu hồi) hoặc không kết nối được: người dùng chỉ cần đăng nhập lại.
 */
export async function refreshSession(signal?: AbortSignal): Promise<SessionGrant | null> {
  try {
    const response = await fetch(API_BASE_URL + '/auth/refresh', {
      method: 'POST',
      credentials: 'same-origin',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
      headers: { Accept: 'application/json', ...CLIENT_HEADER },
    })
    if (!response.ok) return null
    const body = (await response.json()) as Partial<SessionGrant> | null
    if (!body || typeof body.accessToken !== 'string' || !body.user) return null
    return { accessToken: body.accessToken, user: body.user }
  } catch {
    return null
  }
}

/** Đăng xuất phía server (thu hồi refresh token). Lỗi mạng không chặn việc đăng xuất cục bộ. */
export async function logoutRequest(): Promise<void> {
  try {
    await fetch(API_BASE_URL + '/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      // Local sign-out does not wait for this call, so a reload or closed tab right after it would abort a normal
      // request and leave the refresh cookie valid (the next page load signs back in). keepalive outlives the page.
      keepalive: true,
      signal: AbortSignal.timeout(5000),
      headers: CLIENT_HEADER,
    })
  } catch {
    /* mất mạng: cookie hết hạn theo thời gian, phiên cục bộ vẫn được xoá */
  }
}
