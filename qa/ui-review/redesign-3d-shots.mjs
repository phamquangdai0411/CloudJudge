// Screenshots of every screen and state of the 3D redesign, run against the real app (lab API).
// Each image gets a title bar naming the screen. Steps that inject a fault in the browser
// (delay, dropped connection, 401 for session expiry, system_error) are marked "Giả lập" on the image
// and in results; everything else is real data from the backend. Submissions made here are real.
// Test accounts only: passwords are typed into masked fields and never logged.
// Env: CJ_ACCOUNTS (lab-accounts.json: admin, lecturer, student, studentA), CJ_COURSE_CODE,
//      CJ_BASE_URL (default http://127.0.0.1:5173 = vite preview of the production build, /api proxied to the lab),
//      CJ_OUT (default artifacts/ui-review/redesign-3d), CJ_RESPONSIVE=0 to skip 1280/768/390/360.
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'http://127.0.0.1:5173'
const ROOT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review/redesign-3d')
const OUT = path.join(ROOT, 'screenshots')
const ACC = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8'))
const CODE = env.CJ_COURSE_CODE
const args = ['--disable-features=Translate,PasswordLeakDetection', '--lang=vi-VN']
if (env.CJ_HOST_MAP) args.push(`--host-resolver-rules=${env.CJ_HOST_MAP}`)
if (env.CJ_SPKI) args.push(`--ignore-certificate-errors-spki-list=${env.CJ_SPKI}`)
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args })
await mkdir(OUT, { recursive: true })
await mkdir(path.join(ROOT, 'results'), { recursive: true })
const composer = await browser.newPage({ deviceScaleFactor: 1 })
const index = []
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
const roleColor = { 'Sinh viên': '#2563eb', 'Giảng viên': '#7c3aed', 'Quản trị viên': '#b45309', 'Chung': '#0f766e' }

