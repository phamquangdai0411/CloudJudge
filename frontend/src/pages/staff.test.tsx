import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const lecturer = { id: 'l1', email: 'gv@example.invalid', fullName: 'Giảng Viên', role: 'lecturer' }
const admin = { id: 'a1', email: 'ad@example.invalid', fullName: 'Quản Trị', role: 'admin' }
const student = { id: 's1', email: 'sv@example.invalid', fullName: 'Sinh Viên', role: 'student' }
const COURSE_ID = '11111111-1111-4111-8111-111111111111'
const course = { id: COURSE_ID, code: 'CS101', name: 'Nhập môn', description: 'Mô tả lớp', lecturer: { id: 'l1', fullName: 'Giảng Viên' }, isArchived: false, memberCount: 1, problemCount: 1, createdAt: '2026-12-01T00:00:00Z' }

type Handler = (body: unknown, url: URL) => unknown
interface Recorded { method: string; path: string; query: string; body: unknown; headers: Record<string, string> }

/** Fake backend: `routes` is keyed "METHOD /path" (query ignored); unknown requests fail the test loudly. */
function backend(as: typeof lecturer | typeof admin | typeof student, routes: Record<string, Handler>) {
  const seen: Recorded[] = []
  const spy = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), 'http://test.invalid')
    const path = url.pathname.replace('/api/v1', '')
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    seen.push({ method, path, query: url.search, body, headers: (init?.headers ?? {}) as Record<string, string> })
    if (path === '/auth/refresh') return new Response(JSON.stringify({ accessToken: 'tok-' + as.role, user: as }), { status: 200 })
    if (path === '/auth/logout') return new Response(null, { status: 204 })
    const handler = routes[`${method} ${path}`]
    if (!handler) throw new Error(`Unexpected request ${method} ${path}`)
    const out = handler(body, url)
    if (out instanceof Response) return out
    return new Response(JSON.stringify(out), { status: 200 })
  })
  vi.stubGlobal('fetch', spy)
  return seen
}
const sent = (seen: Recorded[], method: string, path: string) => seen.filter((r) => r.method === method && r.path === path)
const open = async (hash: string) => {
  window.history.replaceState(null, '', '/' + hash)
  render(<App />)
}
const json = (status: number, message: string) => new Response(JSON.stringify({ error: { code: 'X', message } }), { status })

it('hides staff navigation from students and blocks the pages without calling the staff API', async () => {
  const seen = backend(student, { 'GET /problems': () => ({ data: [], meta: { page: 1, pageSize: 20, total: 0 } }) })
  await open('#/teach')
  expect(await screen.findByText('Bạn không có quyền truy cập')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Lớp học' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Quản trị' })).not.toBeInTheDocument()
  window.history.replaceState(null, '', '/#/admin')
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  expect(await screen.findByText('Chức năng này dành cho quản trị viên.')).toBeInTheDocument()
  expect(seen.some((r) => r.path.startsWith('/lecturer') || r.path.startsWith('/admin'))).toBe(false)
})

it('shows the lecturer their classes but not the admin area, and creates a class', async () => {
  let courses = [course]
  const seen = backend(lecturer, {
    'GET /lecturer/courses': () => ({ data: courses }),
    'POST /lecturer/courses': (body) => {
      const b = body as { code: string; name: string }
      courses = [{ ...course, id: '22222222-2222-4222-8222-222222222222', code: b.code, name: b.name }, ...courses]
      return courses[0]
    },
  })
  await open('#/teach')
  const nav = await screen.findByRole('navigation', { name: 'Điều hướng chính' })
  expect(within(nav).getByRole('link', { name: 'Lớp học' })).toHaveAttribute('aria-current', 'page')
  expect(within(nav).queryByRole('link', { name: 'Quản trị' })).not.toBeInTheDocument()
  expect(await screen.findByText('CS101 — Nhập môn')).toBeInTheDocument()

  const u = userEvent.setup()
  await u.type(screen.getByLabelText('Mã lớp'), 'CS202')
  await u.type(screen.getByLabelText('Tên lớp'), 'Cấu trúc dữ liệu')
  await u.click(screen.getByRole('button', { name: 'Tạo lớp' }))
  expect(await screen.findByText('CS202 — Cấu trúc dữ liệu')).toBeInTheDocument()
  expect(sent(seen, 'POST', '/lecturer/courses')[0].body).toEqual({ code: 'CS202', name: 'Cấu trúc dữ liệu' })
  expect(screen.getByLabelText('Mã lớp')).toHaveValue('')
})

