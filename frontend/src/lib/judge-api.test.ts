import { afterEach, expect, it, vi } from 'vitest'
import { JudgeError, request, terminal } from './judge-api'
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