let n = 0
/** Screenshot `page`, compose it under a title bar in a separate page and save the PNG. */
async function shot(page, { title, role, desc, full = false, device, sim = '' }) {
  n += 1
  const num = String(n).padStart(2, '0')
  await page.waitForTimeout(700)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  const raw = await page.screenshot({ fullPage: full, animations: 'disabled' })
  const width = page.viewportSize().width
  const f = width < 500 ? 14 : 20
  await composer.setViewportSize({ width, height: 400 })
  await composer.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;background:#fff;font-family:"Segoe UI",system-ui,sans-serif}
    .bar{background:#102a43;color:#fff;padding:${width < 500 ? '9px 12px' : '14px 22px'};display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
    .num{background:#facc15;color:#102a43;font-weight:800;border-radius:8px;padding:2px 9px;font-size:${f}px}
    .title{font-weight:700;font-size:${f + 2}px}
    .tag{font-size:${f - 4}px;font-weight:700;border-radius:999px;padding:2px 10px}
    .sim{background:#facc15;color:#102a43}
    .dev{font-size:${f - 5}px;opacity:.75;margin-left:auto}
    .desc{background:#dbeafe;color:#102a43;padding:${width < 500 ? '7px 12px' : '9px 22px'};font-size:${f - 4}px;line-height:1.45;border-bottom:3px solid #2563eb}
    img{display:block;width:${width}px}
  </style></head><body><div id="card">
    <div class="bar"><span class="num">${num}</span><span class="title">${esc(title)}</span><span class="tag" style="background:${roleColor[role] ?? '#334155'}">${esc(role)}</span>${sim ? '<span class="tag sim">Giả lập</span>' : ''}<span class="dev">${esc(device)}</span></div>
    <div class="desc">${esc(desc)}${sim ? ` <b>Giả lập:</b> ${esc(sim)}` : ''}</div>
    <img src="data:image/png;base64,${raw.toString('base64')}">
  </div></body></html>`)
  await composer.locator('img').evaluate((img) => (img.complete ? null : new Promise((r) => (img.onload = r))))
  const slug = title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)
  const file = `${num}-${slug}-${width}.png`
  await composer.locator('#card').screenshot({ path: path.join(OUT, file) })
  index.push({ file, title, role, device, desc, simulated: sim || null, horizontalOverflowPx: Math.max(0, overflow) })
  console.log(`${num} ${title} [${device}]${sim ? ' (giả lập)' : ''}${overflow > 1 ? ' OVERFLOW ' + overflow : ''}`)
}

const nav = (page) => page.getByRole('navigation', { name: 'Điều hướng chính' })
async function login(page, who) {
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(who.password)
  await page.locator('form button[type=submit]').first().click()
  await nav(page).waitFor({ timeout: 20000 })
}
async function logout(page) {
  await page.getByRole('button', { name: /Tài khoản/ }).click()
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor({ timeout: 15000 })
}
const PENDING = 'Bài đang trong hàng đợi hoặc đang chấm'
/** Submit through the real UI. With `onPending`, call it while the verdict is still queued/running. */
async function submit(page, language, source, { mobile = false, onPending } = {}) {
  if (mobile) await page.getByRole('tab', { name: 'Mã nguồn' }).click()
  await page.getByLabel('Ngôn ngữ').selectOption(language)
  await page.getByLabel('Trình soạn thảo mã nguồn').fill(source)
  const before = (await page.getByText('Mã bài nộp:', { exact: false }).innerText().catch(() => '')).trim()
  await page.getByRole('button', { name: 'Nộp bài' }).click()
  await page.waitForFunction((prev) => {
    const el = [...document.querySelectorAll('p')].find((x) => x.textContent.includes('Mã bài nộp:'))
    return el && el.textContent.trim() !== prev
  }, before, { timeout: 20000 })
  if (onPending && (await page.getByText(PENDING, { exact: false }).isVisible())) await onPending()
  await page.getByText(PENDING, { exact: false }).waitFor({ state: 'detached', timeout: 120000 })
  await page.waitForTimeout(900)
}
/** Scroll so `locator` sits just under the sticky header (scrollIntoViewIfNeeded leaves it at the bottom edge). */
const reveal = (locator) => locator.first().evaluate((el) => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -120) })
const resultCard = (page) => reveal(page.getByRole('heading', { name: 'Kết quả chấm' }))

const PY_AC = 'a, b = map(int, input().split())\nprint(a + b)\n'
const PY_WA = 'a, b = map(int, input().split())\nprint(a - b)\n'
const C_AC = '#include <stdio.h>\nint main(void) {\n    long long a, b;\n    scanf("%lld %lld", &a, &b);\n    printf("%lld\\n", a + b);\n    return 0;\n}\n'
const CPP_CE = '#include <iostream>\nint main() {\n    long long a, b;\n    std::cin >> a >> b;\n    std::cout << a + b << "\\n" // thiếu dấu chấm phẩy\n}\n'
const PY_TLE = 'while True:\n    pass\n'
const PY_MLE = "a = []\nfor _ in range(400):\n    a.append(b'x' * (1 << 20))\nprint(len(a))\n"
const PY_RE = 'a, b = map(int, input().split())\nprint(a // 0)\n'
const PY_OLE = 'import sys\ns = "x" * 65536\nwhile True:\n    sys.stdout.write(s)\n'

// ================= Desktop 1440×900
const D = 'Máy tính 1440×900'
let page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' })
await page.goto(BASE + '/')
await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
await shot(page, { title: 'Đăng nhập', role: 'Chung', device: D, desc: 'Bầu trời nhiều lớp mây trôi, đảo 3D; form kính: email, mật khẩu (hiện/ẩn), liên kết đăng ký.' })
await page.getByLabel('Email').fill(ACC.student.email)
await page.getByLabel('Mật khẩu', { exact: true }).fill('mat-khau-sai-123')
await page.locator('form button[type=submit]').click()
await page.getByRole('alert').waitFor()
await shot(page, { title: 'Đăng nhập sai mật khẩu', role: 'Chung', device: D, desc: 'Backend trả 401: báo "Email hoặc mật khẩu không đúng" trên form, ô mật khẩu được xoá.' })
await page.getByRole('button', { name: 'Đăng ký sinh viên' }).click()
await page.getByLabel('Họ và tên').fill('Nguyễn Văn Ví Dụ')
await page.getByLabel('Email').fill('vidu@truong.edu.vn')
await page.getByLabel('Mã sinh viên (không bắt buộc)').fill('SV2026001')
await page.getByLabel('Mật khẩu', { exact: true }).fill('mat-khau-vi-du')
await shot(page, { title: 'Đăng ký sinh viên', role: 'Chung', device: D, desc: 'Form đăng ký (họ tên, email, mã SV tuỳ chọn, mật khẩu ≥ 8 ký tự). Chỉ điền mẫu, không bấm Đăng ký.' })
await page.getByLabel('Email').fill(ACC.student.email)
await page.getByLabel('Mã sinh viên (không bắt buộc)').fill('')
await page.getByRole('button', { name: 'Đăng ký', exact: true }).click()
await page.getByRole('alert').waitFor()
await shot(page, { title: 'Đăng ký: email đã tồn tại', role: 'Chung', device: D, desc: 'Đăng ký bằng email đã có: backend trả 409, form báo "Email hoặc mã sinh viên đã được sử dụng." Không tạo tài khoản.' })
await page.getByRole('button', { name: 'Đăng nhập' }).last().click()
await page.getByLabel('Email').fill('')

// ---- Student
await login(page, ACC.student)
await page.locator('table a:visible').first().waitFor()
await shot(page, { title: 'Danh sách bài tập', role: 'Sinh viên', device: D, full: true, desc: 'Hero "Chinh phục từng dòng code"; bảng lấy từ API: độ khó, ngôn ngữ, giới hạn thời gian/bộ nhớ; tìm theo tên, lọc độ khó, phân trang.' })
await page.getByRole('group', { name: 'Lọc theo độ khó' }).getByRole('button', { name: 'Dễ' }).click()
await page.waitForTimeout(800)
await shot(page, { title: 'Lọc độ khó: Dễ', role: 'Sinh viên', device: D, desc: 'Chọn bộ lọc "Dễ" (nút được tô gradient, aria-pressed); danh sách lấy lại từ API.' })
await page.getByRole('group', { name: 'Lọc theo độ khó' }).getByRole('button', { name: 'Tất cả' }).click()
await page.getByLabel('Tìm bài tập theo tên').fill('khong-co-bai-nay')
await page.getByText('Xoá bộ lọc').first().waitFor()
await shot(page, { title: 'Tìm kiếm không có kết quả', role: 'Sinh viên', device: D, desc: 'Trạng thái rỗng: đám mây buồn, nút "Xoá bộ lọc".' })
await page.getByLabel('Tìm bài tập theo tên').fill('')
await page.route('**/api/v1/problems?**', async (r) => { await new Promise((ok) => setTimeout(ok, 4000)); await r.continue() })
await nav(page).getByRole('link', { name: 'Lịch sử' }).click()
await page.getByRole('heading', { name: 'Bài nộp của tôi' }).waitFor()
await nav(page).getByRole('link', { name: 'Bài tập' }).click()
await page.getByRole('status', { name: 'Đang tải danh sách bài tập' }).waitFor()
await shot(page, { title: 'Đang tải danh sách', role: 'Sinh viên', device: D, sim: 'Playwright giữ yêu cầu /problems 4 giây.', desc: 'Khung xương (skeleton) lấp lánh trong lúc chờ API.' })
await page.locator('table a:visible').first().waitFor()
await page.unrouteAll({ behavior: 'wait' })
await page.route('**/api/v1/problems?**', (r) => r.abort('connectionrefused'))
await page.getByLabel('Tìm bài tập theo tên').fill('tong')
await page.getByRole('button', { name: 'Thử lại' }).waitFor()
await shot(page, { title: 'Lỗi kết nối + Thử lại', role: 'Sinh viên', device: D, sim: 'Playwright chặn kết nối tới /problems.', desc: 'Không gọi được API: thông báo lỗi tiếng Việt và nút "Thử lại".' })
await page.unrouteAll({ behavior: 'ignoreErrors' })
await page.getByRole('button', { name: 'Thử lại' }).click()
await page.getByLabel('Tìm bài tập theo tên').fill('')
await page.locator('table a:visible').first().waitFor()

await page.goto(BASE + '/#/problems/khong-ton-tai')
await page.getByText('Không tìm thấy bài tập').first().waitFor()
await shot(page, { title: 'Bài tập không tồn tại', role: 'Sinh viên', device: D, desc: 'Mở đường dẫn bài không có: backend trả 404, giao diện báo "Không tìm thấy bài tập".' })
await page.goto(BASE + '/#/problems/sample-sum')
await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
await shot(page, { title: 'Trang làm bài', role: 'Sinh viên', device: D, full: true, desc: 'Trái: đề bài Markdown an toàn, giới hạn, test mẫu có nút Chép. Phải: chọn C/C++/Python, trình soạn thảo tối màu, nút "Nộp bài".' })
await submit(page, 'python', PY_AC, { onPending: () => shot(page, { title: 'Đang chấm', role: 'Sinh viên', device: D, desc: 'Ngay sau khi nộp: đám mây với ba chấm chạy, "Bài đang trong hàng đợi hoặc đang chấm"; nút nộp bị khoá, kết quả tự cập nhật (polling).' }) })
await resultCard(page)
await shot(page, { title: 'Kết quả: Đúng (AC)', role: 'Sinh viên', device: D, desc: 'Python đúng: huy chương bật lên kèm tia lấp lánh ngắn, 100 điểm, số test đạt, thời gian, bộ nhớ.' })
await submit(page, 'c', C_AC)
await resultCard(page)
await shot(page, { title: 'Kết quả: Đúng (AC) bằng C', role: 'Sinh viên', device: D, desc: 'Cùng bài, nộp bằng ngôn ngữ C (gcc).' })
await submit(page, 'python', PY_WA)
await resultCard(page)
await shot(page, { title: 'Kết quả: Sai đáp án (WA)', role: 'Sinh viên', device: D, desc: 'In a - b thay vì a + b: "Sai đáp án", 0 điểm; bảng từng test không lộ input/output của test ẩn.' })
await submit(page, 'cpp', CPP_CE)
await resultCard(page)
await shot(page, { title: 'Kết quả: Lỗi biên dịch (CE)', role: 'Sinh viên', device: D, desc: 'C++ thiếu dấu chấm phẩy: thông báo trình biên dịch hiện dạng văn bản thuần trong khung tối; thời gian/bộ nhớ "—".' })
for (const [code, src, name, text] of [
  ['TLE', PY_TLE, 'Quá thời gian', 'Vòng lặp vô hạn: sandbox dừng khi hết giới hạn thời gian.'],
  ['MLE', PY_MLE, 'Quá bộ nhớ', 'Cấp phát ~400 MiB với giới hạn 256 MiB: Worker xác định qua max RSS.'],
  ['RE', PY_RE, 'Lỗi chạy', 'Chia cho 0: chương trình thoát lỗi.'],
  ['OLE', PY_OLE, 'Quá đầu ra', 'In liên tục: vượt giới hạn kích thước output.'],
]) {
  await submit(page, 'python', src)
  await resultCard(page)
  await shot(page, { title: `Kết quả: ${name} (${code})`, role: 'Sinh viên', device: D, desc: `${text} Bài nộp thật, verdict do Worker trả về.` })
}
// system_error cannot be produced without breaking the grader: rewrite only the status field of the real response.
await page.route('**/api/v1/submissions/*', async (r) => {
  if (r.request().method() !== 'GET') return r.continue()
  const res = await r.fetch()
  const body = await res.json()
  await r.fulfill({ response: res, json: { ...body, status: 'system_error', score: null, passedCount: null, maxTimeMs: null, maxMemoryKb: null, testResults: [] } })
})
await nav(page).getByRole('link', { name: 'Lịch sử' }).click()
await page.locator('table a:visible').first().waitFor()
await page.locator('table a:visible').first().click()
await page.getByText('Hệ thống chấm gặp lỗi').waitFor()
await resultCard(page)
await shot(page, { title: 'Kết quả: Lỗi hệ thống', role: 'Sinh viên', device: D, sim: 'Playwright đổi trường status của phản hồi thật thành system_error.', desc: 'Trạng thái lỗi hệ thống chấm: tông xám, giá trị thiếu hiện "—".' })
await page.unrouteAll({ behavior: 'ignoreErrors' })
await page.goto(BASE + '/#/history')
await page.locator('table a:visible').first().waitFor()
await page.evaluate(() => window.scrollTo(0, 0))
await shot(page, { title: 'Lịch sử bài nộp', role: 'Sinh viên', device: D, desc: 'Bài nộp của chính mình, mới nhất ở trên: đủ các kết quả AC/WA/CE/TLE/MLE/RE/OLE vừa nộp, điểm, test đạt, thời điểm.' })
await page.locator('table a:visible').nth(4).click()
await page.getByRole('heading', { name: 'Kết quả chấm' }).waitFor()
await page.getByText('Mã bài nộp:', { exact: false }).last().scrollIntoViewIfNeeded()
await page.evaluate(() => window.scrollBy(0, -260))
await shot(page, { title: 'Chi tiết bài nộp', role: 'Sinh viên', device: D, desc: 'Chọn một dòng: thẻ "Chi tiết bài nộp" với kết quả từng test và nút "Mở lại bài tập".' })
await page.evaluate(() => window.scrollTo(0, 0))
await page.getByRole('button', { name: /Tài khoản/ }).click()
await page.getByRole('button', { name: 'Đăng xuất' }).waitFor()
await shot(page, { title: 'Menu tài khoản', role: 'Sinh viên', device: D, desc: 'Menu kính: họ tên, email, vai trò, "Đăng xuất". Esc đóng menu và trả focus về nút.' })
await page.keyboard.press('Escape')
await nav(page).getByRole('link', { name: 'Lớp của tôi' }).click()
await page.getByRole('link', { name: new RegExp(CODE) }).waitFor()
await shot(page, { title: 'Lớp của tôi', role: 'Sinh viên', device: D, desc: 'Thẻ lớp: giảng viên, số bài đang mở, hạn gần nhất, nút "Mở lớp".' })
await page.getByRole('link', { name: new RegExp(CODE) }).click()
await page.getByRole('heading', { name: new RegExp(CODE), level: 1 }).waitFor()
await shot(page, { title: 'Chi tiết lớp (sinh viên)', role: 'Sinh viên', device: D, full: true, desc: 'Bài được giao với trạng thái Đang mở / Chưa mở / Đã hết hạn, hạn nộp, điểm cao nhất, số lần nộp; quy định lớp.' })
await page.getByRole('link', { name: 'Làm bài Tổng hai số' }).click()
await page.getByText('Đang làm cho lớp', { exact: false }).waitFor()
await shot(page, { title: 'Làm bài trong lớp', role: 'Sinh viên', device: D, desc: 'Dải xanh "Đang làm cho lớp …" kèm hạn nộp; bài nộp từ đây gửi kèm mã lớp.' })
await page.goto(BASE + '/#/admin')
await page.getByText('Bạn không có quyền truy cập').waitFor()
await shot(page, { title: 'Không có quyền truy cập', role: 'Sinh viên', device: D, desc: 'Sinh viên gõ thẳng #/admin: thẻ khiên 3D, "Bạn không có quyền truy cập", nút về trang bài tập.' })
const otherId = await page.evaluate(async (a) => {
  const r = await fetch('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) })
  const t = (await r.json()).accessToken
  const s = await fetch('/api/v1/submissions?page=1&pageSize=1', { headers: { authorization: 'Bearer ' + t } })
  return (await s.json()).data?.[0]?.id ?? null
}, { email: ACC.studentA.email, password: ACC.studentA.password }).catch(() => null)
await page.close()
page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' })
if (otherId) {
  await page.goto(BASE + `/#/history/${otherId}`)
  await login(page, ACC.student)
  await page.getByText('Không tìm thấy bài nộp').first().waitFor({ timeout: 15000 })
  await reveal(page.getByText('Không tìm thấy bài nộp'))
  await shot(page, { title: 'Bài nộp của người khác', role: 'Sinh viên', device: D, desc: 'Mở đường dẫn bài nộp của tài khoản khác: backend trả 404 (không lộ tồn tại), giao diện báo không tìm thấy.' })
} else {
  await page.goto(BASE + '/')
  await login(page, ACC.student)
}
// Session expiry, shortened: from this point every API call (refresh included) answers 401, as the backend
// does once the JWT and refresh cookie have expired. The production TTL is not changed.
await page.goto(BASE + '/#/problems/sample-sum')
await page.getByLabel('Trình soạn thảo mã nguồn').fill('print("ban nhap chua nop")')
await page.route('**/api/v1/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Token hết hạn', requestId: 'qa' } }) }))
await nav(page).getByRole('link', { name: 'Lịch sử' }).click()
await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor({ timeout: 20000 })
await shot(page, { title: 'Phiên đăng nhập hết hạn', role: 'Sinh viên', device: D, sim: 'Playwright trả 401 cho mọi API (gồm làm mới phiên) thay vì chờ hết TTL thật.', desc: 'Về form đăng nhập với thông báo "Phiên đã hết hạn. Vui lòng đăng nhập lại."' })
await page.unrouteAll({ behavior: 'ignoreErrors' })
await login(page, ACC.student)
await page.goto(BASE + '/#/problems/sample-sum')
const kept = await page.getByLabel('Trình soạn thảo mã nguồn').inputValue()
console.log('draft kept after re-login:', kept === 'print("ban nhap chua nop")')
index.push({ check: 'draft kept after session expiry and re-login', pass: kept === 'print("ban nhap chua nop")' })
await logout(page)

