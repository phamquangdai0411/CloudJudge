import { expect, request, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { registerStudent } from '../support/api'
import type { TestUser } from '../support/api'
import { login } from '../support/ui'

// Tiêu chí 4.1 (thấy "Đang chờ" → "Đang chấm" → kết quả cuối từng test) và 4.2 (phân trang lịch sử) trên trình duyệt thật.
// 4.1 cần Worker thật (E2E_WITH_WORKER=1). 4.2 không cần Worker nhưng tạo 21 bài nộp qua API (giới hạn 10 bài/phút → ~2 phút).
// Ảnh minh chứng: đặt E2E_EVIDENCE_DIR để lưu ảnh chụp màn hình từng bước.

const PROBLEM = 'Tổng mảng'
const SLUG = 'array-sum'
// Lời giải đúng, cố ý tốn ~0,3 s CPU mỗi test (giới hạn 1 s) để trạng thái "Đang chấm" kéo dài đủ cho giao diện hỏi tới.
const SLOW_SOLUTION = [
  'import time',
  't = time.process_time()',
  'while time.process_time() - t < 0.3:',
  '    pass',
  'n, *a = map(int, open(0).read().split())',
  'print(sum(a[:n]))',
].join('\n')
const FAST_SOLUTION = 'n, *a = map(int, open(0).read().split())\nprint(sum(a[:n]))'

let api: APIRequestContext

test.beforeAll(async ({ baseURL }) => {
  api = await request.newContext({ baseURL })
})
test.afterAll(async () => {
  await api.dispose()
})

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.E2E_EVIDENCE_DIR
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true })
}

async function token(user: TestUser): Promise<string> {
  const res = await api.post('/api/v1/auth/login', { data: { email: user.email, password: user.password } })
  expect(res.ok()).toBeTruthy()
  return ((await res.json()) as { accessToken: string }).accessToken
}

/** Nộp qua API; gặp 429 thì chờ đúng Retry-After rồi nộp lại. */
async function submitViaApi(jwt: string, problemId: string, sourceCode: string): Promise<string> {
  for (;;) {
    const res = await api.post('/api/v1/submissions', {
      data: { problemId, language: 'python', sourceCode },
      headers: { authorization: `Bearer ${jwt}` },
    })
    if (res.status() === 429) {
      const wait = Number(res.headers()['retry-after'] ?? '10')
      await new Promise((r) => setTimeout(r, (wait + 1) * 1000))
      continue
    }
    expect(res.status()).toBe(202)
    return ((await res.json()) as { id: string }).id
  }
}

async function problemId(jwt: string): Promise<string> {
  const res = await api.get(`/api/v1/problems/${SLUG}`, { headers: { authorization: `Bearer ${jwt}` } })
  expect(res.ok()).toBeTruthy()
  return ((await res.json()) as { id: string }).id
}

async function waitFinished(jwt: string, id: string, timeoutMs: number): Promise<string> {
  const end = Date.now() + timeoutMs
  for (;;) {
    const res = await api.get(`/api/v1/submissions/${id}`, { headers: { authorization: `Bearer ${jwt}` } })
    const status = ((await res.json()) as { status: string }).status
    if (status !== 'queued' && status !== 'running') return status
    if (Date.now() > end) throw new Error(`bài ${id} vẫn ${status} sau ${timeoutMs} ms`)
    await new Promise((r) => setTimeout(r, 2000))
  }
}

test('4.1 có Worker: thấy Đang chờ → Đang chấm → Đúng, kèm kết quả từng test', async ({ page }) => {
  test.skip(!process.env.E2E_WITH_WORKER, 'Cần Worker thật. Đặt E2E_WITH_WORKER=1 để chạy.')
  test.setTimeout(300_000)
  const user = await registerStudent(api, 'sv41', 41)
  const jwt = await token(user)
  // Đánh thức Worker trước (KEDA có thể đang ở 0 replica): nếu không, giao diện đã giãn nhịp hỏi tới vài giây khi Worker lên
  // và dễ bỏ lỡ trạng thái "Đang chấm".
  expect(await waitFinished(jwt, await submitViaApi(jwt, await problemId(jwt), FAST_SOLUTION), 240_000)).toBe('accepted')

  await login(page, user.email, user.password)
  await page.getByRole('searchbox', { name: 'Tìm bài tập theo tên' }).fill(PROBLEM)
  await page.getByRole('link', { name: PROBLEM, exact: true }).click()
  await page.getByRole('textbox', { name: 'Trình soạn thảo mã nguồn' }).fill(SLOW_SOLUTION)
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click()

  await expect(page.getByText('Mã bài nộp:', { exact: false })).toBeVisible()
  // exact: bỏ qua chữ ẩn " (đang chấm)" dành cho trình đọc màn hình trên tab Kết quả
  await expect(page.getByText('Đang chờ', { exact: true }).first()).toBeVisible()
  await shot(page, '4.1-a-dang-cho')
  await expect(page.getByText('Đang chấm', { exact: true }).first()).toBeVisible({ timeout: 60_000 })
  await shot(page, '4.1-b-dang-cham')
  const results = page.getByRole('table', { name: 'Kết quả từng test' })
  await expect(results).toBeVisible({ timeout: 60_000 })
  await expect(results.getByRole('row')).toHaveCount(6) // 1 dòng tiêu đề + 5 test
  await expect(results.getByText('Đúng')).toHaveCount(5)
  await expect(page.getByText('Đang chấm', { exact: true })).toHaveCount(0)
  await shot(page, '4.1-c-ket-qua')
})

test('4.2 lịch sử nộp bài phân trang 20 bài/trang', async ({ page }) => {
  test.setTimeout(300_000)
  const user = await registerStudent(api, 'sv42', 42)
  const jwt = await token(user)
  const pid = await problemId(jwt)
  for (let i = 0; i < 21; i += 1) await submitViaApi(jwt, pid, `${FAST_SOLUTION}\n# bai ${i + 1}`)

  await login(page, user.email, user.password)
  await page.getByRole('link', { name: /Lịch sử/ }).click()
  const pager = page.getByRole('navigation', { name: 'Phân trang lịch sử' })
  await expect(page.getByRole('table', { name: 'Lịch sử bài nộp, trang 1' }).getByRole('link', { name: PROBLEM })).toHaveCount(20)
  await expect(pager.getByRole('button', { name: 'Trang 1' })).toHaveAttribute('aria-current', 'page')
  await expect(pager.getByRole('button', { name: 'Trang trước' })).toBeDisabled()
  await shot(page, '4.2-a-trang-1')

  await pager.getByRole('button', { name: 'Trang sau' }).click()
  await expect(page.getByRole('table', { name: 'Lịch sử bài nộp, trang 2' }).getByRole('link', { name: PROBLEM })).toHaveCount(1)
  await expect(pager.getByRole('button', { name: 'Trang 2' })).toHaveAttribute('aria-current', 'page')
  await expect(pager.getByRole('button', { name: 'Trang sau' })).toBeDisabled()
  await shot(page, '4.2-b-trang-2')

  await pager.getByRole('button', { name: 'Trang 1' }).click()
  await expect(page.getByRole('table', { name: 'Lịch sử bài nộp, trang 1' }).getByRole('link', { name: PROBLEM })).toHaveCount(20)
})
