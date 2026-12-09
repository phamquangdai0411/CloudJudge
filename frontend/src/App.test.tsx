import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const statement = '# Tổng thử\n\n## Yêu cầu\nIn **tổng** của `a` và `b`. <img src=x onerror=alert(1)><script>alert(2)</script>\n\n| Input | Output |\n|---|---|\n| `1 2` | `3` |\n\n```text\n1 2\n```'
const problem = { id: 'p', slug: 'sum', title: 'Tổng thử', difficulty: 'easy', allowedLanguages: ['python', 'cpp'], timeLimitMs: 1000, memoryLimitKb: 262144, statementMd: statement, samples: [{ order: 1, input: '1 2', expectedOutput: '3' }] }
const result = { id: 's', problemSlug: 'sum', language: 'python', status: 'accepted', score: 100, passedCount: 1, totalCount: 1, maxTimeMs: 5, maxMemoryKb: 1024, createdAt: '2026-12-09T00:00:00Z', testResults: [{ order: 1, verdict: 'accepted', timeMs: 5, memoryKb: 1024 }] }
const user = { id: 'u1', email: 'student@example.invalid', fullName: 'Sinh Viên Thử', role: 'student' }

type Override = (path: string, init?: RequestInit) => Response | undefined
function serve(override?: Override) {
  const spy = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), 'http://test.invalid')
    const path = url.pathname.replace('/api/v1', '')
    const custom = override?.(path + url.search, init)
    if (custom) return custom
    let body: unknown = {}
    let status = 200
    if (path === '/auth/login') body = { accessToken: 'synthetic-test-token', user }
    else if (path === '/problems') body = { data: [problem], meta: { page: 1, pageSize: 20, total: 1 } }
    else if (path === '/problems/sum') body = problem
    else if (path === '/submissions' && init?.method === 'POST') {
      status = 202
      body = { id: 's' }
    } else if (path === '/submissions') body = { data: [result], meta: { page: 1, pageSize: 20, total: 1 } }
    else if (path === '/submissions/s') body = result
    else if (path === '/auth/refresh') {
      status = 401
      body = { error: { code: 'UNAUTHENTICATED', message: 'Phiên đăng nhập đã hết hạn' } }
    } else if (path === '/auth/logout') return new Response(null, { status: 204 })
    else throw new Error('Unexpected test request ' + path)
    return new Response(JSON.stringify(body), { status })
  })
  vi.stubGlobal('fetch', spy)
  return spy
}
const header = (init: RequestInit | undefined, name: string) => (init?.headers as Record<string, string> | undefined)?.[name]
const calls = (spy: ReturnType<typeof serve>, match: (url: string, init?: RequestInit) => boolean) => spy.mock.calls.filter(([url, init]) => match(String(url), init))

async function login(email = 'student@example.invalid') {
  const u = userEvent.setup()
  await screen.findByLabelText('Email') // after the startup session-restore attempt finishes
  await u.clear(screen.getByLabelText('Email'))
  await u.type(screen.getByLabelText('Email'), email)
  await u.type(screen.getByLabelText('Mật khẩu'), 'synthetic-password')
  await u.click(screen.getByRole('button', { name: 'Đăng nhập' }))
  return u
}