// ---- Lecturer
await login(page, ACC.lecturer)
await nav(page).getByRole('link', { name: 'Lớp học' }).click()
await page.getByRole('link', { name: new RegExp(CODE) }).waitFor()
await shot(page, { title: 'Lớp học (giảng viên)', role: 'Giảng viên', device: D, full: true, desc: 'Form "Tạo lớp mới" và danh sách lớp phụ trách (số sinh viên, số bài).' })
await page.getByRole('link', { name: new RegExp(CODE) }).click()
const tabs = page.getByRole('navigation', { name: 'Quản lý lớp' })
await page.getByRole('heading', { name: /Sinh viên trong lớp \(\d+\)/ }).waitFor()
await shot(page, { title: 'Lớp – Sinh viên', role: 'Giảng viên', device: D, full: true, desc: 'Thêm sinh viên bằng email/mã SV (dán CSV được); lưới sinh viên có avatar và nút xoá có xác nhận.' })
await page.getByRole('button', { name: 'Lưu trữ lớp' }).click()
await page.getByRole('dialog').waitFor()
await shot(page, { title: 'Hộp thoại lưu trữ lớp', role: 'Giảng viên', device: D, desc: 'Lưu trữ cần xác nhận: hộp thoại giữ focus bên trong, Esc để huỷ. (Ảnh này bấm Esc, không lưu trữ.)' })
await page.keyboard.press('Escape')
await page.getByRole('dialog').waitFor({ state: 'detached' })
await tabs.getByRole('link', { name: 'Bài được giao' }).click()
await page.getByRole('heading', { name: /Bài đã giao \(\d+\)/ }).waitFor()
await shot(page, { title: 'Lớp – Bài được giao', role: 'Giảng viên', device: D, full: true, desc: 'Giao bài, đặt "Mở từ" và "Hạn nộp"; bảng bài đã giao, nút "Gỡ" có xác nhận.' })
await tabs.getByRole('link', { name: 'Bài nộp' }).click()
await page.getByRole('heading', { name: /Bài nộp của lớp \(\d+\)/ }).waitFor()
await shot(page, { title: 'Lớp – Bài nộp', role: 'Giảng viên', device: D, full: true, desc: 'Bài nộp của sinh viên trong lớp: sinh viên, bài, kết quả, điểm, thời gian, lúc nộp; phân trang.' })
await tabs.getByRole('link', { name: 'Thống kê' }).click()
await page.getByRole('heading', { name: 'Theo bài' }).waitFor()
await shot(page, { title: 'Lớp – Thống kê', role: 'Giảng viên', device: D, full: true, desc: 'Thẻ số liệu, phân bố điểm (thanh gradient), thống kê theo bài và theo sinh viên — số liệu thật từ API.' })
await page.goto(BASE + '/#/admin')
await page.getByText('Bạn không có quyền truy cập').waitFor()
await shot(page, { title: 'Giảng viên vào trang Quản trị', role: 'Giảng viên', device: D, desc: 'Menu không có mục Quản trị; gõ thẳng #/admin cũng bị chặn.' })
await logout(page)

