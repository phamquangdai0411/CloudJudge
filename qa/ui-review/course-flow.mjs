// Video of the class flow on the real app: lecturer assigns, student works from "Lớp của tôi" (submission carries
// courseId), lecturer sees the submission and stats update. Test accounts only; passwords go into masked fields.
// Env: CJ_ACCOUNTS (lab-accounts.json with lecturer + student), CJ_COURSE_CODE, CJ_OUT, CJ_SPKI.
import { chromium } from 'playwright'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'https://cloudjudge.local:18443'
const OUT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review/course-flow')
const ACC = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8'))
const CODE = env.CJ_COURSE_CODE
const W = 1280
const H = 800
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = []
const check = (name, pass, detail = '') => {
  log.push({ name, pass: !!pass, detail: String(detail).slice(0, 300) })
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + String(detail).slice(0, 140) : ''}`)
}
const args = [`--host-resolver-rules=${env.CJ_HOST_MAP ?? 'MAP cloudjudge.local 127.0.0.1'}`, '--disable-features=Translate,AutofillServerCommunication,PasswordLeakDetection', '--lang=vi-VN']
if (env.CJ_SPKI) args.push(`--ignore-certificate-errors-spki-list=${env.CJ_SPKI}`)
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args })
const tmp = path.join(OUT, 'videos', '.tmp')
const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'vi-VN', recordVideo: { dir: tmp, size: { width: W, height: H } } })
const page = await ctx.newPage()
const net5xx = []
page.on('response', (r) => r.url().includes('/api/') && r.status() >= 500 && net5xx.push(`${r.status()} ${new URL(r.url()).pathname}`))
const posts = []
page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/v1/submissions') && posts.push(JSON.parse(r.postData() ?? '{}')))

let step = 0
const cap = async (text, hold = 1400) => {
  step += 1
  const t = `${step}. ${text}`
  console.log('  ' + t)
  await page.evaluate((s) => {
    let el = document.getElementById('__cap')
    if (!el) {
      el = document.createElement('div')
      el.id = '__cap'
      el.setAttribute('aria-hidden', 'true')
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:2147483647;max-width:calc(100vw - 32px);background:rgba(16,42,67,.92);color:#fff;font:600 15px/1.4 system-ui,sans-serif;padding:8px 16px;border-radius:10px;pointer-events:none'
      document.documentElement.appendChild(el)
    }
    el.textContent = s
  }, t).catch(() => {})
  await sleep(hold)
}
const type = (loc, text) => loc.pressSequentially(text, { delay: 30 })
const nav = () => page.getByRole('navigation', { name: 'Điều hướng chính' })
const login = async (who, label) => {
  await cap(`Đăng nhập ${label}`, 700)
  await page.getByLabel('Email').fill('')
  await type(page.getByLabel('Email'), who.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(who.password)
  await page.locator('form button[type=submit]').first().click()
  await nav().waitFor({ timeout: 20000 })
  await sleep(900)
}
const logout = async () => {
  await cap('Đăng xuất', 500)
  await page.getByRole('button', { name: /Tài khoản/ }).click()
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor({ timeout: 15000 })
  await sleep(700)
}
const openCourseAsLecturer = async () => {
  await nav().getByRole('link', { name: 'Lớp học' }).click()
  await page.getByRole('link', { name: new RegExp(CODE) }).click()
  return page.getByRole('navigation', { name: 'Quản lý lớp' })
}

let courseUrl = ''
let rawVideo
try {
  await page.goto(BASE + '/')
  await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
  // ---- Lecturer: assign an extra problem that opens tomorrow
  await cap(`GIẢNG VIÊN: lớp ${CODE} đã có sinh viên demo và bài "Tổng hai số"`, 1600)
  await login(ACC.lecturer, 'giảng viên')
  let tabs = await openCourseAsLecturer()
  await cap('Giao thêm bài "Tổng từ một đến n", mở từ ngày mai', 400)
  await tabs.getByRole('link', { name: 'Bài được giao' }).click()
  const sel = page.getByLabel('Bài tập', { exact: true })
  await page.waitForFunction(() => document.querySelectorAll('#assign-problem option').length > 1)
  const opt = await sel.locator('option', { hasText: 'Tổng từ một đến n' }).first().getAttribute('value')
  if (opt) {
    await sel.selectOption(opt)
    const local = (ms) => { const d = new Date(Date.now() + ms); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) }
    await page.getByLabel('Mở từ (không bắt buộc)').fill(local(864e5))
    await page.getByLabel('Hạn nộp (không bắt buộc)').fill(local(8 * 864e5))
    await sleep(600)
    await page.getByRole('button', { name: 'Giao bài' }).click()
  }
  await page.getByRole('heading', { name: /Bài đã giao \(2\)/ }).waitFor({ timeout: 15000 })
  await sleep(1800)
  await cap('Trước khi sinh viên nộp: tab Bài nộp của lớp', 400)
  await tabs.getByRole('link', { name: 'Bài nộp' }).click()
  const before = await page.getByRole('heading', { name: /Bài nộp của lớp/ }).innerText()
  check('lecturer course submissions before', true, before)
  await sleep(1800)
  await logout()

  // ---- Student
  await cap('SINH VIÊN: vào "Lớp của tôi"', 1200)
  await login(ACC.student, 'sinh viên demo')
  await nav().getByRole('link', { name: 'Lớp của tôi' }).click()
  await page.getByRole('heading', { name: 'Lớp của tôi', level: 1 }).waitFor()
  await sleep(1800)
  await cap('Mở lớp: bài đang mở, bài chưa mở, hạn nộp', 400)
  await page.getByRole('link', { name: new RegExp(CODE) }).click()
  await page.getByRole('heading', { name: new RegExp(CODE), level: 1 }).waitFor()
  courseUrl = page.url()
  check('student sees open and upcoming assignments', (await page.getByText('Đang mở').count()) > 0 && (await page.getByText('Chưa mở').count()) > 0)
  check('upcoming assignment has no "Làm bài" link', (await page.getByRole('link', { name: 'Làm bài Tổng từ một đến n' }).count()) === 0)
  await sleep(2600)
  await cap('Bấm "Làm bài" → trang làm bài có thông tin lớp và hạn nộp', 400)
  await page.getByRole('link', { name: 'Làm bài Tổng hai số' }).click()
  await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
  await page.getByText('Đang làm cho lớp', { exact: false }).waitFor()
  await sleep(2200)
  await cap('Nộp bài Python → chấm', 400)
  await page.getByLabel('Ngôn ngữ').selectOption('python')
  await page.getByLabel('Trình soạn thảo mã nguồn').fill('')
  await page.getByLabel('Trình soạn thảo mã nguồn').pressSequentially('a, b = map(int, input().split())\nprint(a + b)\n', { delay: 10 })
  await page.getByRole('button', { name: 'Nộp bài' }).click()
  await page.getByText('Mã bài nộp:', { exact: false }).waitFor({ timeout: 20000 })
  await page.getByText('Bài đang trong hàng đợi hoặc đang chấm', { exact: false }).waitFor({ state: 'detached', timeout: 120000 })
  check('submission request carries courseId', posts.length === 1 && typeof posts[0].courseId === 'string', JSON.stringify(Object.keys(posts[0] ?? {})))
  await sleep(2400)
  await cap('Quay lại lớp: điểm cao nhất và số lần nộp đã cập nhật', 400)
  await page.getByRole('navigation', { name: 'Vị trí' }).getByRole('link', { name: CODE }).click()
  await page.getByText('Điểm cao nhất: 100').waitFor({ timeout: 15000 })
  check('student class page shows best score 100', true)
  await sleep(2600)
  await logout()

  // ---- Lecturer sees it
  await cap('GIẢNG VIÊN: xem lại lớp', 1000)
  await login(ACC.lecturer, 'giảng viên')
  tabs = await openCourseAsLecturer()
  await cap('Tab Bài nộp: có bài của sinh viên demo', 400)
  await tabs.getByRole('link', { name: 'Bài nộp' }).click()
  await page.getByRole('heading', { name: /Bài nộp của lớp \([1-9]/ }).waitFor({ timeout: 15000 })
  const after = await page.getByRole('heading', { name: /Bài nộp của lớp/ }).innerText()
  check('lecturer course submissions after', true, after)
  await sleep(2600)
  await cap('Tab Thống kê: đã thử / đã đạt / phân bố điểm', 400)
  await tabs.getByRole('link', { name: 'Thống kê' }).click()
  const row = page.getByRole('row').filter({ hasText: 'Tổng hai số' })
  await row.waitFor({ timeout: 15000 })
  check('stats row for "Tổng hai số"', true, await row.innerText())
  await sleep(1500)
  await page.mouse.wheel(0, 500)
  await sleep(2200)
  await logout()
  await cap('Hết', 1200)
} catch (e) {
  check('script completed without error', false, e.message)
} finally {
  rawVideo = page.video()
  await ctx.close()
}
// Phone-sized screenshots of the student class page (emulation, not a real phone).
if (courseUrl) {
  const m = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'vi-VN' })
  await m.goto(courseUrl)
  await m.getByLabel('Email').fill(ACC.student.email)
  await m.getByLabel('Mật khẩu', { exact: true }).fill(ACC.student.password)
  await m.locator('form button[type=submit]').first().click()
  await m.getByRole('heading', { name: new RegExp(CODE), level: 1 }).waitFor({ timeout: 20000 })
  await sleep(600)
  await mkdir(path.join(OUT, 'screenshots'), { recursive: true })
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check('390px class page has no horizontal overflow', overflow <= 1, overflow)
  await m.screenshot({ path: path.join(OUT, 'screenshots', '390x844-lop-cua-toi.png'), fullPage: true })
  await m.close()
}
await browser.close()
check('no HTTP 5xx from API', net5xx.length === 0, net5xx.join(', '))
const dst = path.join(OUT, 'videos', 'lop-cua-toi.webm')
if (existsSync(dst)) await rm(dst)
await rename(await rawVideo.path(), dst)
await rm(tmp, { recursive: true, force: true })
await mkdir(path.join(OUT, 'results'), { recursive: true })
await writeFile(path.join(OUT, 'results', 'course-flow.json'), JSON.stringify({ at: new Date().toISOString(), base: BASE, checks: log }, null, 1))
console.log('video:', dst, '| failed checks:', log.filter((c) => !c.pass).length)
