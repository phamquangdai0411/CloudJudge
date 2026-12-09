import { expect, test } from '@playwright/test'
import { randomPassword, runId } from '../support/api'
import type { Page } from '@playwright/test'
import { logout } from '../support/ui'

// Tiêu chí 4.1/4.2/4.5: đăng ký → chọn bài → nộp → thấy "Đang chờ" → lịch sử → đăng xuất.
// Không cần Worker: bài nộp dừng ở trạng thái "Đang chờ". Bước nhận kết quả cuối chỉ chạy khi E2E_WITH_WORKER=1.

const PROBLEM = 'Tổng mảng'
// Danh sách bài có phân trang (20 bài/trang), nên tìm bằng ô tìm kiếm như sinh viên thật.
async function openProblem(page: Page): Promise<void> {
  await page.getByRole('searchbox', { name: 'Tìm bài tập theo tên' }).fill(PROBLEM)
  await page.getByRole('link', { name: PROBLEM, exact: true }).click()
}

const SOLUTION = 'n, *a = map(int, open(0).read().split())\nprint(sum(a[:n]))'

test('sinh viên đăng ký, nộp bài và thấy bài nộp trong lịch sử', async ({ page }) => {
  const email = `sv-${runId}@example.invalid`
  const password = randomPassword()

  await page.goto('/')
  await page.getByRole('button', { name: 'Đăng ký sinh viên' }).click()
  await page.getByLabel('Họ và tên', { exact: true }).fill(`E2E Sinh viên ${runId}`)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()

  // Đăng ký xong vào thẳng danh sách bài
  await openProblem(page)
  await expect(page.getByRole('heading', { name: PROBLEM, level: 1 })).toBeVisible()

  await page.getByRole('textbox', { name: 'Trình soạn thảo mã nguồn' }).fill(SOLUTION)
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click()
  await expect(page.getByText('Mã bài nộp:', { exact: false })).toBeVisible()
  if (!process.env.E2E_WITH_WORKER) await expect(page.getByText('Đang chờ').first()).toBeVisible()

  // Tải lại trang vẫn đăng nhập (cookie refresh HttpOnly), rồi xem lịch sử
  await page.reload()
  await expect(page.getByRole('button', { name: /Tài khoản/ })).toBeVisible()
  await page.getByRole('link', { name: /Lịch sử/ }).click()
  const table = page.getByRole('table', { name: /Lịch sử bài nộp/ })
  await expect(table.getByRole('link', { name: PROBLEM })).toHaveCount(1)

  await logout(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Chào mừng trở lại' })).toBeVisible()
})

test('có Worker thật: bài giải đúng được chấm "Đúng"', async ({ page }) => {
  test.skip(!process.env.E2E_WITH_WORKER, 'Cần Worker chạy với WORKER_EXECUTION_ENABLED=true (tiêu chí 3.3 đã đạt). Đặt E2E_WITH_WORKER=1 để chạy.')
  test.setTimeout(180_000)
  const email = `svw-${runId}@example.invalid`
  const password = randomPassword()

  await page.goto('/')
  await page.getByRole('button', { name: 'Đăng ký sinh viên' }).click()
  await page.getByLabel('Họ và tên', { exact: true }).fill(`E2E Worker ${runId}`)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
  await openProblem(page)
  await page.getByRole('textbox', { name: 'Trình soạn thảo mã nguồn' }).fill(SOLUTION)
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click()
  await expect(page.getByText('Đúng').first()).toBeVisible({ timeout: 150_000 })
})