// ---- Admin
await login(page, ACC.admin)
await nav(page).getByRole('link', { name: 'Quản trị' }).click()
await page.getByText('Bài nộp theo cửa sổ thời gian').waitFor()
await shot(page, { title: 'Quản trị – Hệ thống', role: 'Quản trị viên', device: D, full: true, desc: 'Bài nộp và thời gian chờ/chấm 1 giờ, 24 giờ; kết quả 24 giờ; outbox; người dùng theo vai trò.' })
const atabs = page.getByRole('navigation', { name: 'Quản trị hệ thống' })
await atabs.getByRole('link', { name: 'Hàng đợi' }).click()
await page.getByText('Đang chờ (pending)').waitFor()
await shot(page, { title: 'Quản trị – Hàng đợi', role: 'Quản trị viên', device: D, desc: 'Độ dài các hàng đợi Redis và job mỗi Worker đang giữ.' })
await atabs.getByRole('link', { name: 'Worker' }).click()
await page.waitForTimeout(1200)
await shot(page, { title: 'Quản trị – Worker', role: 'Quản trị viên', device: D, desc: 'Worker chấm bài: nhịp tim, job đang giữ, số bài chấm 24 giờ, thời gian chấm trung bình.' })
await atabs.getByRole('link', { name: 'Chấm lại & job lỗi' }).click()
await page.getByLabel('Mã bài nộp (UUID)').waitFor()
await page.waitForTimeout(800)
await shot(page, { title: 'Quản trị – Chấm lại & job lỗi', role: 'Quản trị viên', device: D, desc: 'Chấm lại theo mã bài nộp; danh sách job lỗi và nút đưa lại vào hàng đợi.' })
await atabs.getByRole('link', { name: 'Người dùng' }).click()
await page.getByLabel('Tìm người dùng').waitFor()
await page.locator('table').waitFor()
await shot(page, { title: 'Quản trị – Người dùng', role: 'Quản trị viên', device: D, full: true, desc: 'Tìm, lọc vai trò, đổi vai trò, khoá/mở khoá tài khoản.' })
await logout(page)
await page.close()