it('runs login → problem → submit → result → history → logout on the real API contract', async () => {
  const spy = serve()
  render(<App />)
  const u = await login()
  await u.click(await screen.findByRole('link', { name: 'Tổng thử' }))
  expect(await screen.findByRole('heading', { name: 'Tổng thử', level: 1 })).toBeVisible()
  expect(screen.getByText('Thời gian: 1 giây')).toBeInTheDocument()
  expect(screen.getByText('Bộ nhớ: 256 MiB')).toBeInTheDocument()
  await u.type(screen.getByLabelText('Trình soạn thảo mã nguồn'), 'print(3)')
  const submit = screen.getByRole('button', { name: 'Nộp bài' })
  await u.click(submit)
  await u.click(submit)
  expect(await screen.findByText('Mã bài nộp: s', { exact: false })).toBeInTheDocument()
  await waitFor(() => expect(screen.getAllByText('Đúng').length).toBeGreaterThan(0))
  expect(calls(spy, (url, init) => url.endsWith('/submissions') && init?.method === 'POST')).toHaveLength(1)
  const posted = calls(spy, (url, init) => url.endsWith('/submissions') && init?.method === 'POST')[0][1]
  expect(JSON.parse(String(posted?.body))).toEqual({ problemId: 'p', language: 'python', sourceCode: 'print(3)' })
  await u.click(screen.getByRole('link', { name: /Lịch sử/ }))
  expect(await screen.findByRole('heading', { name: 'Bài nộp của tôi' })).toBeVisible()
  const table = screen.getByRole('table', { name: /Lịch sử bài nộp/ })
  expect(within(table).getByRole('link', { name: 'Tổng thử' })).toBeInTheDocument()
  await u.click(screen.getByRole('button', { name: /Tài khoản/ }))
  await u.click(screen.getByRole('button', { name: 'Đăng xuất' }))
  expect(screen.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible()
  expect(screen.queryByText('Mã bài nộp: s', { exact: false })).not.toBeInTheDocument()
  expect(window.location.hash).toBe('#/problems')
})

it('renders statement Markdown as elements and never as raw HTML', async () => {
  serve()
  window.history.replaceState(null, '', '/#/problems/sum')
  render(<App />)
  await login()
  const article = await screen.findByRole('article')
  await within(article).findByRole('heading', { name: 'Yêu cầu', level: 3 })
  expect(within(article).getAllByRole('heading', { name: 'Tổng thử' })).toHaveLength(1) // duplicate # title dropped
  expect(within(article).getByText('tổng').tagName).toBe('STRONG')
  expect(within(article).getByRole('table', { name: '' })).toBeInTheDocument()
  expect(article.querySelector('pre.code-block')?.textContent).toBe('1 2')
  expect(article.querySelector('img')).toBeNull()
  expect(article.querySelector('script')).toBeNull()
  expect(article.textContent).toContain('<img src=x onerror=alert(1)>')
})

it('shows compiler output as text and em dashes for unmeasured time and memory', async () => {
  const ce = { ...result, status: 'compile_error', score: 0, passedCount: 0, maxTimeMs: null, maxMemoryKb: null, testResults: [], compileOutput: 'main.cpp:1: error: <b onmouseover=alert(1)>bad</b>' }
  serve((path) => (path === '/submissions/s' ? new Response(JSON.stringify(ce)) : undefined))
  window.history.replaceState(null, '', '/#/history/s')
  render(<App />)
  await login()
  const output = await screen.findByText(/main\.cpp:1: error/)
  expect(output.closest('pre')).not.toBeNull()
  expect(document.querySelector('pre b')).toBeNull()
  expect(screen.getByText('Lỗi biên dịch', { selector: 'p' })).toBeInTheDocument()
  const stats = screen.getByText('Thời gian', { selector: 'dt' }).closest('div')
  expect(stats).toHaveTextContent('—')
})

it('clears the authenticated view when API rejects an expired session', async () => {
  serve((path) => (path.startsWith('/problems?') ? new Response('{}', { status: 401 }) : undefined))
  render(<App />)
  await login()
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible())
  expect(screen.getByRole('alert')).toHaveTextContent('Phiên đã hết hạn')
  expect(screen.queryByRole('link', { name: /Lịch sử/ })).not.toBeInTheDocument()
})

it('reports rejected credentials at the form, not as an expired session', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Email hoặc mật khẩu không đúng' } }), { status: 401 })))
  render(<App />)
  await login()
  expect(await screen.findByRole('alert')).toHaveTextContent('Email hoặc mật khẩu không đúng')
  expect(screen.getByRole('alert')).not.toHaveTextContent('hết hạn')
  expect(screen.getByLabelText('Mật khẩu')).toHaveValue('')
})

it('shows a Vietnamese network error with a working retry', async () => {
  let offline = true
  serve((path) => {
    if (offline && path.startsWith('/problems?')) throw new TypeError('Failed to fetch')
    return undefined
  })
  render(<App />)
  const u = await login()
  expect(await screen.findByRole('alert')).toHaveTextContent('Không thể kết nối tới máy chủ')
  expect(screen.getByRole('alert')).not.toHaveTextContent('Failed to fetch')
  offline = false
  await u.click(screen.getByRole('button', { name: 'Thử lại' }))
  expect(await screen.findByRole('link', { name: 'Tổng thử' })).toBeInTheDocument()
})

it('opens a new page at the top but keeps the scroll position for filters', async () => {
  serve()
  render(<App />)
  const u = await login()
  await screen.findByRole('link', { name: 'Tổng thử' })
  vi.mocked(window.scrollTo).mockClear()
  await u.click(screen.getByRole('button', { name: 'Trung bình' }))
  await screen.findByRole('button', { name: 'Trung bình', pressed: true })
  expect(window.scrollTo).not.toHaveBeenCalled()
  await u.click(within(screen.getByRole('navigation', { name: 'Điều hướng chính' })).getByRole('link', { name: 'Lịch sử' }))
  await screen.findByRole('heading', { name: 'Bài nộp của tôi' })
  expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
})

