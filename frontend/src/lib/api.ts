/** Client gọi Backend API. Base URL cấu hình qua VITE_API_BASE_URL (mặc định /api/v1). */
export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '/api/v1'

export interface HealthResponse {
  status: 'ok'
  service: string
  version: string
  uptimeSeconds: number
  timestamp: string
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE_URL}/health`, { signal, headers: { Accept: 'application/json' } })
  if (!res.ok) {
    throw new ApiError(res.status, `Backend trả về mã lỗi HTTP ${res.status}`)
  }
  const body: unknown = await res.json()
  if (!isHealthResponse(body)) {
    throw new ApiError(res.status, 'Phản hồi health check không đúng định dạng')
  }
  return body
}

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    v.status === 'ok' &&
    typeof v.service === 'string' &&
    typeof v.version === 'string' &&
    typeof v.uptimeSeconds === 'number' &&
    typeof v.timestamp === 'string'
  )
}
