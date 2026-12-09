import { randomBytes } from 'node:crypto'
import type { APIRequestContext } from '@playwright/test'

/** Dữ liệu mỗi lần chạy dùng hậu tố ngẫu nhiên để chạy lại nhiều lần trên cùng một CSDL. */
export const runId = randomBytes(4).toString('hex')
/** Mật khẩu tạo ngẫu nhiên cho tài khoản thử; không có mật khẩu cố định nào trong mã. */
export const randomPassword = () => randomBytes(12).toString('hex')

export interface TestUser {
  id: string
  email: string
  fullName: string
  studentCode: string
  password: string
}

export function requireAdmin(): { email: string; password: string } {
  const email = process.env.E2E_ADMIN_EMAIL
  const password = process.env.E2E_ADMIN_PASSWORD
  if (!email || !password) {
    throw new Error('Cần đặt E2E_ADMIN_EMAIL và E2E_ADMIN_PASSWORD (trùng ADMIN_EMAIL/ADMIN_PASSWORD của Backend). Xem e2e/README.md.')
  }
  return { email, password }
}

async function ok<T>(res: { ok(): boolean; status(): number; json(): Promise<unknown>; url(): string }, what: string): Promise<T> {
  if (!res.ok()) throw new Error(`${what}: HTTP ${res.status()} (${res.url()})`)
  return (await res.json()) as T
}

export async function adminToken(api: APIRequestContext): Promise<string> {
  const { email, password } = requireAdmin()
  const body = await ok<{ accessToken: string }>(await api.post('/api/v1/auth/login', { data: { email, password } }), 'đăng nhập admin')
  return body.accessToken
}

export async function registerStudent(api: APIRequestContext, label: string, codeSuffix: number): Promise<TestUser> {
  const user = {
    email: `${label}-${runId}@example.invalid`,
    fullName: `E2E ${label} ${runId}`,
    studentCode: `E${runId.toUpperCase()}${codeSuffix}`,
    password: randomPassword(),
  }
  const body = await ok<{ user: { id: string } }>(await api.post('/api/v1/auth/register', { data: user }), `đăng ký ${label}`)
  return { id: body.user.id, ...user }
}

export async function patchUser(api: APIRequestContext, adminJwt: string, id: string, data: { role?: string; isActive?: boolean }): Promise<void> {
  await ok(await api.patch(`/api/v1/admin/users/${id}`, { data, headers: { authorization: `Bearer ${adminJwt}` } }), 'cập nhật người dùng')
}
