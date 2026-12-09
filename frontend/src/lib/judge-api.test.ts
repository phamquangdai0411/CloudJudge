import { afterEach, expect, it, vi } from 'vitest'
import { JudgeError, NETWORK_ERROR, logoutRequest, refreshSession, request, terminal } from './judge-api'
afterEach(() => vi.unstubAllGlobals())
it('sends bearer only to API and keeps JSON submit contract', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ id: 'synthetic' }), { status: 202 }),
    )
  vi.stubGlobal('fetch', fetcher)
  await request('/submissions', 'synthetic-token', undefined, {
    problemId: 'p',
    language: 'python',
    sourceCode: 'print(1)',
  })
  expect(fetcher.mock.calls[0][1].headers.Authorization).toBe(
    'Bearer synthetic-token',
  )
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
    problemId: 'p',
    language: 'python',
    sourceCode: 'print(1)',
  })
})
it('retains status and Retry-After for throttled requests', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response('{}', { status: 429, headers: { 'Retry-After': '12' } }),
      ),
  )
  await expect(request('/submissions', 'token')).rejects.toMatchObject({
    status: 429,
    retryAfter: 12,
  })
})
it('expires sessions on 401 with a public message', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('{}', { status: 401 })),
  )
  await expect(request('/problems', 'token')).rejects.toBeInstanceOf(JudgeError)
  expect(terminal('queued')).toBe(false)
  expect(terminal('running')).toBe(false)
  expect(terminal('compile_error')).toBe(true)
})
it('uses the credential reason for 401 on login but the session message elsewhere', async () => {
  const body = JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Tài khoản không còn hoạt động' } })
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 401 })))
  await expect(request('/auth/login', '', undefined, {})).rejects.toMatchObject({ status: 401, message: 'Tài khoản không còn hoạt động' })
  await expect(request('/problems', 'token')).rejects.toMatchObject({ status: 401, message: 'Phiên đã hết hạn. Vui lòng đăng nhập lại.' })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 401 })))
  await expect(request('/auth/login', '', undefined, {})).rejects.toMatchObject({ message: 'Email hoặc mật khẩu không đúng.' })
})
it('maps browser network failures to a Vietnamese JudgeError and keeps aborts', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  await expect(request('/problems', 'token')).rejects.toMatchObject({ status: 0, message: NETWORK_ERROR })
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')))
  await expect(request('/problems', 'token')).rejects.toMatchObject({ name: 'AbortError' })
})
it('refreshSession sends the CSRF header with same-origin credentials and returns the grant', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ accessToken: 'a', user: { id: 'u' } }), { status: 200 }))
  vi.stubGlobal('fetch', fetcher)
  await expect(refreshSession()).resolves.toEqual({ accessToken: 'a', user: { id: 'u' } })
  const init = fetcher.mock.calls[0][1]
  expect(init.method).toBe('POST')
  expect(init.credentials).toBe('same-origin')
  expect(init.headers['X-Requested-With']).toBe('cloudjudge')
  expect(init.body).toBeUndefined()
})
it('refreshSession returns null on rejection, malformed body or network failure (never throws)', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))
  await expect(refreshSession()).resolves.toBeNull()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ nope: 1 }), { status: 200 })))
  await expect(refreshSession()).resolves.toBeNull()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })))
  await expect(refreshSession()).resolves.toBeNull()
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  await expect(refreshSession()).resolves.toBeNull()
})
it('logoutRequest swallows network errors so local sign-out always works', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  await expect(logoutRequest()).resolves.toBeUndefined()
})
it('logoutRequest survives a reload right after sign-out (keepalive, cookie sent)', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  await logoutRequest()
  expect(fetcher).toHaveBeenCalledTimes(1)
  const [url, init] = fetcher.mock.calls[0] as [string, RequestInit]
  expect(url).toMatch(/\/auth\/logout$/)
  expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', keepalive: true })
})

it('request uses the given HTTP method and only sets a JSON body when one is passed', async () => {
  const fetcher = vi.fn().mockImplementation(async () => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetcher)
  await request('/x', 't', undefined, undefined, 'DELETE')
  await request('/x', 't', undefined, { a: 1 }, 'PUT')
  await request('/x', 't', undefined, { a: 1 })
  await request('/x', 't')
  const [del, put, post, get] = fetcher.mock.calls.map((c) => c[1])
  expect([del.method, put.method, post.method, get.method]).toEqual(['DELETE', 'PUT', 'POST', 'GET'])
  expect(del.body).toBeUndefined()
  expect(del.headers['Content-Type']).toBeUndefined()
  expect(put.body).toBe('{"a":1}')
  expect(put.headers['Content-Type']).toBe('application/json')
  expect(put.headers.Authorization).toBe('Bearer t')
})
