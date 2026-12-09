// Screenshot of every screen of the real running app, each with a title bar saying which screen it is.
// Test accounts only; passwords are typed into masked fields and never logged. Submissions made here are real.
// Env: CJ_ACCOUNTS (lab-accounts.json: admin, lecturer, student, studentA), CJ_COURSE_CODE, CJ_OUT, CJ_SPKI.
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'https://cloudjudge.local:18443'
const OUT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review/annotated/screenshots')
const ACC = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8'))
const CODE = env.CJ_COURSE_CODE
const args = [`--host-resolver-rules=${env.CJ_HOST_MAP ?? 'MAP cloudjudge.local 127.0.0.1'}`, '--disable-features=Translate,PasswordLeakDetection', '--lang=vi-VN']
if (env.CJ_SPKI) args.push(`--ignore-certificate-errors-spki-list=${env.CJ_SPKI}`)
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args })
await mkdir(OUT, { recursive: true })
const composer = await browser.newPage({ deviceScaleFactor: 1 })
const index = []
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
const roleColor = { 'Sinh viên': '#2563eb', 'Giảng viên': '#7c3aed', 'Quản trị viên': '#b45309', 'Chung': '#0f766e' }

let n = 0
/** Screenshot `page`, then render it under a title bar (in a separate page) and save the composed PNG. */
async function shot(page, { title, role, desc, full = true, device }) {
  n += 1
  const num = String(n).padStart(2, '0')
  await page.waitForTimeout(500)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  const raw = await page.screenshot({ fullPage: full, animations: 'disabled' })
  const width = page.viewportSize().width
  const barFont = width < 500 ? 15 : 20
  await composer.setViewportSize({ width, height: 400 })
  await composer.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;background:#fff;font-family:"Segoe UI",system-ui,sans-serif}
    .bar{background:#102a43;color:#fff;padding:${width < 500 ? '10px 12px' : '14px 22px'};display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
    .num{background:#facc15;color:#102a43;font-weight:800;border-radius:8px;padding:2px 9px;font-size:${barFont}px}
    .title{font-weight:700;font-size:${barFont + 2}px}
    .role{font-size:${barFont - 4}px;font-weight:700;border-radius:999px;padding:2px 10px;background:${roleColor[role] ?? '#334155'}}
    .dev{font-size:${barFont - 5}px;opacity:.75;margin-left:auto}
    .desc{background:#dbeafe;color:#102a43;padding:${width < 500 ? '7px 12px' : '9px 22px'};font-size:${barFont - 4}px;line-height:1.45;border-bottom:3px solid #2563eb}
    img{display:block;width:${width}px}
  </style></head><body><div id="card">
    <div class="bar"><span class="num">${num}</span><span class="title">${esc(title)}</span><span class="role">${esc(role)}</span><span class="dev">${esc(device)}</span></div>
    <div class="desc">${esc(desc)}</div>
    <img src="data:image/png;base64,${raw.toString('base64')}">
  </div></body></html>`)
  await composer.locator('img').evaluate((img) => (img.complete ? null : new Promise((r) => (img.onload = r))))
  const slug = title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)
  const file = `${num}-${slug}${width < 500 ? '-dien-thoai' : ''}.png`
  await composer.locator('#card').screenshot({ path: path.join(OUT, file) })
  index.push({ file, title, role, device, desc, horizontalOverflowPx: Math.max(0, overflow) })
  console.log(`${num} ${title} [${device}]${overflow > 1 ? ' OVERFLOW ' + overflow : ''}`)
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
async function submit(page, language, source, mobile = false) {
  if (mobile) await page.getByRole('tab', { name: 'Mã nguồn' }).click()
  await page.getByLabel('Ngôn ngữ').selectOption(language)
  await page.getByLabel('Trình soạn thảo mã nguồn').fill(source)
  const before = (await page.getByText('Mã bài nộp:', { exact: false }).innerText().catch(() => '')).trim()
  await page.getByRole('button', { name: 'Nộp bài' }).click()
  await page.waitForFunction((prev) => {
    const el = [...document.querySelectorAll('p')].find((x) => x.textContent.includes('Mã bài nộp:'))
    return el && el.textContent.trim() !== prev
  }, before, { timeout: 20000 })
  await page.getByText('Bài đang trong hàng đợi hoặc đang chấm', { exact: false }).waitFor({ state: 'detached', timeout: 120000 })
  await page.waitForTimeout(600)
}
const PY_AC = 'a, b = map(int, input().split())\nprint(a + b)\n'
const PY_WA = 'a, b = map(int, input().split())\nprint(a - b)\n'
const CPP_CE = '#include <iostream>\nint main() {\n    long long a, b;\n    std::cin >> a >> b;\n    std::cout << a + b << "\\n" // thiếu dấu chấm phẩy\n}\n'

// ================= Desktop 1440×900
const D = 'Máy tính 1440×900'
let page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' })
await page.goto(BASE + '/')
await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
await shot(page, { title: 'Đăng nhập', role: 'Chung', device: D, full: false, desc: 'Trang đầu tiên: nhập email và mật khẩu (có nút hiện/ẩn mật khẩu). Có liên kết "Đăng ký sinh viên".' })
await page.getByLabel('Email').fill(ACC.student.email)
await page.getByLabel('Mật khẩu', { exact: true }).fill('mat-khau-sai-123')
await page.locator('form button[type=submit]').click()
await page.getByRole('alert').waitFor()
await shot(page, { title: 'Đăng nhập sai mật khẩu', role: 'Chung', device: D, full: false, desc: 'Báo lỗi ngay trên form "Email hoặc mật khẩu không đúng"; ô mật khẩu được xoá trắng.' })
await page.getByRole('button', { name: 'Đăng ký sinh viên' }).click()
await page.getByLabel('Họ và tên').fill('Nguyễn Văn Ví Dụ')
await page.getByLabel('Email').fill('vidu@truong.edu.vn')
await page.getByLabel('Mã sinh viên (không bắt buộc)').fill('SV2026001')
await page.getByLabel('Mật khẩu', { exact: true }).fill('mat-khau-vi-du')
await shot(page, { title: 'Đăng ký sinh viên', role: 'Chung', device: D, full: false, desc: 'Sinh viên tự tạo tài khoản: họ tên, email, mã sinh viên (tuỳ chọn), mật khẩu tối thiểu 8 ký tự. (Ảnh này chỉ điền mẫu, không bấm Đăng ký.)' })
await page.getByRole('button', { name: 'Đăng nhập' }).last().click()
await page.getByLabel('Email').fill('')
await login(page, ACC.student)
await page.locator('table a:visible').first().waitFor()
await shot(page, { title: 'Danh sách bài tập', role: 'Sinh viên', device: D, desc: 'Banner + bảng bài tập lấy từ API: độ khó, ngôn ngữ, giới hạn thời gian/bộ nhớ. Tìm theo tên, lọc độ khó, phân trang 20 bài/trang.' })
await page.getByLabel('Tìm bài tập theo tên').fill('khong-co-bai-nay')
await page.getByText('Xoá bộ lọc').first().waitFor()
await shot(page, { title: 'Tìm kiếm không có kết quả', role: 'Sinh viên', device: D, full: false, desc: 'Trạng thái rỗng khi tìm/lọc không ra bài nào, có nút "Xoá bộ lọc".' })
await page.goto(BASE + '/#/problems/sample-sum')
await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
await shot(page, { title: 'Trang làm bài', role: 'Sinh viên', device: D, desc: 'Trái: đề bài (Markdown an toàn), giới hạn, test mẫu có nút Chép. Phải: chọn ngôn ngữ, trình soạn thảo có số dòng và tô màu cú pháp, nút "Nộp bài".' })
await submit(page, 'python', PY_AC)
await shot(page, { title: 'Kết quả chấm: Đúng (AC)', role: 'Sinh viên', device: D, desc: 'Bài Python đúng: huy hiệu "Đúng", điểm, số test đạt, thời gian, bộ nhớ và kết quả từng test.' })
await submit(page, 'python', PY_WA)
await shot(page, { title: 'Kết quả chấm: Sai đáp án (WA)', role: 'Sinh viên', device: D, desc: 'Bài in a - b thay vì a + b: "Sai đáp án", 0 điểm, từng test báo sai.' })
await submit(page, 'cpp', CPP_CE)
await shot(page, { title: 'Kết quả chấm: Lỗi biên dịch (CE)', role: 'Sinh viên', device: D, desc: 'C++ thiếu dấu chấm phẩy: "Lỗi biên dịch", hiện thông báo của trình biên dịch dạng văn bản; thời gian/bộ nhớ hiện "—".' })
await nav(page).getByRole('link', { name: 'Lịch sử' }).click()
await page.getByRole('heading', { name: 'Bài nộp của tôi' }).waitFor()
await page.locator('table a:visible').first().waitFor()
await shot(page, { title: 'Lịch sử bài nộp', role: 'Sinh viên', device: D, desc: 'Tất cả bài nộp của chính mình, mới nhất ở trên: bài, ngôn ngữ, kết quả, điểm, số test đạt, thời điểm nộp; có phân trang.' })
await page.locator('table a:visible').nth(1).click()
await page.getByText('Mã bài nộp:', { exact: false }).last().waitFor()
await page.waitForTimeout(800)
await shot(page, { title: 'Chi tiết bài nộp', role: 'Sinh viên', device: D, desc: 'Bấm một dòng trong lịch sử để xem chi tiết kết quả ngay bên dưới, có nút "Mở lại bài tập".' })
await page.evaluate(() => window.scrollTo(0, 0))
await page.getByRole('button', { name: /Tài khoản/ }).click()
await page.getByRole('button', { name: 'Đăng xuất' }).waitFor()
await shot(page, { title: 'Menu tài khoản', role: 'Sinh viên', device: D, full: false, desc: 'Bấm vào tên ở góc phải: hiện họ tên, email và nút "Đăng xuất".' })
await page.keyboard.press('Escape')
await nav(page).getByRole('link', { name: 'Lớp của tôi' }).click()
await page.getByRole('heading', { name: 'Lớp của tôi', level: 1 }).waitFor()
await page.getByRole('link', { name: new RegExp(CODE) }).waitFor()
await shot(page, { title: 'Lớp của tôi', role: 'Sinh viên', device: D, full: false, desc: 'Các lớp sinh viên được giảng viên thêm vào: giảng viên phụ trách, số bài đang mở, hạn nộp gần nhất.' })
await page.getByRole('link', { name: new RegExp(CODE) }).click()
await page.getByRole('heading', { name: new RegExp(CODE), level: 1 }).waitFor()
await shot(page, { title: 'Chi tiết lớp (sinh viên)', role: 'Sinh viên', device: D, full: false, desc: 'Bài được giao: trạng thái Đang mở / Chưa mở / Đã hết hạn, hạn nộp, điểm cao nhất và số lần nộp của mình. Nút "Làm bài" chỉ có ở bài đang mở.' })
await page.getByRole('link', { name: 'Làm bài Tổng hai số' }).click()
await page.getByText('Đang làm cho lớp', { exact: false }).waitFor()
await shot(page, { title: 'Làm bài trong lớp', role: 'Sinh viên', device: D, full: false, desc: 'Mở bài từ lớp: dải "Đang làm cho lớp …" kèm hạn nộp; bài nộp từ đây gửi kèm mã lớp nên được tính cho lớp.' })
await page.goto(BASE + '/#/admin')
await page.getByText('Bạn không có quyền truy cập').waitFor()
await shot(page, { title: 'Không có quyền truy cập', role: 'Sinh viên', device: D, full: false, desc: 'Sinh viên gõ thẳng địa chỉ trang Quản trị (#/admin): bị chặn, báo "Bạn không có quyền truy cập".' })
const otherId = await page.evaluate(async (a) => {
  const r = await fetch('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) })
  const t = (await r.json()).accessToken
  const s = await fetch('/api/v1/submissions?page=1&pageSize=1', { headers: { authorization: 'Bearer ' + t } })
  return (await s.json()).data?.[0]?.id ?? null
}, { email: ACC.studentA.email, password: ACC.studentA.password }).catch(() => null)
await page.close()
// The fetch above logged in another account in this context; use a fresh context for the rest.
if (otherId) {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' })
  await page.goto(BASE + `/#/history/${otherId}`)
  await login(page, ACC.student)
  await page.getByText('Không tìm thấy dữ liệu hoặc bạn không có quyền truy cập', { exact: false }).first().waitFor({ timeout: 15000 })
  await shot(page, { title: 'Bài nộp của người khác', role: 'Sinh viên', device: D, full: false, desc: 'Mở đường dẫn bài nộp của tài khoản khác: server trả 404, giao diện báo không tìm thấy hoặc không có quyền.' })
  await logout(page)
} else {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' })
  await page.goto(BASE + '/')
}

// ---- Lecturer
await login(page, ACC.lecturer)
await nav(page).getByRole('link', { name: 'Lớp học' }).click()
await page.getByRole('heading', { name: 'Lớp học', level: 1 }).waitFor()
await page.getByRole('link', { name: new RegExp(CODE) }).waitFor()
await shot(page, { title: 'Lớp học (giảng viên)', role: 'Giảng viên', device: D, desc: 'Form "Tạo lớp mới" (mã lớp, tên, mô tả) và danh sách lớp do giảng viên phụ trách.' })
await page.getByRole('link', { name: new RegExp(CODE) }).click()
const tabs = page.getByRole('navigation', { name: 'Quản lý lớp' })
await page.getByRole('textbox', { name: 'Danh sách sinh viên' }).waitFor()
await page.getByRole('heading', { name: /Sinh viên trong lớp \(\d+\)/ }).waitFor()
await shot(page, { title: 'Lớp – tab Sinh viên', role: 'Giảng viên', device: D, desc: 'Thêm sinh viên bằng email hoặc mã SV (dán được cả file CSV); danh sách sinh viên trong lớp, có nút xoá. Nút "Lưu trữ lớp" ở góc phải.' })
await tabs.getByRole('link', { name: 'Bài được giao' }).click()
await page.getByRole('heading', { name: /Bài đã giao \(\d+\)/ }).waitFor()
await shot(page, { title: 'Lớp – tab Bài được giao', role: 'Giảng viên', device: D, desc: 'Giao bài cho lớp, đặt "Mở từ" và "Hạn nộp"; bảng bài đã giao, có nút gỡ.' })
await tabs.getByRole('link', { name: 'Bài nộp' }).click()
await page.getByRole('heading', { name: /Bài nộp của lớp \(\d+\)/ }).waitFor()
await shot(page, { title: 'Lớp – tab Bài nộp', role: 'Giảng viên', device: D, desc: 'Bài nộp của sinh viên trong lớp (nộp từ "Lớp của tôi"): sinh viên, bài, kết quả, điểm, thời gian, lúc nộp; có phân trang.' })
await tabs.getByRole('link', { name: 'Thống kê' }).click()
await page.getByRole('heading', { name: 'Theo bài' }).waitFor()
await shot(page, { title: 'Lớp – tab Thống kê', role: 'Giảng viên', device: D, desc: 'Phân bố điểm cao nhất, thống kê theo bài (đã thử, đã đạt, lượt nộp, điểm TB) và theo sinh viên (tiến độ, điểm TB).' })
await logout(page)

// ---- Admin
await login(page, ACC.admin)
await nav(page).getByRole('link', { name: 'Quản trị' }).click()
await page.getByRole('heading', { name: 'Quản trị' }).waitFor()
await page.getByText('Bài nộp theo cửa sổ thời gian').waitFor()
await shot(page, { title: 'Quản trị – Hệ thống', role: 'Quản trị viên', device: D, desc: 'Số bài nộp và thời gian chờ/chấm trong 1 giờ và 24 giờ, kết quả 24 giờ qua, outbox chưa phát, số người dùng theo vai trò.' })
const atabs = page.getByRole('navigation', { name: 'Quản trị hệ thống' })
await atabs.getByRole('link', { name: 'Hàng đợi' }).click()
await page.getByText('Đang chờ (pending)').waitFor()
await shot(page, { title: 'Quản trị – Hàng đợi', role: 'Quản trị viên', device: D, full: false, desc: 'Độ dài các hàng đợi trên Redis: đang chờ, đang xử lý, kết quả chờ nhận, job lỗi; job mỗi Worker đang giữ.' })
await atabs.getByRole('link', { name: 'Worker' }).click()
await page.waitForTimeout(1200)
await shot(page, { title: 'Quản trị – Worker', role: 'Quản trị viên', device: D, full: false, desc: 'Các Worker chấm bài: còn nhịp tim hay không, đang giữ bao nhiêu job, đã chấm trong 24 giờ, thời gian chấm trung bình.' })
await atabs.getByRole('link', { name: 'Chấm lại & job lỗi' }).click()
await page.getByLabel('Mã bài nộp (UUID)').waitFor()
await page.waitForTimeout(800)
await shot(page, { title: 'Quản trị – Chấm lại & job lỗi', role: 'Quản trị viên', device: D, full: false, desc: 'Chấm lại một bài nộp theo mã (UUID); danh sách job lỗi (dead) và nút đưa lại tất cả vào hàng đợi.' })
await atabs.getByRole('link', { name: 'Người dùng' }).click()
await page.getByLabel('Tìm người dùng').waitFor()
await page.locator('table').waitFor()
await shot(page, { title: 'Quản trị – Người dùng', role: 'Quản trị viên', device: D, desc: 'Tìm người dùng theo tên/email/mã SV, lọc vai trò; đổi vai trò (Sinh viên/Giảng viên/Quản trị viên), khoá và mở khoá tài khoản.' })
await logout(page)
await page.close()

// ================= Phone emulation 390×844 (Chrome mobile emulation, not a real phone) — only with CJ_PHONE=1
if (env.CJ_PHONE === '1') {
  const M = 'Điện thoại 390×844 (mô phỏng)'
  const m = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'vi-VN' })
  await m.goto(BASE + '/')
  await m.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
  await shot(m, { title: 'Đăng nhập', role: 'Chung', device: M, desc: 'Trên điện thoại form xếp một cột.' })
  await login(m, ACC.student)
  await m.locator('ul a:visible').first().waitFor()
  await shot(m, { title: 'Danh sách bài tập', role: 'Sinh viên', device: M, desc: 'Bảng chuyển thành thẻ; bộ lọc độ khó xếp lưới 2×2.' })
  await m.goto(BASE + '/#/problems/sample-sum')
  await m.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
  await shot(m, { title: 'Làm bài – tab Đề bài', role: 'Sinh viên', device: M, desc: 'Trên điện thoại trang làm bài chia 3 tab: Đề bài, Mã nguồn, Kết quả. Mã đang soạn được giữ khi đổi tab.' })
  await m.getByRole('tab', { name: 'Mã nguồn' }).click()
  await m.getByLabel('Trình soạn thảo mã nguồn').fill(PY_AC)
  await shot(m, { title: 'Làm bài – tab Mã nguồn', role: 'Sinh viên', device: M, desc: 'Chọn ngôn ngữ, soạn mã và bấm "Nộp bài".' })
  await submit(m, 'python', PY_AC)
  await shot(m, { title: 'Làm bài – tab Kết quả', role: 'Sinh viên', device: M, desc: 'Sau khi nộp tự chuyển sang tab Kết quả và cập nhật đến khi chấm xong.' })
  await m.goto(BASE + '/#/history')
  await m.getByRole('heading', { name: 'Bài nộp của tôi' }).waitFor()
  await m.locator('ul a:visible').first().waitFor()
  await shot(m, { title: 'Lịch sử bài nộp', role: 'Sinh viên', device: M, desc: 'Lịch sử dạng thẻ trên điện thoại.' })
  await m.goto(BASE + '/#/courses')
  await m.getByRole('link', { name: new RegExp(CODE) }).click()
  await m.getByRole('heading', { name: new RegExp(CODE), level: 1 }).waitFor()
  await shot(m, { title: 'Chi tiết lớp (sinh viên)', role: 'Sinh viên', device: M, desc: 'Bài được giao trên điện thoại: trạng thái, hạn nộp, điểm cao nhất, nút "Làm bài".' })
  await m.close()
}

await composer.close()
await browser.close()
await writeFile(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1))
console.log(`${index.length} ảnh → ${OUT}`)
