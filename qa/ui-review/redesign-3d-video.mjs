// Short video of the 3D redesign on the real app (lab API): drifting sky and mouse parallax, card hover,
// filters, a real submission (grading dots → accepted pop), a compile error, history and the class pages.
// Desktop 1280×800 only. Test account; the password is typed into the masked field only. Output is a .webm
// under artifacts/ (git-ignored) — do not commit the video.
// Env: CJ_ACCOUNTS, CJ_COURSE_CODE, CJ_BASE_URL (default http://127.0.0.1:5173), CJ_OUT (default artifacts/ui-review/redesign-3d)
import { chromium } from 'playwright'
import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'http://127.0.0.1:5173'
const OUT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review/redesign-3d')
const ACC = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8'))
const CODE = env.CJ_COURSE_CODE
const W = 1280
const H = 800
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args: ['--disable-features=Translate,PasswordLeakDetection', '--lang=vi-VN'] })
const tmp = path.join(OUT, 'videos', '.tmp')
await mkdir(tmp, { recursive: true })
const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'vi-VN', recordVideo: { dir: tmp, size: { width: W, height: H } } })
await ctx.addInitScript(() => {
  window.__cap = (text) => {
    let el = document.getElementById('__cap')
    if (!el) {
      el = document.createElement('div')
      el.id = '__cap'
      el.setAttribute('aria-hidden', 'true')
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:2147483647;max-width:calc(100vw - 32px);background:rgba(16,42,67,.92);color:#fff;font:600 15px/1.4 system-ui,sans-serif;padding:8px 16px;border-radius:10px;pointer-events:none'
      document.documentElement.appendChild(el)
    }
    el.textContent = text
  }
  document.addEventListener('DOMContentLoaded', () => window.__capText && window.__cap(window.__capText))
})
const page = await ctx.newPage()
let step = 0
const cap = async (text, hold = 1200) => {
  step += 1
  console.log(`  ${step}. ${text}`)
  await page.evaluate((s) => { window.__capText = s; window.__cap?.(s) }, `${step}. ${text}`).catch(() => {})
  await sleep(hold)
}
/** Glide the mouse along a few points so the parallax layers visibly follow it. */
const sweep = async (points) => {
  for (const [x, y] of points) await page.mouse.move(x, y, { steps: 25 })
}
const hover = async (locator) => {
  const box = await locator.boundingBox()
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 15 })
  await sleep(700)
}
const nav = () => page.getByRole('navigation', { name: 'Điều hướng chính' })
const PENDING = 'Bài đang trong hàng đợi hoặc đang chấm'
async function submit(language, source) {
  await page.getByLabel('Ngôn ngữ').selectOption(language)
  await page.getByLabel('Trình soạn thảo mã nguồn').fill('')
  await page.getByLabel('Trình soạn thảo mã nguồn').pressSequentially(source, { delay: 18 })
  await hover(page.getByRole('button', { name: 'Nộp bài' }))
  await page.getByRole('button', { name: 'Nộp bài' }).click()
  await page.getByText(PENDING, { exact: false }).waitFor({ timeout: 15000 }).catch(() => {})
  await page.getByText(PENDING, { exact: false }).waitFor({ state: 'detached', timeout: 120000 })
  await sleep(400)
  await page.getByRole('heading', { name: 'Kết quả chấm' }).first().evaluate((el) => { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); setTimeout(() => window.scrollBy({ top: -120, behavior: 'smooth' }), 400) })
  await sleep(2600)
}

await page.goto(BASE + '/')
await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
await cap('Bầu trời nhiều lớp mây trôi; di chuột để thấy hiệu ứng thị sai (parallax)', 600)
await sweep([[200, 200], [1100, 250], [900, 650], [300, 600], [640, 400]])
await sleep(800)
await cap('Đăng nhập tài khoản sinh viên test (mật khẩu ở ô ẩn)', 400)
await page.getByLabel('Email').pressSequentially(ACC.student.email, { delay: 25 })
await page.getByLabel('Mật khẩu', { exact: true }).fill(ACC.student.password)
await hover(page.locator('form button[type=submit]'))
await page.locator('form button[type=submit]').click()
await nav().waitFor({ timeout: 20000 })
await page.locator('table a:visible').first().waitFor()
await cap('Danh sách bài tập lấy từ API; thẻ xuất hiện lần lượt', 1200)
await sweep([[1000, 180], [700, 300]])
for (const i of [0, 1, 2]) await hover(page.locator('table tbody tr').nth(i))
await cap('Lọc theo độ khó và tìm kiếm', 400)
await hover(page.getByRole('button', { name: 'Trung bình' }))
await page.getByRole('button', { name: 'Trung bình' }).click()
await sleep(1200)
await page.getByRole('button', { name: 'Tất cả' }).click()
await page.getByLabel('Tìm bài tập theo tên').pressSequentially('khong-co', { delay: 40 })
await sleep(1400)
await page.getByRole('button', { name: 'Xoá bộ lọc' }).first().click()
await sleep(800)
await cap('Mở bài "Tổng hai số"', 400)
await page.goto(BASE + '/#/problems/sample-sum')
await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
await sleep(1200)
await cap('Nộp bài Python đúng: đám mây chờ chấm → huy chương "Đúng đáp án"', 300)
await submit('python', 'a, b = map(int, input().split())\nprint(a + b)\n')
await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
await sleep(600)
await cap('Nộp C++ thiếu dấu chấm phẩy: lỗi biên dịch hiện dạng văn bản', 300)
await submit('cpp', '#include <iostream>\nint main() {\n    int a, b;\n    std::cin >> a >> b;\n    std::cout << a + b\n}\n')
await cap('Lịch sử bài nộp', 300)
await nav().getByRole('link', { name: 'Lịch sử' }).click()
await page.locator('table a:visible').first().waitFor()
await sleep(1200)
await page.locator('table a:visible').nth(1).click()
await sleep(2400)
await cap('Lớp của tôi → chi tiết lớp → làm bài trong lớp', 300)
await nav().getByRole('link', { name: 'Lớp của tôi' }).click()
await page.getByRole('link', { name: new RegExp(CODE) }).waitFor()
await sleep(1000)
await hover(page.getByRole('link', { name: new RegExp(CODE) }))
await page.getByRole('link', { name: new RegExp(CODE) }).click()
await page.getByRole('heading', { name: new RegExp(CODE), level: 1 }).waitFor()
await sleep(1600)
await page.getByRole('link', { name: 'Làm bài Tổng hai số' }).click()
await page.getByText('Đang làm cho lớp', { exact: false }).waitFor()
await sleep(1600)
await cap('Menu tài khoản → Đăng xuất', 300)
await page.getByRole('button', { name: /Tài khoản/ }).click()
await sleep(1000)
await page.getByRole('button', { name: 'Đăng xuất' }).click()
await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
await sweep([[400, 300], [900, 500]])
await sleep(1000)

const video = page.video()
await ctx.close()
await browser.close()
const dst = path.join(OUT, 'videos', `redesign-3d-${new Date().toLocaleDateString('sv-SE')}.webm`)
await rename(await video.path(), dst)
await rm(tmp, { recursive: true, force: true })
console.log('video →', dst)