it('searches and filters through the API across all pages', async () => {
  const spy = serve()
  window.history.replaceState(null, '', '/#/problems?page=2')
  render(<App />)
  const u = await login()
  await screen.findByRole('link', { name: 'Tổng thử' })
  await u.click(screen.getByRole('button', { name: 'Trung bình' }))
  await u.type(screen.getByLabelText('Tìm bài tập theo tên'), 'tổng')
  await waitFor(() => expect(calls(spy, (url) => url.includes('search=')).length).toBeGreaterThan(0))
  const last = new URL(String(calls(spy, (url) => url.includes('/problems?')).at(-1)![0]), 'http://x')
  expect(last.searchParams.get('search')).toBe('tổng')
  expect(last.searchParams.get('difficulty')).toBe('medium')
  expect(last.searchParams.get('page')).toBe('1')
})

it('keeps unsent code for the same user after expiry and drops it on logout', async () => {
  let expire = false
  serve((path) => (expire && path === '/problems/sum' ? new Response('{}', { status: 401 }) : undefined))
  window.history.replaceState(null, '', '/#/problems/sum')
  render(<App />)
  const u = await login()
  await u.type(await screen.findByLabelText('Trình soạn thảo mã nguồn'), 'x = 1')
  expire = true
  await u.click(within(screen.getByRole('navigation', { name: 'Điều hướng chính' })).getByRole('link', { name: 'Bài tập' }))
  await u.click(await screen.findByRole('link', { name: 'Tổng thử' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Phiên đã hết hạn')
  expire = false
  await login()
  expect(await screen.findByLabelText('Trình soạn thảo mã nguồn')).toHaveValue('x = 1')
  await u.click(screen.getByRole('button', { name: /Tài khoản/ }))
  await u.click(screen.getByRole('button', { name: 'Đăng xuất' }))
  await login()
  await u.click(await screen.findByRole('link', { name: 'Tổng thử' }))
  expect(await screen.findByLabelText('Trình soạn thảo mã nguồn')).toHaveValue('')
})

it('indents with Tab in the editor and leaves it with Esc then Tab', async () => {
  serve()
  window.history.replaceState(null, '', '/#/problems/sum')
  render(<App />)
  const u = await login()
  const editor = await screen.findByLabelText('Trình soạn thảo mã nguồn')
  await u.click(editor)
  await u.keyboard('{Tab}')
  expect(editor).toHaveValue('    ')
  await u.keyboard('{Escape}{Tab}')
  expect(editor).not.toHaveFocus()
  expect(editor).toHaveValue('    ')
})

it('restores the session after a reload from the refresh cookie, without showing the login form', async () => {
  const spy = serve((path) =>
    path === '/auth/refresh' ? new Response(JSON.stringify({ accessToken: 'restored-token', user }), { status: 200 }) : undefined,
  )
  render(<App />)
  expect(await screen.findByRole('link', { name: 'Tổng thử' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Chào mừng trở lại' })).not.toBeInTheDocument()
  const refresh = calls(spy, (url) => url.endsWith('/auth/refresh'))
  expect(refresh).toHaveLength(1)
  expect(refresh[0][1]?.method).toBe('POST')
  expect(header(refresh[0][1], 'X-Requested-With')).toBe('cloudjudge')
  const problems = calls(spy, (url) => url.includes('/problems?'))[0][1]
  expect(header(problems, 'Authorization')).toBe('Bearer restored-token')
})

it('shows the login form (no error banner) when there is no refresh cookie', async () => {
  serve()
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('refreshes once on a 401 and repeats the request with the new token instead of signing out', async () => {
  let first = true
  let refreshCalls = 0
  const spy = serve((path) => {
    if (path === '/auth/refresh') {
      refreshCalls += 1 // the first call is the startup restore, which must fail so the login form appears
      return refreshCalls === 1 ? undefined : new Response(JSON.stringify({ accessToken: 'renewed-token', user }), { status: 200 })
    }
    if (path.startsWith('/problems?') && first) {
      first = false
      return new Response('{}', { status: 401 })
    }
    return undefined
  })
  render(<App />)
  await login()
  expect(await screen.findByRole('link', { name: 'Tổng thử' })).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(calls(spy, (url) => url.endsWith('/auth/refresh'))).toHaveLength(2) // once at startup (fails), once after the 401
  const lastProblems = calls(spy, (url) => url.includes('/problems?')).at(-1)![1]
  expect(header(lastProblems, 'Authorization')).toBe('Bearer renewed-token')
})

it('signs out with the expiry notice when the refresh cookie is also rejected', async () => {
  serve((path) => (path.startsWith('/problems?') ? new Response('{}', { status: 401 }) : undefined))
  render(<App />)
  await login()
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible())
  expect(screen.getByRole('alert')).toHaveTextContent('Phiên đã hết hạn')
})

it('revokes the session on the server when logging out', async () => {
  const spy = serve()
  render(<App />)
  const u = await login()
  await screen.findByRole('link', { name: 'Tổng thử' })
  await u.click(screen.getByRole('button', { name: /Tài khoản/ }))
  await u.click(screen.getByRole('button', { name: 'Đăng xuất' }))
  expect(await screen.findByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible()
  const out = calls(spy, (url) => url.endsWith('/auth/logout'))
  expect(out).toHaveLength(1)
  expect(out[0][1]?.method).toBe('POST')
  expect(header(out[0][1], 'X-Requested-With')).toBe('cloudjudge')
})

async function openRegister() {
  const u = userEvent.setup()
  await u.click(await screen.findByRole('button', { name: 'Đăng ký sinh viên' }))
  return u
}

it('registers a student, then signs in with the same credentials', async () => {
  const spy = serve((path) => (path === '/auth/register' ? new Response(JSON.stringify({ user }), { status: 201 }) : undefined))
  render(<App />)
  const u = await openRegister()
  expect(screen.getByRole('heading', { name: 'Tạo tài khoản sinh viên' })).toBeVisible()
  await u.type(screen.getByLabelText('Họ và tên'), '  Sinh Viên Thử ')
  await u.type(screen.getByLabelText('Email'), 'student@example.invalid')
  await u.type(screen.getByLabelText('Mã sinh viên (không bắt buộc)'), 'SV12345')
  await u.type(screen.getByLabelText('Mật khẩu'), 'mat-khau-dai-du')
  await u.click(screen.getByRole('button', { name: 'Đăng ký' }))
  expect(await screen.findByRole('link', { name: 'Tổng thử' })).toBeInTheDocument()
  const register = calls(spy, (url) => url.endsWith('/auth/register'))
  expect(register).toHaveLength(1)
  expect(JSON.parse(String(register[0][1]?.body))).toEqual({ email: 'student@example.invalid', password: 'mat-khau-dai-du', fullName: 'Sinh Viên Thử', studentCode: 'SV12345' })
  expect(calls(spy, (url) => url.endsWith('/auth/login'))).toHaveLength(1)
})

it('omits an empty student code and never signs in when registration is refused', async () => {
  const spy = serve((path) => {
    if (path !== '/auth/register') return undefined
    return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'tắt' } }), { status: 403 })
  })
  render(<App />)
  const u = await openRegister()
  await u.type(screen.getByLabelText('Họ và tên'), 'An')
  await u.type(screen.getByLabelText('Email'), 'an@example.invalid')
  await u.type(screen.getByLabelText('Mật khẩu'), 'mat-khau-dai-du')
  await u.click(screen.getByRole('button', { name: 'Đăng ký' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Hệ thống đang tắt tự đăng ký')
  expect(JSON.parse(String(calls(spy, (url) => url.endsWith('/auth/register'))[0][1]?.body))).not.toHaveProperty('studentCode')
  expect(calls(spy, (url) => url.endsWith('/auth/login'))).toHaveLength(0)
  expect(screen.getByLabelText('Mật khẩu')).toHaveValue('')
})

it('explains a duplicate email and blocks too-short passwords before calling the API', async () => {
  const spy = serve((path) => (path === '/auth/register' ? new Response(JSON.stringify({ error: { code: 'CONFLICT', message: 'x' } }), { status: 409 }) : undefined))
  render(<App />)
  const u = await openRegister()
  await u.type(screen.getByLabelText('Họ và tên'), 'An')
  await u.type(screen.getByLabelText('Email'), 'an@example.invalid')
  await u.type(screen.getByLabelText('Mật khẩu'), 'ngan')
  await u.click(screen.getByRole('button', { name: 'Đăng ký' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Mật khẩu tối thiểu 8 ký tự.')
  expect(calls(spy, (url) => url.endsWith('/auth/register'))).toHaveLength(0) // blocked before the API call
  await u.type(screen.getByLabelText('Mật khẩu'), '-da-du-dai')
  await u.click(screen.getByRole('button', { name: 'Đăng ký' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Email hoặc mã sinh viên đã được sử dụng.')
  await u.click(screen.getByRole('button', { name: 'Đăng nhập' })) // back to the sign-in form: error cleared
  expect(screen.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

const myCourse = { id: 'c1', code: 'CTDL-01', name: 'Cấu trúc dữ liệu', description: null, lecturer: { fullName: 'Cô Giáo Thử' }, problemCount: 2, openCount: 1, nextDueAt: '2026-12-20T10:00:00Z' }
const assignment = (state: string, extra: object = {}) => ({ problemId: 'p', slug: 'sum', title: 'Tổng thử', difficulty: 'easy', opensAt: null, dueAt: '2026-12-20T10:00:00Z', state, bestScore: null, solved: false, submissions: 0, ...extra })
function serveCourses(problems: object[]) {
  return serve((path) => {
    if (path === '/courses') return new Response(JSON.stringify({ data: [myCourse] }))
    if (path === '/courses/c1') return new Response(JSON.stringify({ ...myCourse, problems }))
    return undefined
  })
}

it('lists my classes and submits an assigned problem with the class id', async () => {
  const spy = serveCourses([assignment('open'), { ...assignment('upcoming'), problemId: 'q', slug: 'later', title: 'Bài sắp mở', opensAt: '2026-12-15T00:00:00Z' }])
  render(<App />)
  const u = await login()
  await u.click(within(screen.getByRole('navigation', { name: 'Điều hướng chính' })).getByRole('link', { name: 'Lớp của tôi' }))
  expect(await screen.findByRole('heading', { name: 'Lớp của tôi', level: 1 })).toBeVisible()
  await u.click(await screen.findByRole('link', { name: /CTDL-01 — Cấu trúc dữ liệu/ }))
  expect(await screen.findByRole('heading', { name: 'CTDL-01 — Cấu trúc dữ liệu', level: 1 })).toBeVisible()
  expect(screen.getByText('Đang mở')).toBeInTheDocument()
  expect(screen.getByText('Chưa mở')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Làm bài Bài sắp mở' })).not.toBeInTheDocument()
  await u.click(screen.getByRole('link', { name: 'Làm bài Tổng thử' }))
  expect(window.location.hash).toBe('#/problems/sum?course=c1')
  expect(await screen.findByText('Đang làm cho lớp', { exact: false })).toBeInTheDocument()
  await screen.findByRole('heading', { name: 'Tổng thử', level: 1 })
  await u.type(screen.getByLabelText('Trình soạn thảo mã nguồn'), 'print(3)')
  await u.click(screen.getByRole('button', { name: 'Nộp bài' }))
  expect(await screen.findByText('Mã bài nộp: s', { exact: false })).toBeInTheDocument()
  const posted = calls(spy, (url, init) => url.endsWith('/submissions') && init?.method === 'POST')
  expect(posted).toHaveLength(1)
  expect(JSON.parse(String(posted[0][1]?.body))).toEqual({ problemId: 'p', language: 'python', sourceCode: 'print(3)', courseId: 'c1' })
})

it('does not submit for a class when the assignment is past its due date', async () => {
  const spy = serveCourses([assignment('closed', { dueAt: '2026-12-01T00:00:00Z' })])
  window.history.replaceState(null, '', '/#/problems/sum?course=c1')
  render(<App />)
  const u = await login()
  expect(await screen.findByText('Bài này hiện không nhận bài nộp cho lớp.')).toBeInTheDocument()
  expect(screen.getByText('Đã hết hạn')).toBeInTheDocument()
  const submit = screen.getByRole('button', { name: 'Nộp bài' })
  expect(submit).toBeDisabled()
  await u.click(submit)
  expect(calls(spy, (url, init) => url.endsWith('/submissions') && init?.method === 'POST')).toHaveLength(0)
})

it('shows an empty state when the student is in no class', async () => {
  serve((path) => (path === '/courses' ? new Response(JSON.stringify({ data: [] })) : undefined))
  window.history.replaceState(null, '', '/#/courses')
  render(<App />)
  await login()
  expect(await screen.findByText('Bạn chưa thuộc lớp nào')).toBeInTheDocument()
})