// ================= Other widths. 390/360 are Chrome mobile emulation, not a real phone.
if (env.CJ_RESPONSIVE !== '0') {
  for (const [w, h, label, mobile] of [[1280, 800, 'Máy tính 1280×800', false], [768, 1024, 'Máy tính bảng 768×1024 (mô phỏng)', true], [390, 844, 'Điện thoại 390×844 (mô phỏng)', true], [360, 780, 'Điện thoại 360×780 (mô phỏng)', true]]) {
    const p = await browser.newPage({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, locale: 'vi-VN' })
    await p.goto(BASE + '/')
    await p.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
    if (w <= 390) await shot(p, { title: 'Đăng nhập', role: 'Chung', device: label, desc: 'Form một cột, ẩn tranh minh hoạ lớn.' })
    await login(p, ACC.student)
    await p.locator('table a:visible, ul a:visible').first().waitFor()
    await shot(p, { title: 'Danh sách bài tập', role: 'Sinh viên', device: label, desc: w < 640 ? 'Bài tập dạng thẻ; điều hướng thành thanh dưới đáy.' : w < 1024 ? 'Bài tập dạng thẻ; menu đầu trang chỉ còn biểu tượng (có tooltip).' : 'Bảng đầy đủ.' })
    await p.goto(BASE + '/#/problems/sample-sum')
    await p.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
    if (w < 1024) {
      await submit(p, 'python', PY_AC, { mobile: true })
      await reveal(p.getByRole('heading', { name: 'Kết quả chấm' }))
      await shot(p, { title: 'Làm bài – tab Kết quả', role: 'Sinh viên', device: label, desc: 'Trang làm bài chia tab Đề bài / Mã nguồn / Kết quả; mã soạn giữ nguyên khi đổi tab.' })
    } else {
      await shot(p, { title: 'Trang làm bài', role: 'Sinh viên', device: label, desc: 'Hai cột đề bài / trình soạn thảo.' })
    }
    await p.goto(BASE + '/#/history')
    await p.locator('table a:visible, ul a:visible').first().waitFor()
    await reveal(p.getByRole('heading', { name: 'Bài nộp của tôi' }))
    await shot(p, { title: 'Lịch sử bài nộp', role: 'Sinh viên', device: label, desc: w < 1024 ? 'Lịch sử dạng thẻ (dưới 1024px).' : 'Bảng lịch sử.' })
    await p.goto(BASE + '/#/courses')
    await p.getByRole('link', { name: new RegExp(CODE) }).click()
    await p.getByRole('heading', { name: new RegExp(CODE), level: 1 }).waitFor()
    await reveal(p.getByRole('heading', { name: 'Bài được giao' }))
    await shot(p, { title: 'Chi tiết lớp (sinh viên)', role: 'Sinh viên', device: label, desc: 'Bài được giao dạng thẻ.' })
    await logout(p)
    await login(p, ACC.lecturer)
    await p.goto(BASE + '/#/teach')
    await p.getByRole('link', { name: new RegExp(CODE) }).click()
    await p.getByRole('heading', { name: /Sinh viên trong lớp \(\d+\)/ }).waitFor()
    await shot(p, { title: 'Lớp – Sinh viên', role: 'Giảng viên', device: label, desc: 'Quản lý lớp.' })
    await p.getByRole('navigation', { name: 'Quản lý lớp' }).getByRole('link', { name: 'Bài nộp' }).click()
    await p.getByRole('heading', { name: /Bài nộp của lớp \(\d+\)/ }).waitFor()
    await reveal(p.getByRole('heading', { name: /Bài nộp của lớp/ }))
    await shot(p, { title: 'Lớp – Bài nộp', role: 'Giảng viên', device: label, desc: 'Bảng rộng cuộn ngang bên trong thẻ, trang không bị tràn.' })
    await logout(p)
    await login(p, ACC.admin)
    await p.goto(BASE + '/#/admin/users')
    await p.getByLabel('Tìm người dùng').waitFor()
    await reveal(p.getByLabel('Tìm người dùng'))
    await shot(p, { title: 'Quản trị – Người dùng', role: 'Quản trị viên', device: label, desc: 'Bảng người dùng.' })
    await logout(p)
    await p.close()
  }
}

await composer.close()
await browser.close()
await writeFile(path.join(ROOT, 'results', 'screenshots.json'), JSON.stringify({ base: BASE, takenAt: new Date().toISOString(), shots: index }, null, 1))
const over = index.filter((s) => s.horizontalOverflowPx > 1)
console.log(`${index.filter((s) => s.file).length} ảnh → ${OUT}; tràn ngang: ${over.length ? over.map((s) => s.file).join(', ') : 'không'}`)
