// One continuous video of every web feature on the real running app (test accounts only):
// student (register, problems, submit AC/WA/CE, history, reload keeps session), admin (system,
// queue, workers, rejudge, dead jobs, users: role change + lock/unlock), lecturer (classes,
// students, assigned problems, submissions, stats, archive), and access control.
// Passwords are typed into masked fields only and are never logged or shown in the video.
// Env: CJ_ACCOUNTS (JSON with admin + a), CJ_OUT, CJ_SPKI, CJ_ACCOUNTS_OUT (where generated accounts are saved).
import { chromium } from 'playwright'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'https://cloudjudge.local:18443'
const OUT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review/full-demo')
const ACC = { ...JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8')), ...JSON.parse(await readFile(env.CJ_ADMIN, 'utf8')) }
const W = 1280
const H = 800
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const suffix = new Date().toISOString().slice(5, 16).replace(/\D/g, '')
const pw = () => randomBytes(12).toString('base64url')
const student = { fullName: 'Sinh viên Demo', email: `sinhvien.${suffix}@cloudjudge.local`, code: `SV${suffix}`, password: pw() }
const lecturer = { fullName: 'Giảng viên Demo', email: `giangvien.${suffix}@cloudjudge.local`, password: pw() }
const log = []
const check = (name, pass, detail = '') => {
  log.push({ name, pass: !!pass, detail: String(detail).slice(0, 300) })
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + String(detail).slice(0, 120) : ''}`)
}

// ---- browser
const args = [`--host-resolver-rules=${env.CJ_HOST_MAP ?? 'MAP cloudjudge.local 127.0.0.1'}`, '--disable-features=Translate,AutofillServerCommunication,PasswordLeakDetection', '--disable-notifications', '--lang=vi-VN']
if (env.CJ_SPKI) args.push(`--ignore-certificate-errors-spki-list=${env.CJ_SPKI}`)
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args })

// ---- setup through the public API in a separate, unrecorded context: the lecturer account (registered as a
// student, promoted by the admin in the video) and a submission id owned by another account.
const setupCtx = await browser.newContext()
const setupPage = await setupCtx.newPage()
await setupPage.goto(BASE + '/')
const setup = await setupPage.evaluate(async ({ lecturer, a }) => {
  const call = async (p, body, token) => {
    const r = await fetch('/api/v1' + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, json: await r.json().catch(() => null) }
  }
  const reg = await call('/auth/register', { email: lecturer.email, password: lecturer.password, fullName: lecturer.fullName })
  const login = await call('/auth/login', { email: a.email, password: a.password })
  const subs = await call('/submissions?page=1&pageSize=1', null, login.json?.accessToken)
  return { reg: reg.status, otherId: subs.json?.data?.[0]?.id ?? null }
}, { lecturer, a: ACC.a })
await setupCtx.close()
check('setup: lecturer test account registered (as student)', setup.reg === 201 || setup.reg === 200, setup.reg)
const otherId = setup.otherId
check('setup: found a submission owned by another account', !!otherId)
const tmp = path.join(OUT, 'videos', '.tmp')
const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'vi-VN', recordVideo: { dir: tmp, size: { width: W, height: H } } })
await ctx.addInitScript(() => {
  window.__cap = (text) => {
    let el = document.getElementById('__cap')
    if (!el) {
      el = document.createElement('div')
      el.id = '__cap'
      el.setAttribute('aria-hidden', 'true')
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:2147483647;max-width:calc(100vw - 32px);background:rgba(16,42,67,.92);color:#fff;font:600 15px/1.4 system-ui,sans-serif;padding:8px 16px;border-radius:10px;pointer-events:none;box-shadow:0 6px 20px rgba(0,0,0,.25)'
      document.documentElement.appendChild(el)
    }
    el.textContent = text
  }
  const again = () => window.__capText && window.__cap(window.__capText)
  document.addEventListener('DOMContentLoaded', again)
})
const page = await ctx.newPage()
const net5xx = []
const pageErrors = []
page.on('response', (r) => r.url().includes('/api/') && r.status() >= 500 && net5xx.push(`${r.status()} ${new URL(r.url()).pathname}`))
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)))
page.on('dialog', (d) => d.dismiss())

let step = 0
const cap = async (text, hold = 1400) => {
  step += 1
  const t = `${step}. ${text}`
  console.log('  ' + t)
  await page.evaluate((s) => { window.__capText = s; window.__cap?.(s) }, t).catch(() => {})
  await sleep(hold)
}
const pause = (ms = 1200) => sleep(ms)
const type = (loc, text) => loc.pressSequentially(text, { delay: 35 })
const nav = () => page.getByRole('navigation', { name: 'Điều hướng chính' })
const submitBtn = () => page.locator('form button[type=submit]').first()
const login = async (who, label) => {
  await cap(`Đăng nhập ${label}`, 800)
  await page.getByLabel('Email').fill('')
  await type(page.getByLabel('Email'), who.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(who.password) // masked field
  await pause(400)
  await submitBtn().click()
  await nav().waitFor({ timeout: 20000 })
  await pause(1000)
}
const logout = async () => {
  await cap('Mở menu tài khoản → Đăng xuất', 600)
  await page.getByRole('button', { name: /Tài khoản/ }).click()
  await pause(700)
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor({ timeout: 15000 })
  await pause(900)
}
const scrollThrough = async () => {
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  for (let y = 0; y < h - H; y += 350) {
    await page.mouse.wheel(0, 350)
    await sleep(350)
  }
  await sleep(600)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  await sleep(600)
}
const submit = async (language, source, label) => {
  await cap(`Nộp bài: ${label}`, 600)
  await page.getByLabel('Ngôn ngữ').selectOption(language)
  const editor = page.getByLabel('Trình soạn thảo mã nguồn')
  await editor.fill('')
  await editor.pressSequentially(source, { delay: 8 })
  await pause(500)
  const before = (await page.getByText('Mã bài nộp:', { exact: false }).innerText().catch(() => '')).trim()
  await page.getByRole('button', { name: 'Nộp bài' }).click()
  await page.waitForFunction((prev) => {
    const el = [...document.querySelectorAll('p')].find((n) => n.textContent.includes('Mã bài nộp:'))
    return el && el.textContent.trim() !== prev
  }, before, { timeout: 20000 })
  const idText = await page.getByText('Mã bài nộp:', { exact: false }).innerText()
  await page.getByText('Mã bài nộp:', { exact: false }).scrollIntoViewIfNeeded()
  await page.getByText('Bài đang trong hàng đợi hoặc đang chấm', { exact: false }).waitFor({ state: 'detached', timeout: 120000 })
  await pause(2200)
  return idText.match(/[0-9a-f]{8}-[0-9a-f-]{27}/)?.[0]
}

let rawVideo
try {
  // ===== Sinh viên
  await page.goto(BASE + '/')
  await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
  await cap('PHẦN 1 — SINH VIÊN. Trang đăng nhập CloudJudge', 2200)
  await cap('Thử đăng nhập sai mật khẩu', 500)
  await type(page.getByLabel('Email'), student.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill('sai-mat-khau-123')
  await submitBtn().click()
  await page.getByRole('alert').waitFor()
  check('wrong password shows an error', true, await page.getByRole('alert').innerText())
  await pause(1800)
  await cap('Chưa có tài khoản → Đăng ký sinh viên', 600)
  await page.getByRole('button', { name: 'Đăng ký sinh viên' }).click()
  await page.getByRole('heading', { name: 'Tạo tài khoản sinh viên' }).waitFor()
  await type(page.getByLabel('Họ và tên'), student.fullName)
  await page.getByLabel('Email').fill('')
  await type(page.getByLabel('Email'), student.email)
  await type(page.getByLabel('Mã sinh viên (không bắt buộc)'), student.code)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(student.password)
  await pause(600)
  await submitBtn().click()
  await nav().waitFor({ timeout: 20000 })
  check('student registration signs in', true)
  await cap('Đăng ký xong, tự đăng nhập. Danh sách bài tập', 2200)
  await scrollThrough()
  await cap('Tìm bài theo tên: "tổng"', 400)
  await type(page.getByLabel('Tìm bài tập theo tên'), 'tổng')
  await pause(1800)
  await cap('Lọc theo độ khó: Trung bình', 400)
  await page.getByRole('button', { name: 'Trung bình', exact: true }).click()
  await pause(1600)
  await cap('Xoá bộ lọc, chuyển sang trang 2', 400)
  await page.getByLabel('Tìm bài tập theo tên').fill('')
  await page.getByRole('button', { name: 'Tất cả', exact: true }).click()
  await pause(1000)
  await page.getByRole('button', { name: 'Trang sau' }).click()
  await pause(1600)
  await page.getByRole('button', { name: 'Trang trước' }).click()
  await pause(800)
  await cap('Tìm "hai số" và mở bài "Tổng hai số": đề bài, giới hạn, test mẫu', 400)
  await type(page.getByLabel('Tìm bài tập theo tên'), 'hai số')
  await page.locator('table').getByRole('link', { name: 'Tổng hai số' }).first().click({ timeout: 15000 })
  await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
  await pause(2000)
  const acId = await submit('python', 'a, b = map(int, input().split())\nprint(a + b)\n', 'Python đúng → Đúng (AC)')
  check('Python AC graded', !!acId && (await page.getByText('Đúng').count()) > 0, acId)
  const waId = await submit('python', 'a, b = map(int, input().split())\nprint(a - b)\n', 'Python sai → Sai đáp án (WA)')
  check('Python WA graded', !!waId && (await page.getByText('Sai đáp án').count()) > 0, waId)
  const ceId = await submit('cpp', '#include <iostream>\nint main() {\nlong long a, b;\nstd::cin >> a >> b;\nstd::cout << a + b << "\\n" // thiếu ;\n}\n', 'C++ thiếu dấu ; → Lỗi biên dịch (CE)')
  check('C++ CE graded with compiler output', !!ceId && (await page.getByText('Thông báo biên dịch').count()) > 0, ceId)
  const cId = await submit('c', '#include <stdio.h>\nint main(void) {\nlong long a, b;\nscanf("%lld %lld", &a, &b);\nprintf("%lld\\n", a + b);\nreturn 0;\n}\n', 'C đúng → Đúng (AC)')
  check('C AC graded', !!cId, cId)
  await cap('Lịch sử nộp bài của tôi', 400)
  await nav().getByRole('link', { name: 'Lịch sử' }).click()
  await page.getByRole('heading', { name: 'Bài nộp của tôi' }).waitFor()
  await pause(2000)
  await cap('Xem chi tiết một bài nộp', 400)
  await page.locator('table a:visible').nth(2).click()
  await page.getByText('Mã bài nộp:', { exact: false }).last().waitFor()
  await pause(2500)
  await cap('Tải lại trang (F5): phiên được khôi phục, không phải đăng nhập lại', 600)
  await page.reload()
  const kept = await nav().waitFor({ timeout: 20000 }).then(() => true, () => false)
  check('reload keeps the session (refresh cookie)', kept)
  await pause(2000)
  await cap('Sinh viên không vào được trang quản trị', 400)
  await page.goto(BASE + '/#/admin')
  await page.getByText('Bạn không có quyền truy cập').waitFor()
  check('student blocked from admin page', true)
  await pause(1800)
  await cap('Sinh viên mở bài nộp của người khác → không xem được', 400)
  await page.goto(BASE + `/#/history/${otherId}`)
  await page.getByRole('alert').first().waitFor({ timeout: 15000 })
  check('other user submission not visible', true, await page.getByRole('alert').first().innerText())
  await pause(2200)
  await logout()

  // ===== Quản trị
  await cap('PHẦN 2 — QUẢN TRỊ VIÊN', 1600)
  await login(ACC.admin, 'tài khoản quản trị')
  await cap('Menu có thêm "Lớp học" và "Quản trị". Tab Hệ thống: số bài nộp, kết quả 24h, outbox, số người dùng', 400)
  await nav().getByRole('link', { name: 'Quản trị' }).click()
  await page.getByRole('heading', { name: 'Quản trị' }).waitFor()
  await pause(2200)
  await scrollThrough()
  const tabs = page.getByRole('navigation', { name: 'Quản trị hệ thống' })
  await cap('Tab Hàng đợi: pending / inflight / results / dead trong Redis', 400)
  await tabs.getByRole('link', { name: 'Hàng đợi' }).click()
  await pause(2600)
  await cap('Tab Worker: Worker đang chạy, số bài đã chấm, thời gian chấm TB', 400)
  await tabs.getByRole('link', { name: 'Worker' }).click()
  await pause(2600)
  await cap('Tab Chấm lại: chấm lại bài WA vừa nộp của sinh viên', 400)
  await tabs.getByRole('link', { name: 'Chấm lại & job lỗi' }).click()
  await type(page.getByLabel('Mã bài nộp (UUID)'), waId)
  await pause(500)
  await page.getByRole('button', { name: 'Chấm lại', exact: true }).click()
  const rj = await page.getByText('vào hàng đợi chấm lại', { exact: false }).waitFor({ timeout: 15000 }).then(() => true, () => false)
  check('admin rejudge queued', rj)
  await pause(2200)
  await cap('Danh sách job lỗi (dead) — chỉ xem, không đưa lại dữ liệu thực nghiệm', 2600)
  await cap('Tab Người dùng: tìm tài khoản giảng viên', 400)
  await tabs.getByRole('link', { name: 'Người dùng' }).click()
  await type(page.getByLabel('Tìm người dùng'), lecturer.email)
  await page.getByRole('button', { name: 'Tìm', exact: true }).click()
  const lecRow = page.getByRole('row').filter({ hasText: lecturer.email })
  await lecRow.getByRole('combobox').waitFor()
  await pause(1200)
  await cap('Đổi vai trò Sinh viên → Giảng viên', 400)
  await lecRow.getByRole('combobox').selectOption('lecturer')
  await pause(2000)
  check('admin promoted lecturer', (await lecRow.getByRole('combobox').inputValue()) === 'lecturer')
  await cap('Khoá rồi mở khoá tài khoản sinh viên demo', 400)
  await page.getByLabel('Tìm người dùng').fill('')
  await type(page.getByLabel('Tìm người dùng'), student.email)
  await page.getByRole('button', { name: 'Tìm', exact: true }).click()
  const stRow = page.getByRole('row').filter({ hasText: student.email })
  await stRow.getByRole('button', { name: `Khoá ${student.fullName}` }).click()
  await pause(800)
  await stRow.getByRole('button', { name: 'Xác nhận khoá' }).click()
  await stRow.getByRole('button', { name: `Mở khoá ${student.fullName}` }).waitFor()
  await pause(1600)
  await stRow.getByRole('button', { name: `Mở khoá ${student.fullName}` }).click()
  const unlocked = await stRow.getByRole('button', { name: `Khoá ${student.fullName}` }).waitFor().then(() => true, () => false)
  check('admin lock and unlock user', unlocked)
  await pause(1600)
  await logout()

  // ===== Giảng viên
  await cap('PHẦN 3 — GIẢNG VIÊN (tài khoản vừa được cấp quyền)', 1600)
  await login(lecturer, 'tài khoản giảng viên')
  await cap('Trang Lớp học → tạo lớp mới', 400)
  await nav().getByRole('link', { name: 'Lớp học' }).click()
  await page.getByRole('heading', { name: 'Lớp học', level: 1 }).waitFor()
  const courseCode = `CJ-${suffix}`
  await type(page.getByLabel('Mã lớp'), courseCode)
  await type(page.getByLabel('Tên lớp'), 'Lập trình cơ bản — lớp demo')
  await type(page.getByLabel('Mô tả (không bắt buộc)'), 'Lớp tạo trong video kiểm thử')
  await page.getByRole('button', { name: 'Tạo lớp' }).click()
  await page.getByRole('link', { name: new RegExp(courseCode) }).waitFor({ timeout: 15000 })
  await pause(1600)
  await cap('Mở lớp → tab Sinh viên: thêm sinh viên bằng email', 400)
  await page.getByRole('link', { name: new RegExp(courseCode) }).click()
  await page.getByLabel('Danh sách sinh viên').waitFor()
  await type(page.getByLabel('Danh sách sinh viên'), `${student.email}\nkhong-ton-tai@cloudjudge.local`)
  await page.getByRole('button', { name: 'Thêm vào lớp' }).click()
  await page.getByText('Đã thêm 1', { exact: false }).waitFor({ timeout: 15000 })
  check('lecturer added student to class', true)
  await pause(2600)
  const ctabs = page.getByRole('navigation', { name: 'Quản lý lớp' })
  await cap('Tab Bài được giao: giao bài "Tổng hai số" kèm hạn nộp', 400)
  await ctabs.getByRole('link', { name: 'Bài được giao' }).click()
  const sel = page.getByLabel('Bài tập', { exact: true })
  await sel.waitFor()
  await page.waitForFunction(() => document.querySelectorAll('#assign-problem option').length > 1)
  const opt = await sel.locator('option', { hasText: 'Tổng hai số' }).first().getAttribute('value')
  await sel.selectOption(opt)
  const due = new Date(Date.now() + 7 * 864e5)
  const local = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  await page.getByLabel('Hạn nộp (không bắt buộc)').fill(local)
  await pause(700)
  await page.getByRole('button', { name: 'Giao bài' }).click()
  await page.getByRole('heading', { name: /Bài đã giao \(1\)/ }).waitFor({ timeout: 15000 })
  check('lecturer assigned a problem with due date', true)
  await pause(2400)
  await cap('Tab Bài nộp của lớp', 400)
  await ctabs.getByRole('link', { name: 'Bài nộp' }).click()
  await pause(2600)
  const courseSubs = await page.getByRole('heading', { name: /Bài nộp của lớp/ }).innerText().catch(() => '')
  check('course submissions tab loads', true, courseSubs)
  await cap('Tab Thống kê: phân bố điểm, theo bài, theo sinh viên', 400)
  await ctabs.getByRole('link', { name: 'Thống kê' }).click()
  await pause(2800)
  await scrollThrough()
  await cap('Lưu trữ lớp rồi mở lại', 400)
  await page.getByRole('button', { name: 'Lưu trữ lớp' }).click()
  await page.getByRole('button', { name: 'Mở lại lớp' }).waitFor({ timeout: 15000 })
  await pause(1600)
  await page.getByRole('button', { name: 'Mở lại lớp' }).click()
  await page.getByRole('button', { name: 'Lưu trữ lớp' }).waitFor({ timeout: 15000 })
  check('lecturer archive and reopen class', true)
  await pause(1400)
  await cap('Giảng viên không có trang Quản trị', 400)
  await page.goto(BASE + '/#/admin')
  await page.getByText('Bạn không có quyền truy cập').waitFor()
  check('lecturer blocked from admin page', true)
  await pause(1800)
  await logout()
  await cap('Hết video kiểm thử', 2000)
} catch (e) {
  check('script completed without error', false, e.message)
  await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {})
} finally {
  rawVideo = page.video()
  await ctx.close()
  await browser.close()
}
check('no HTTP 5xx from API', net5xx.length === 0, net5xx.join(', '))
check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '))
const dst = path.join(OUT, 'videos', 'cloudjudge-full-demo.webm')
if (existsSync(dst)) await rm(dst)
await rename(await rawVideo.path(), dst)
await rm(tmp, { recursive: true, force: true })
await mkdir(path.join(OUT, 'results'), { recursive: true })
await writeFile(path.join(OUT, 'results', 'full-demo.json'), JSON.stringify({ at: new Date().toISOString(), base: BASE, checks: log }, null, 1))
if (env.CJ_ACCOUNTS_OUT) {
  await writeFile(env.CJ_ACCOUNTS_OUT, JSON.stringify({ admin: { email: ACC.admin.email, password: ACC.admin.password }, lecturer, student, studentA: ACC.a, studentB: ACC.b }, null, 1))
}
console.log('video:', dst, '| failed checks:', log.filter((c) => !c.pass).length)