it('reports a rejected class code (duplicate) from the server', async () => {
  backend(lecturer, { 'GET /lecturer/courses': () => ({ data: [] }), 'POST /lecturer/courses': () => json(409, 'Mã lớp đã tồn tại') })
  await open('#/teach')
  const u = userEvent.setup()
  await u.type(await screen.findByLabelText('Mã lớp'), 'CS101')
  await u.type(screen.getByLabelText('Tên lớp'), 'Trùng')
  await u.click(screen.getByRole('button', { name: 'Tạo lớp' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Dữ liệu bị trùng')
})

const courseRoutes = (extra: Record<string, Handler> = {}): Record<string, Handler> => ({
  [`GET /lecturer/courses/${COURSE_ID}`]: () => course,
  ...extra,
})

it('adds students from pasted CSV, reports unknown ones, and removes a student only after confirmation', async () => {
  let members = [{ id: 'u1', email: 'a@example.invalid', fullName: 'An Nguyễn', studentCode: 'SV001', joinedAt: '2026-12-02T00:00:00Z' }]
  const seen = backend(lecturer, courseRoutes({
    [`GET /lecturer/courses/${COURSE_ID}/students`]: () => ({ data: members }),
    [`POST /lecturer/courses/${COURSE_ID}/students`]: () => {
      members = [...members, { id: 'u2', email: 'b@example.invalid', fullName: 'Bình Trần', studentCode: null, joinedAt: '2026-12-03T00:00:00Z' }]
      return { added: ['b@example.invalid'], alreadyMember: ['SV001'], inactive: ['locked@example.invalid'], notFound: ['ghost@example.invalid'] }
    },
    [`DELETE /lecturer/courses/${COURSE_ID}/students/u1`]: () => {
      members = members.filter((m) => m.id !== 'u1')
      return { courseId: COURSE_ID, userId: 'u1', removed: true }
    },
  }))
  await open(`#/teach/${COURSE_ID}`)
  expect(await screen.findByRole('heading', { name: 'CS101 — Nhập môn' })).toBeInTheDocument()
  expect(await screen.findByText('An Nguyễn')).toBeInTheDocument()

  const u = userEvent.setup()
  const csv = 'email,name\nb@example.invalid,Bình\nghost@example.invalid,Ma'
  await u.click(screen.getByLabelText('Danh sách sinh viên'))
  await u.paste(csv)
  await u.click(screen.getByRole('button', { name: 'Thêm vào lớp' }))
  expect(await screen.findByText(/Đã thêm 1 · đã có trong lớp 1 · tài khoản bị khoá 1 · không tìm thấy 1/)).toBeInTheDocument()
  // a locked account is explained as such, not reported as missing
  expect(screen.getByText(/Tài khoản đang bị khoá, chưa thêm được: locked@example.invalid/)).toBeInTheDocument()
  expect(screen.getByText(/Không tìm thấy: ghost@example.invalid/)).toBeInTheDocument()
  expect(sent(seen, 'POST', `/lecturer/courses/${COURSE_ID}/students`)[0].body).toEqual({ csv })
  expect(await screen.findByText('Bình Trần')).toBeInTheDocument()

  // a single click never deletes: it asks first, and Huỷ backs out
  await u.click(screen.getByRole('button', { name: 'Xoá An Nguyễn' }))
  await u.click(screen.getByRole('button', { name: 'Huỷ' }))
  expect(sent(seen, 'DELETE', `/lecturer/courses/${COURSE_ID}/students/u1`)).toHaveLength(0)
  await u.click(screen.getByRole('button', { name: 'Xoá An Nguyễn' }))
  await u.click(screen.getByRole('button', { name: 'Xác nhận xoá' }))
  await waitFor(() => expect(screen.queryByText('An Nguyễn')).not.toBeInTheDocument())
  expect(sent(seen, 'DELETE', `/lecturer/courses/${COURSE_ID}/students/u1`)).toHaveLength(1)
})

it('assigns a problem with a deadline (ISO instant), hides already assigned problems from the picker, and unassigns after confirmation', async () => {
  let assigned = [{ problemId: 'p1', slug: 'sum', title: 'Tổng hai số', difficulty: 'easy', opensAt: null, dueAt: null }]
  const catalog = [
    { id: 'p1', slug: 'sum', title: 'Tổng hai số', difficulty: 'easy' },
    { id: 'p2', slug: 'gcd', title: 'Ước chung lớn nhất', difficulty: 'medium' },
  ]
  const seen = backend(lecturer, courseRoutes({
    [`GET /lecturer/courses/${COURSE_ID}/problems`]: () => ({ data: assigned }),
    'GET /problems': () => ({ data: catalog, meta: { page: 1, pageSize: 100, total: 2 } }),
    [`PUT /lecturer/courses/${COURSE_ID}/problems/p2`]: (body) => {
      const b = body as { opensAt: string | null; dueAt: string | null }
      assigned = [...assigned, { problemId: 'p2', slug: 'gcd', title: 'Ước chung lớn nhất', difficulty: 'medium', opensAt: b.opensAt, dueAt: b.dueAt }]
      return { courseId: COURSE_ID, problemId: 'p2', ...b }
    },
    [`DELETE /lecturer/courses/${COURSE_ID}/problems/p1`]: () => {
      assigned = assigned.filter((a) => a.problemId !== 'p1')
      return { removed: true }
    },
  }))
  await open(`#/teach/${COURSE_ID}/problems`)
  const picker = await screen.findByLabelText('Bài tập')
  await screen.findByRole('option', { name: /Ước chung lớn nhất/ })
  expect(screen.queryByRole('option', { name: /Tổng hai số/ })).not.toBeInTheDocument() // already assigned
  expect(screen.getByRole('button', { name: 'Giao bài' })).toBeDisabled()

  const u = userEvent.setup()
  await u.selectOptions(picker, 'p2')
  await u.type(screen.getByLabelText('Hạn nộp (không bắt buộc)'), '2026-12-31T23:59')
  await u.click(screen.getByRole('button', { name: 'Giao bài' }))
  await waitFor(() => expect(sent(seen, 'PUT', `/lecturer/courses/${COURSE_ID}/problems/p2`)).toHaveLength(1))
  const body = sent(seen, 'PUT', `/lecturer/courses/${COURSE_ID}/problems/p2`)[0].body as { opensAt: string | null; dueAt: string }
  expect(body.opensAt).toBeNull()
  expect(body.dueAt).toBe(new Date('2026-12-31T23:59').toISOString())
  expect(await screen.findByRole('button', { name: 'Gỡ Ước chung lớn nhất' })).toBeInTheDocument()

  await u.click(screen.getByRole('button', { name: 'Gỡ Tổng hai số' }))
  expect(sent(seen, 'DELETE', `/lecturer/courses/${COURSE_ID}/problems/p1`)).toHaveLength(0)
  await u.click(screen.getByRole('button', { name: 'Xác nhận gỡ' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Gỡ Tổng hai số' })).not.toBeInTheDocument())
})

it('keeps the class header counts in step after adding students and assigning problems', async () => {
  let memberCount = 0
  let problemCount = 0
  let members: unknown[] = []
  let assigned: unknown[] = []
  backend(lecturer, {
    [`GET /lecturer/courses/${COURSE_ID}`]: () => ({ ...course, memberCount, problemCount }),
    [`GET /lecturer/courses/${COURSE_ID}/students`]: () => ({ data: members }),
    [`GET /lecturer/courses/${COURSE_ID}/problems`]: () => ({ data: assigned }),
    'GET /problems': () => ({ data: [{ id: 'p2', slug: 'gcd', title: 'Ước chung lớn nhất', difficulty: 'medium' }], meta: { page: 1, pageSize: 100, total: 1 } }),
    [`POST /lecturer/courses/${COURSE_ID}/students`]: () => {
      memberCount = 1
      members = [{ id: 'u1', email: 'a@example.invalid', fullName: 'An Nguyễn', studentCode: 'SV001', joinedAt: '2026-12-02T00:00:00Z' }]
      return { added: ['a@example.invalid'], alreadyMember: [], inactive: [], notFound: [] }
    },
    [`PUT /lecturer/courses/${COURSE_ID}/problems/p2`]: () => {
      problemCount = 1
      assigned = [{ problemId: 'p2', slug: 'gcd', title: 'Ước chung lớn nhất', difficulty: 'medium', opensAt: null, dueAt: null }]
      return { courseId: COURSE_ID, problemId: 'p2', opensAt: null, dueAt: null }
    },
    [`DELETE /lecturer/courses/${COURSE_ID}/students/u1`]: () => {
      memberCount = 0
      members = []
      return { courseId: COURSE_ID, userId: 'u1', removed: true }
    },
  })
  await open(`#/teach/${COURSE_ID}`)
  expect(await screen.findByText('0 sinh viên · 0 bài')).toBeInTheDocument()

  const u = userEvent.setup()
  await u.click(screen.getByLabelText('Danh sách sinh viên'))
  await u.paste('a@example.invalid')
  await u.click(screen.getByRole('button', { name: 'Thêm vào lớp' }))
  expect(await screen.findByText('1 sinh viên · 0 bài')).toBeInTheDocument()

  await u.click(screen.getByRole('link', { name: 'Bài được giao' }))
  await u.selectOptions(await screen.findByLabelText('Bài tập'), 'p2')
  await u.click(screen.getByRole('button', { name: 'Giao bài' }))
  expect(await screen.findByText('1 sinh viên · 1 bài')).toBeInTheDocument()

  await u.click(screen.getByRole('link', { name: 'Sinh viên' }))
  await u.click(await screen.findByRole('button', { name: 'Xoá An Nguyễn' }))
  await u.click(screen.getByRole('button', { name: 'Xác nhận xoá' }))
  expect(await screen.findByText('0 sinh viên · 1 bài')).toBeInTheDocument()
})

it('shows class submissions with paging and statistics with real numbers (no invented values)', async () => {
  const row = (i: number) => ({ id: 's' + i, problemSlug: 'sum', status: i % 2 ? 'accepted' : 'wrong_answer', score: i % 2 ? 100 : 40, maxTimeMs: null, createdAt: '2026-12-05T01:00:00Z', student: { id: 'u1', email: 'a@example.invalid', fullName: 'An Nguyễn', studentCode: 'SV001' } })
  const seen = backend(lecturer, courseRoutes({
    [`GET /lecturer/courses/${COURSE_ID}/submissions`]: (_b, url) => ({ data: [row(Number(url.searchParams.get('page')))], meta: { page: Number(url.searchParams.get('page')), pageSize: 20, total: 45 } }),
    [`GET /lecturer/courses/${COURSE_ID}/stats`]: () => ({
      courseId: COURSE_ID, memberCount: 1, problemCount: 1,
      problems: [{ problemId: 'p1', slug: 'sum', title: 'Tổng hai số', attempted: 1, solved: 0, submissions: 3, avgBestScore: null }],
      students: [{ userId: 'u1', email: 'a@example.invalid', fullName: 'An Nguyễn', studentCode: 'SV001', attempted: 1, solved: 0, progress: 0, averageScore: 40 }],
      scoreDistribution: Array.from({ length: 10 }, (_, i) => ({ from: i * 10, to: i === 9 ? 100 : i * 10 + 10, count: i === 4 ? 1 : 0 })),
    }),
  }))
  await open(`#/teach/${COURSE_ID}/submissions`)
  expect(await screen.findByRole('heading', { name: 'Bài nộp của lớp (45)' })).toBeInTheDocument()
  expect(await screen.findByText('Đúng')).toBeInTheDocument()
  const u = userEvent.setup()
  await u.click(screen.getByRole('button', { name: 'Trang 2' }))
  expect(await screen.findByText('Sai đáp án')).toBeInTheDocument()
  expect(sent(seen, 'GET', `/lecturer/courses/${COURSE_ID}/submissions`).at(-1)!.query).toBe('?page=2&pageSize=20')

  await u.click(screen.getByRole('link', { name: 'Thống kê' }))
  const byProblem = (await screen.findByRole('heading', { name: 'Theo bài' })).closest('section')!
  const cells = within(byProblem).getAllByRole('cell').map((c) => c.textContent)
  expect(cells).toEqual(['Tổng hai số', '1', '0', '3', '—']) // null average is a dash, never 0
  expect(screen.getByText('40–50')).toBeInTheDocument()
})

it('surfaces a 404 for a class that is not the lecturer\'s without leaking details', async () => {
  backend(lecturer, { [`GET /lecturer/courses/${COURSE_ID}`]: () => json(404, 'Không tìm thấy lớp') })
  await open(`#/teach/${COURSE_ID}`)
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tìm thấy dữ liệu')
  expect(screen.getByRole('link', { name: 'Quay lại danh sách lớp' })).toBeInTheDocument()
})

it('archives a class with PATCH', async () => {
  let archived = false
  const seen = backend(lecturer, courseRoutes({
    [`GET /lecturer/courses/${COURSE_ID}`]: () => ({ ...course, isArchived: archived }),
    [`PATCH /lecturer/courses/${COURSE_ID}`]: (body) => {
      archived = (body as { isArchived: boolean }).isArchived
      return { ...course, isArchived: archived }
    },
    [`GET /lecturer/courses/${COURSE_ID}/students`]: () => ({ data: [] }),
  }))
  await open(`#/teach/${COURSE_ID}`)
  const u = userEvent.setup()
  await u.click(await screen.findByRole('button', { name: 'Lưu trữ lớp' }))
  // A confirmation dialog comes first; Esc closes it without any request.
  expect(screen.getByRole('dialog', { name: 'Lưu trữ lớp này?' })).toBeInTheDocument()
  await u.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(sent(seen, 'PATCH', `/lecturer/courses/${COURSE_ID}`)).toHaveLength(0)
  await u.click(screen.getByRole('button', { name: 'Lưu trữ lớp' }))
  await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận lưu trữ' }))
  expect(await screen.findByRole('button', { name: 'Mở lại lớp' })).toBeInTheDocument()
  expect(sent(seen, 'PATCH', `/lecturer/courses/${COURSE_ID}`)[0].body).toEqual({ isArchived: true })
})

it('admin sees queue numbers exactly as the API reports them', async () => {
  backend(admin, {
    'GET /admin/queue': () => ({ pending: 7, dead: 2, results: 0, inflight: 3, processing: [{ workerId: 'worker-a', length: 1 }], resultsProcessing: [], measuredAt: '2026-12-09T05:00:00Z' }),
  })
  await open('#/admin/queue')
  const pending = (await screen.findByText('Đang chờ (pending)')).closest('div')!
  expect(pending).toHaveTextContent('7')
  expect(screen.getByText('Job lỗi (dead)').closest('div')).toHaveTextContent('2')
  expect(screen.getByText('Kết quả chờ nhận (results)').closest('div')).toHaveTextContent('0')
  expect(screen.getByText('worker-a')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Quản trị' })).toHaveAttribute('aria-current', 'page')
})

it('admin system and worker views show unmeasured values as dashes', async () => {
  backend(admin, {
    'GET /admin/system': () => ({ windows: [{ period: '1h', submissions: 2, finished: 0, avgQueueWaitMs: null, p95QueueWaitMs: null, avgGradingMs: null }], statusLast24h: { accepted: 5 }, outbox: { unpublished: 0, oldestUnpublishedSeconds: null }, users: { student: 4, admin: 1 }, measuredAt: '2026-12-09T05:00:00Z' }),
    'GET /admin/workers': () => ({ data: [{ workerId: 'w1', alive: false, holdingJobs: 0, graded24h: 3, lastFinishedAt: null, avgGradingMs: null }] }),
  })
  await open('#/admin')
  const row = (await screen.findByText('1 giờ qua')).closest('tr')!
  expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['1 giờ qua', '2', '0', '—', '—', '—'])
  const u = userEvent.setup()
  await u.click(screen.getByRole('link', { name: 'Worker' }))
  const w = (await screen.findByText('w1')).closest('tr')!
  expect(w).toHaveTextContent('Không có nhịp tim')
  expect(within(w).getAllByRole('cell').at(-1)).toHaveTextContent('—')
})

it('admin requeues dead jobs after confirmation and rejudges only with a valid UUID', async () => {
  let dead = [{ index: 0, jobId: null, submissionId: '33333333-3333-4333-8333-333333333333', attempt: 3, valid: true }, { index: 1, jobId: null, submissionId: null, attempt: null, valid: false }]
  const seen = backend(admin, {
    'GET /admin/dlq': () => ({ total: dead.length, data: dead }),
    'POST /admin/dlq/requeue': () => {
      dead = [dead[1]]
      return { requeued: [{ submissionId: '33333333-3333-4333-8333-333333333333', attempt: 4 }], skipped: [{ index: 1, jobId: null, reason: 'Message không đọc được' }] }
    },
    'POST /admin/submissions/33333333-3333-4333-8333-333333333333/rejudge': () => new Response(JSON.stringify({ id: '33333333-3333-4333-8333-333333333333', attempt: 5 }), { status: 202 }),
  })
  await open('#/admin/jobs')
  expect(await screen.findByRole('heading', { name: 'Job lỗi (dead): 2' })).toBeInTheDocument()
  const u = userEvent.setup()
  await u.click(screen.getByRole('button', { name: 'Đưa lại tất cả' }))
  expect(sent(seen, 'POST', '/admin/dlq/requeue')).toHaveLength(0) // confirmation first
  await u.click(screen.getByRole('button', { name: 'Xác nhận đưa lại' }))
  expect(await screen.findByText(/Đã đưa lại 1 job · bỏ qua 1/)).toBeInTheDocument()
  expect(screen.getByText(/Message không đọc được/)).toBeInTheDocument()
  expect(await screen.findByRole('heading', { name: 'Job lỗi (dead): 1' })).toBeInTheDocument()

  const id = screen.getByLabelText('Mã bài nộp (UUID)')
  await u.type(id, 'không-phải-uuid')
  expect(screen.getByRole('button', { name: 'Chấm lại' })).toBeDisabled()
  await u.clear(id)
  await u.type(id, '33333333-3333-4333-8333-333333333333')
  await u.click(screen.getByRole('button', { name: 'Chấm lại' }))
  expect(await screen.findByText(/chấm lại \(lần 5\)/)).toBeInTheDocument()
})

it('admin changes a role and locks an account; the own account cannot be changed', async () => {
  let users = [
    { id: 'a1', email: 'ad@example.invalid', fullName: 'Quản Trị', role: 'admin', isActive: true, lastLoginAt: null },
    { id: 'u9', email: 'x@example.invalid', fullName: 'Xuân Lê', role: 'student', isActive: true, lastLoginAt: '2026-12-08T01:00:00Z' },
  ]
  const seen = backend(admin, {
    'GET /admin/users': (_b, url) => {
      const q = url.searchParams.get('search')
      return { data: q ? users.filter((x) => x.fullName.includes(q)) : users, meta: { page: 1, pageSize: 20, total: users.length } }
    },
    'PATCH /admin/users/u9': (body) => {
      users = users.map((x) => (x.id === 'u9' ? { ...x, ...(body as object) } : x))
      return users[1]
    },
  })
  await open('#/admin/users')
  expect(await screen.findByLabelText('Vai trò của Quản Trị')).toBeDisabled()
  const u = userEvent.setup()
  await u.selectOptions(screen.getByLabelText('Vai trò của Xuân Lê'), 'lecturer')
  await waitFor(() => expect(sent(seen, 'PATCH', '/admin/users/u9')).toHaveLength(1))
  expect(sent(seen, 'PATCH', '/admin/users/u9')[0].body).toEqual({ role: 'lecturer' })
  await waitFor(() => expect(screen.getByLabelText('Vai trò của Xuân Lê')).toHaveValue('lecturer'))

  await u.click(screen.getByRole('button', { name: 'Khoá Xuân Lê' }))
  expect(sent(seen, 'PATCH', '/admin/users/u9')).toHaveLength(1) // not yet
  await u.click(screen.getByRole('button', { name: 'Xác nhận khoá' }))
  expect(await screen.findByRole('button', { name: 'Mở khoá Xuân Lê' })).toBeInTheDocument()
  expect(sent(seen, 'PATCH', '/admin/users/u9')[1].body).toEqual({ isActive: false })

  await u.type(screen.getByLabelText('Tìm người dùng'), 'Xuân')
  await u.click(screen.getByRole('button', { name: 'Tìm' }))
  await waitFor(() => expect(screen.queryByText('Quản Trị', { selector: 'td' })).not.toBeInTheDocument())
})
