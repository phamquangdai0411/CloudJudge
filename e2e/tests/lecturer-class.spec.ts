import { expect, request, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import { adminToken, patchUser, registerStudent, runId } from '../support/api'
import type { TestUser } from '../support/api'
import { login } from '../support/ui'

// Giảng viên: tạo lớp → thêm sinh viên (đang hoạt động / bị khoá / không tồn tại) → giao bài → số đếm đầu trang đúng.
// Tài khoản được chuẩn bị bằng API (đăng ký + admin đổi vai trò/khoá); phần kiểm tra đi qua giao diện.

let api: APIRequestContext
let lecturer: TestUser
let active: TestUser
let locked: TestUser

test.beforeAll(async ({ baseURL }) => {
  api = await request.newContext({ baseURL })
  const jwt = await adminToken(api)
  lecturer = await registerStudent(api, 'gv', 1)
  active = await registerStudent(api, 'svA', 2)
  locked = await registerStudent(api, 'svK', 3)
  await patchUser(api, jwt, lecturer.id, { role: 'lecturer' })
  await patchUser(api, jwt, locked.id, { isActive: false })
})
test.afterAll(async () => {
  await api.dispose()
})

test('giảng viên thêm sinh viên và giao bài; số đếm đầu trang lớp tự cập nhật', async ({ page }) => {
  await login(page, lecturer.email, lecturer.password)
  await page.getByRole('link', { name: 'Lớp học', exact: true }).click()

  const code = `E2E-${runId}`
  await page.getByLabel('Mã lớp', { exact: true }).fill(code)
  await page.getByLabel('Tên lớp', { exact: true }).fill(`Lớp thử ${runId}`)
  await page.getByRole('button', { name: 'Tạo lớp' }).click()
  await page.getByRole('link', { name: new RegExp(code) }).click()
  await expect(page.getByText('0 sinh viên · 0 bài')).toBeVisible()

  // Thêm: 1 đang hoạt động, 1 bị khoá, 1 không tồn tại
  const ghost = `khong-co-${runId}@example.invalid`
  await page.getByRole('textbox', { name: 'Danh sách sinh viên' }).fill([active.email, locked.studentCode, ghost].join('\n'))
  await page.getByRole('button', { name: 'Thêm vào lớp' }).click()
  await expect(page.getByText('Đã thêm 1 · đã có trong lớp 0 · tài khoản bị khoá 1 · không tìm thấy 1')).toBeVisible()
  await expect(page.getByText(`Tài khoản đang bị khoá, chưa thêm được: ${locked.studentCode}`)).toBeVisible()
  await expect(page.getByText(`Không tìm thấy: ${ghost}`)).toBeVisible()
  await expect(page.getByText('1 sinh viên · 0 bài')).toBeVisible()

  // Giao bài
  await page.getByRole('link', { name: 'Bài được giao', exact: true }).click()
  const option = page.locator('#assign-problem option', { hasText: 'Tổng mảng' }).first()
  await page.locator('#assign-problem').selectOption(await option.getAttribute('value'))
  await page.getByRole('button', { name: 'Giao bài', exact: true }).click()
  await expect(page.getByText('1 sinh viên · 1 bài')).toBeVisible()

  // Xoá sinh viên (có bước xác nhận) → số đếm giảm
  await page.getByRole('link', { name: 'Sinh viên', exact: true }).click()
  await page.getByRole('button', { name: `Xoá ${active.fullName}` }).click()
  await page.getByRole('button', { name: 'Xác nhận xoá' }).click()
  await expect(page.getByText('0 sinh viên · 1 bài')).toBeVisible()
})

test('sinh viên không vào được khu giảng viên', async ({ page }) => {
  const student = await registerStudent(api, 'svB', 4)
  await login(page, student.email, student.password)
  await expect(page.getByRole('link', { name: 'Lớp học' })).toHaveCount(0)
})
