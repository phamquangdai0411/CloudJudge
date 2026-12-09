// One short video per web feature on the 3D redesign, against the real app (lab API). Desktop 1280×800.
// Test accounts only: passwords are typed into masked fields and never logged. Each run registers one new
// student account (@example.invalid, random password kept in memory) and creates one demo class; the
// lecturer and admin videos only change that account and that class. Submissions are real.
// The session-expiry video is simulated (every API call answers 401) and says so on screen.
// Videos are .webm under artifacts/ (git-ignored) — do not commit them.
// Env: CJ_ACCOUNTS (admin, lecturer, student, studentA), CJ_COURSE_CODE (class the test student is in),
//      CJ_BASE_URL (default http://127.0.0.1:5173), CJ_OUT (default artifacts/ui-review/redesign-3d/videos/features),
//      CJ_ONLY=03,05 to record only some videos.
import { chromium } from 'playwright'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'http://127.0.0.1:5173'
const OUT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review/redesign-3d/videos/features')
const ACC = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8'))
const CODE = env.CJ_COURSE_CODE
const ONLY = env.CJ_ONLY ? env.CJ_ONLY.split(',') : null
const W = 1280
const H = 800
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const stamp = new Date().toLocaleString('sv-SE').slice(5, 16).replace(/\D/g, '')
const fresh = { fullName: `Sinh viên Video ${stamp}`, email: `video-${stamp}@example.invalid`, code: `SVV${stamp}`, password: randomBytes(12).toString('base64url') }
const classCode = `DEMO-${stamp}`
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args: ['--disable-features=Translate,PasswordLeakDetection', '--lang=vi-VN'] })
await mkdir(OUT, { recursive: true })
const made = []

const PY_AC = 'a, b = map(int, input().split())\nprint(a + b)\n'
const C_AC = '#include <stdio.h>\nint main(void) {\nlong long a, b;\nscanf("%lld %lld", &a, &b);\nprintf("%lld\\n", a + b);\nreturn 0;\n}\n'
const CPP_AC = '#include <iostream>\nint main() {\nlong long a, b;\nstd::cin >> a >> b;\nstd::cout << a + b << "\\n";\n}\n'
const VERDICTS = [
  ['python', 'a, b = map(int, input().split())\nprint(a - b)\n', 'Sai đáp án (WA): in a - b thay vì a + b'],
  ['cpp', '#include <iostream>\nint main() {\nint a, b;\nstd::cin >> a >> b;\nstd::cout << a + b\n}\n', 'Lỗi biên dịch (CE): thiếu dấu chấm phẩy, thông báo trình biên dịch hiện dạng văn bản'],
  ['python', 'while True:\n    pass\n', 'Quá thời gian (TLE): vòng lặp vô hạn'],
  ['python', "a = []\nfor _ in range(400):\n    a.append(b'x' * (1 << 20))\n", 'Quá bộ nhớ (MLE): dùng ~400 MiB, giới hạn 256 MiB'],
  ['python', 'a, b = map(int, input().split())\nprint(a // 0)\n', 'Lỗi chạy (RE): chia cho 0'],
  ['python', 'import sys\ns = "x" * 65536\nwhile True:\n    sys.stdout.write(s)\n', 'Quá đầu ra (OLE): in liên tục'],
]

/** Record one video: fresh context, title card, then `fn(page, h)` with caption/helper functions. */
async function record(id, title, fn) {
  if (ONLY && !ONLY.includes(id)) return
  console.log(`\n▶ ${id} ${title}`)
  const tmp = path.join(OUT, '.tmp')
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
    window.__title = (num, text) => {
      const el = document.createElement('div')
      el.id = '__title'
      el.setAttribute('aria-hidden', 'true')
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;background:rgba(16,42,67,.82);color:#fff;font:800 40px/1.25 system-ui,sans-serif;text-align:center;transition:opacity .5s'
      el.innerHTML = `<div><div style="display:inline-block;background:#facc15;color:#102a43;border-radius:12px;padding:2px 16px;font-size:28px;margin-bottom:14px">${num}</div><div></div><div style="font:500 18px system-ui;opacity:.8;margin-top:10px">CloudJudge · giao diện 3D · dữ liệu thật từ lab</div></div>`
      el.querySelector('div > div:nth-child(2)').textContent = text
      document.documentElement.appendChild(el)
      setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 600) }, 2000)
    }
    document.addEventListener('DOMContentLoaded', () => window.__capText && window.__cap(window.__capText))
  })
  const page = await ctx.newPage()
  page.on('dialog', (d) => d.dismiss())
  let step = 0
  const h = {
    cap: async (text, hold = 1300) => {
      step += 1
      console.log(`   ${step}. ${text}`)
      await page.evaluate((s) => { window.__capText = s; window.__cap?.(s) }, `${step}. ${text}`).catch(() => {})
      await sleep(hold)
    },
    hover: async (locator) => {
      const box = await locator.first().boundingBox()
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 })
      await sleep(500)
    },
    click: async (locator, wait = 900) => {
      await h.hover(locator)
      await locator.first().click()
      await sleep(wait)
    },
    type: (locator, text) => locator.pressSequentially(text, { delay: 30 }),
    nav: () => page.getByRole('navigation', { name: 'Điều hướng chính' }),
    reveal: (locator, smooth = true) => locator.first().evaluate((el, s) => { el.scrollIntoView({ block: 'start', behavior: s ? 'smooth' : 'auto' }); setTimeout(() => window.scrollBy({ top: -120, behavior: s ? 'smooth' : 'auto' }), 450) }, smooth),
    top: () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })),
    scrollThrough: async () => {
      const total = await page.evaluate(() => document.documentElement.scrollHeight)
      for (let y = 300; y < total - H + 300; y += 300) {
        await page.evaluate((t) => window.scrollTo({ top: t, behavior: 'smooth' }), y)
        await sleep(650)
      }
      await sleep(600)
    },
    login: async (who, label) => {
      await h.cap(`Đăng nhập ${label}`, 500)
      await page.getByLabel('Email').fill('')
      await h.type(page.getByLabel('Email'), who.email)
      await page.getByLabel('Mật khẩu', { exact: true }).fill(who.password)
      await h.click(page.locator('form button[type=submit]'), 200)
      await h.nav().waitFor({ timeout: 20000 })
      await sleep(1000)
    },
    logout: async () => {
      await h.cap('Menu tài khoản → Đăng xuất', 500)
      await h.click(page.getByRole('button', { name: /Tài khoản/ }), 900)
      await h.click(page.getByRole('button', { name: 'Đăng xuất' }), 300)
      await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor({ timeout: 15000 })
      await sleep(1000)
    },
    submit: async (language, source) => {
      await page.getByLabel('Ngôn ngữ').selectOption(language)
      await sleep(400)
      await page.getByLabel('Trình soạn thảo mã nguồn').fill('')
      await h.type(page.getByLabel('Trình soạn thảo mã nguồn'), source)
      const before = (await page.getByText('Mã bài nộp:', { exact: false }).innerText().catch(() => '')).trim()
      await h.click(page.getByRole('button', { name: 'Nộp bài' }), 0)
      await page.waitForFunction((prev) => {
        const el = [...document.querySelectorAll('p')].find((x) => x.textContent.includes('Mã bài nộp:'))
        return el && el.textContent.trim() !== prev
      }, before, { timeout: 30000 })
      await page.getByText('Bài đang trong hàng đợi hoặc đang chấm', { exact: false }).waitFor({ state: 'detached', timeout: 120000 })
      await sleep(300)
      await h.reveal(page.getByRole('heading', { name: 'Kết quả chấm' }))
      await sleep(2800)
    },
  }
  await page.goto(BASE + '/')
  await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
  await page.evaluate(([n, t]) => window.__title(n, t), [id, title])
  await sleep(2700)
  let error = null
  try {
    await fn(page, h)
    await sleep(1200)
  } catch (e) {
    error = String(e).split('\n')[0]
    console.log('   LỖI:', error)
  }
  const video = page.video()
  await ctx.close()
  const slug = title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)
  const dst = path.join(OUT, `${id}-${slug}.webm`)
  await rename(await video.path(), dst)
  await rm(tmp, { recursive: true, force: true })
  made.push({ id, title, file: path.basename(dst), ok: !error, error })
  console.log(`   → ${path.basename(dst)}`)
}

// ---------------------------------------------------------------- videos
await record('01', 'Đăng nhập, đăng nhập sai và đăng xuất', async (page, h) => {
  await h.cap('Trang đăng nhập: bầu trời mây trôi, di chuột thấy hiệu ứng thị sai', 600)
  for (const [x, y] of [[200, 200], [1100, 260], [900, 650], [640, 400]]) await page.mouse.move(x, y, { steps: 25 })
  await h.cap('Nhập sai mật khẩu', 400)
  await h.type(page.getByLabel('Email'), ACC.student.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill('mat-khau-sai-123')
  await h.click(page.locator('form button[type=submit]'), 0)
  await page.getByRole('alert').waitFor()
  await h.cap('Backend trả 401: báo lỗi ngay trên form, ô mật khẩu được xoá', 2200)
  await h.cap('Bấm biểu tượng con mắt để hiện/ẩn mật khẩu', 300)
  await page.getByLabel('Mật khẩu', { exact: true }).fill('vi-du-mat-khau')
  await h.click(page.getByRole('button', { name: /Hiện mật khẩu/ }), 1200)
  await h.click(page.getByRole('button', { name: /Ẩn mật khẩu/ }), 600)
  await h.login(ACC.student, 'đúng tài khoản sinh viên test')
  await h.cap('Vào thẳng danh sách bài tập; menu theo vai trò sinh viên', 1800)
  await h.logout()
})

await record('02', 'Đăng ký tài khoản sinh viên', async (page, h) => {
  await h.click(page.getByRole('button', { name: 'Đăng ký sinh viên' }))
  await h.cap('Form đăng ký: họ tên, email, mã sinh viên (tuỳ chọn), mật khẩu ≥ 8 ký tự', 900)
  await h.type(page.getByLabel('Họ và tên'), fresh.fullName)
  await h.type(page.getByLabel('Email'), fresh.email)
  await h.type(page.getByLabel('Mã sinh viên (không bắt buộc)'), fresh.code)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(fresh.password)
  await h.cap('Bấm Đăng ký: tạo tài khoản thật (email .invalid dùng cho kiểm thử)', 400)
  await h.click(page.getByRole('button', { name: 'Đăng ký', exact: true }), 0)
  await h.nav().waitFor({ timeout: 20000 })
  await h.cap('Đăng ký xong được đăng nhập luôn', 1500)
  await h.click(page.getByRole('button', { name: /Tài khoản/ }), 1800)
  await page.keyboard.press('Escape')
  await h.click(h.nav().getByRole('link', { name: 'Lịch sử' }), 600)
  await h.cap('Tài khoản mới: lịch sử bài nộp trống', 1800)
  await h.logout()
  await h.cap('Đăng ký lại bằng email đã có', 300)
  await h.click(page.getByRole('button', { name: 'Đăng ký sinh viên' }))
  await h.type(page.getByLabel('Họ và tên'), 'Người trùng email')
  await h.type(page.getByLabel('Email'), fresh.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill('mat-khau-trung-123')
  await h.click(page.getByRole('button', { name: 'Đăng ký', exact: true }), 0)
  await page.getByRole('alert').waitFor()
  await h.cap('Backend trả 409: "Email hoặc mã sinh viên đã được sử dụng." — không tạo tài khoản', 2600)
})

await record('03', 'Danh sách bài tập: tìm kiếm, lọc, phân trang', async (page, h) => {
  await h.login(ACC.student, 'sinh viên')
  await page.locator('table a:visible').first().waitFor()
  await h.cap('Danh sách bài lấy từ API: độ khó, ngôn ngữ, giới hạn thời gian/bộ nhớ', 600)
  for (const i of [0, 1, 2, 3]) await h.hover(page.locator('table tbody tr').nth(i))
  await h.cap('Lọc theo độ khó', 300)
  for (const name of ['Dễ', 'Trung bình', 'Khó', 'Tất cả']) await h.click(page.getByRole('group', { name: 'Lọc theo độ khó' }).getByRole('button', { name, exact: true }), 1300)
  await h.cap('Phân trang 20 bài/trang', 300)
  await h.reveal(page.getByRole('navigation', { name: /Phân trang/ }))
  await sleep(900)
  const next = page.getByRole('navigation', { name: /Phân trang/ }).getByRole('button', { name: 'Trang 2', exact: true })
  if (await next.count()) await h.click(next, 1600)
  await h.top()
  await h.cap('Tìm theo tên', 300)
  await h.type(page.getByLabel('Tìm bài tập theo tên'), 'Tổng')
  await sleep(1600)
  await page.getByLabel('Tìm bài tập theo tên').fill('')
  await h.type(page.getByLabel('Tìm bài tập theo tên'), 'khong-co-bai-nay')
  await page.getByText('Không có bài tập phù hợp').waitFor()
  await h.cap('Không có kết quả: trạng thái rỗng và nút "Xoá bộ lọc"', 1800)
  await h.click(page.getByRole('button', { name: 'Xoá bộ lọc' }), 1200)
})

await record('04', 'Làm bài và nộp bằng Python, C, C++', async (page, h) => {
  await h.login(ACC.student, 'sinh viên')
  await page.goto(BASE + '/#/problems/sample-sum')
  await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
  await h.cap('Trang làm bài: đề bài bên trái, trình soạn thảo bên phải', 600)
  await h.scrollThrough()
  await h.top()
  await h.cap('Test mẫu có nút Chép', 300)
  await h.reveal(page.getByRole('heading', { name: 'Test mẫu' }))
  await sleep(900)
  await h.click(page.getByRole('button', { name: /Chép/ }), 1200)
  await h.top()
  await h.cap('Nộp Python: đám mây chờ chấm, rồi huy chương "Đúng đáp án"', 300)
  await h.submit('python', PY_AC)
  await h.top()
  await h.cap('Nộp bằng C', 300)
  await h.submit('c', C_AC)
  await h.top()
  await h.cap('Nộp bằng C++', 300)
  await h.submit('cpp', CPP_AC)
})

await record('05', 'Các kết quả chấm: WA, CE, TLE, MLE, RE, OLE', async (page, h) => {
  await h.login(ACC.student, 'sinh viên')
  await page.goto(BASE + '/#/problems/sample-sum')
  await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
  for (const [language, source, text] of VERDICTS) {
    await h.top()
    await h.cap(text, 300)
    await h.submit(language, source)
  }
  await h.cap('Mọi kết quả trên đều do Worker chấm thật trong sandbox; không hiện input/output của test ẩn', 2500)
})

await record('06', 'Lịch sử và chi tiết bài nộp', async (page, h) => {
  await h.login(ACC.student, 'sinh viên')
  await h.click(h.nav().getByRole('link', { name: 'Lịch sử' }))
  await page.locator('table a:visible').first().waitFor()
  await h.cap('Lịch sử bài nộp của chính mình, mới nhất ở trên', 600)
  for (const i of [0, 1, 2]) await h.hover(page.locator('table tbody tr').nth(i))
  await h.cap('Bấm một dòng để xem chi tiết', 300)
  await h.click(page.locator('table a:visible').nth(2), 2600)
  await h.cap('Chi tiết: kết quả, điểm, thời gian, bộ nhớ, kết quả từng test', 1800)
  await h.click(page.locator('table a:visible').nth(4), 2600)
  await h.top()
  await h.cap('Phân trang lịch sử', 300)
  await h.reveal(page.getByRole('navigation', { name: /Phân trang/ }))
  await sleep(900)
  const p2 = page.getByRole('navigation', { name: /Phân trang/ }).getByRole('button', { name: 'Trang 2', exact: true })
  if (await p2.count()) await h.click(p2, 1600)
  await h.cap('Nút "Mở lại bài tập" trong thẻ chi tiết', 300)
  await h.click(page.locator('table a:visible').first(), 2200)
  await h.click(page.getByRole('link', { name: 'Mở lại bài tập' }), 2000)
})

await record('07', 'Lớp của tôi và làm bài trong lớp', async (page, h) => {
  await h.login(ACC.student, 'sinh viên')
  await h.click(h.nav().getByRole('link', { name: 'Lớp của tôi' }))
  await page.getByRole('link', { name: new RegExp(CODE) }).waitFor()
  await h.cap('Các lớp sinh viên được thêm vào: giảng viên, số bài đang mở, hạn gần nhất', 1600)
  await h.click(page.getByRole('link', { name: new RegExp(CODE) }), 1200)
  await h.cap('Bài được giao: Đang mở / Chưa mở / Đã hết hạn, hạn nộp, điểm cao nhất, số lần nộp', 1500)
  await h.scrollThrough()
  await h.top()
  await h.cap('Làm bài đang mở: dải xanh cho biết bài nộp được tính cho lớp', 300)
  await h.click(page.getByRole('link', { name: 'Làm bài Tổng hai số' }), 1500)
  await h.submit('python', PY_AC)
  await h.cap('Quay lại lớp: điểm cao nhất và số lần nộp cập nhật', 300)
  await h.click(h.nav().getByRole('link', { name: 'Lớp của tôi' }), 800)
  await h.click(page.getByRole('link', { name: new RegExp(CODE) }), 2500)
})

await record('08', 'Giảng viên: tạo lớp, thêm sinh viên, giao bài, theo dõi', async (page, h) => {
  await h.login(ACC.lecturer, 'giảng viên')
  await h.click(h.nav().getByRole('link', { name: 'Lớp học' }), 1200)
  await h.cap('Tạo lớp mới', 300)
  await h.type(page.getByLabel('Mã lớp', { exact: true }), classCode)
  await h.type(page.getByLabel('Tên lớp', { exact: true }), 'Lớp demo quay video')
  await h.type(page.getByLabel('Mô tả (không bắt buộc)'), 'Lớp thử cho video chức năng')
  await h.click(page.getByRole('button', { name: 'Tạo lớp' }), 1200)
  await h.click(page.getByRole('link', { name: new RegExp(classCode) }), 1200)
  await h.cap('Thêm sinh viên bằng email hoặc mã SV (mỗi dòng một người)', 300)
  await h.type(page.getByRole('textbox', { name: 'Danh sách sinh viên' }), `${fresh.email}\nkhong-ton-tai-${stamp}@example.invalid`)
  await h.click(page.getByRole('button', { name: 'Thêm vào lớp' }), 0)
  await page.getByText(/Đã thêm 1/).waitFor()
  await h.cap('Kết quả: đã thêm 1, không tìm thấy 1 — số đếm đầu trang tự cập nhật', 2400)
  const tabs = page.getByRole('navigation', { name: 'Quản lý lớp' })
  await h.cap('Giao bài, đặt hạn nộp', 300)
  await h.click(tabs.getByRole('link', { name: 'Bài được giao' }), 1000)
  const opt = page.locator('#assign-problem option', { hasText: 'Tổng hai số' }).first()
  await page.locator('#assign-problem').selectOption(await opt.getAttribute('value'))
  await sleep(700)
  const due = new Date(Date.now() + 7 * 86400000)
  const local = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  await page.getByLabel('Hạn nộp (không bắt buộc)').fill(local)
  await sleep(700)
  await h.click(page.getByRole('button', { name: 'Giao bài', exact: true }), 1800)
  await h.cap('Gỡ bài cần bấm xác nhận', 300)
  await h.click(page.getByRole('button', { name: 'Gỡ Tổng hai số' }), 1200)
  await h.click(page.getByRole('button', { name: 'Huỷ' }), 800)
  await h.cap('Bài nộp của lớp cũ (lớp sinh viên test đã nộp)', 300)
  await page.goto(BASE + '/#/teach')
  await h.click(page.getByRole('link', { name: new RegExp(CODE) }), 1000)
  await h.click(page.getByRole('navigation', { name: 'Quản lý lớp' }).getByRole('link', { name: 'Bài nộp' }), 2200)
  await h.cap('Thống kê: phân bố điểm, theo bài, theo sinh viên', 300)
  await h.click(page.getByRole('navigation', { name: 'Quản lý lớp' }).getByRole('link', { name: 'Thống kê' }), 1200)
  await h.scrollThrough()
  await h.top()
  await h.cap('Lưu trữ lớp demo: hộp thoại xác nhận', 300)
  await page.goto(BASE + '/#/teach')
  await h.click(page.getByRole('link', { name: new RegExp(classCode) }), 1000)
  await h.click(page.getByRole('button', { name: 'Lưu trữ lớp' }), 1600)
  await h.click(page.getByRole('button', { name: 'Xác nhận lưu trữ' }), 1800)
  await h.cap('Đã lưu trữ; mở lại lớp không cần xác nhận', 300)
  await h.click(page.getByRole('button', { name: 'Mở lại lớp' }), 1800)
})

await record('09', 'Quản trị: hệ thống, hàng đợi, Worker, chấm lại, người dùng', async (page, h) => {
  const subId = await page.evaluate(async (a) => {
    const r = await fetch('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) })
    const t = (await r.json()).accessToken
    const s = await fetch('/api/v1/submissions?page=1&pageSize=1', { headers: { authorization: 'Bearer ' + t } })
    return (await s.json()).data?.[0]?.id ?? null
  }, { email: ACC.student.email, password: ACC.student.password })
  await h.login(ACC.admin, 'quản trị viên')
  await h.click(h.nav().getByRole('link', { name: 'Quản trị' }), 1200)
  await h.cap('Hệ thống: bài nộp và thời gian chờ/chấm 1 giờ, 24 giờ; kết quả 24 giờ; người dùng theo vai trò', 1200)
  await h.scrollThrough()
  await h.top()
  const tabs = page.getByRole('navigation', { name: 'Quản trị hệ thống' })
  await h.cap('Hàng đợi Redis', 300)
  await h.click(tabs.getByRole('link', { name: 'Hàng đợi' }), 2000)
  await h.cap('Worker: nhịp tim, job đang giữ, số bài đã chấm', 300)
  await h.click(tabs.getByRole('link', { name: 'Worker' }), 2400)
  await h.cap('Chấm lại một bài nộp theo mã', 300)
  await h.click(tabs.getByRole('link', { name: 'Chấm lại & job lỗi' }), 1000)
  if (subId) {
    await page.getByLabel('Mã bài nộp (UUID)').fill(subId)
    await sleep(800)
    await h.click(page.getByRole('button', { name: 'Chấm lại', exact: true }), 2400)
  }
  await h.cap('Người dùng: tìm, đổi vai trò, khoá và mở khoá (trên tài khoản test vừa đăng ký)', 300)
  await h.click(tabs.getByRole('link', { name: 'Người dùng' }), 1000)
  await h.type(page.getByLabel('Tìm người dùng'), fresh.email)
  await h.click(page.getByRole('button', { name: 'Tìm', exact: true }), 1500)
  const role = page.getByLabel(`Vai trò của ${fresh.fullName}`)
  await role.selectOption('lecturer')
  await sleep(1800)
  await role.selectOption('student')
  await sleep(1500)
  await h.click(page.getByRole('button', { name: `Khoá ${fresh.fullName}` }), 1000)
  await h.click(page.getByRole('button', { name: 'Xác nhận khoá' }), 1800)
  await h.click(page.getByRole('button', { name: `Mở khoá ${fresh.fullName}` }), 1800)
})

await record('10', 'Phân quyền truy cập', async (page, h) => {
  const otherId = await page.evaluate(async (a) => {
    const r = await fetch('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) })
    const t = (await r.json()).accessToken
    const s = await fetch('/api/v1/submissions?page=1&pageSize=1', { headers: { authorization: 'Bearer ' + t } })
    return (await s.json()).data?.[0]?.id ?? null
  }, { email: ACC.studentA.email, password: ACC.studentA.password })
  await h.login(ACC.student, 'sinh viên')
  await h.cap('Menu sinh viên không có "Lớp học" hay "Quản trị"', 1600)
  await h.cap('Gõ thẳng địa chỉ trang Quản trị (#/admin)', 300)
  await page.goto(BASE + '/#/admin')
  await page.getByText('Bạn không có quyền truy cập').waitFor()
  await sleep(2000)
  await page.goto(BASE + '/#/teach')
  await h.cap('Trang giảng viên (#/teach) cũng bị chặn', 2000)
  if (otherId) {
    await page.goto(BASE + `/#/history/${otherId}`)
    await page.getByText('Không tìm thấy bài nộp').first().waitFor({ timeout: 15000 })
    await h.reveal(page.getByText('Không tìm thấy bài nộp'))
    await h.cap('Mở bài nộp của tài khoản khác: backend trả 404, không lộ dữ liệu', 2600)
  }
  await h.logout()
  await h.login(ACC.lecturer, 'giảng viên')
  await h.cap('Giảng viên có "Lớp học" nhưng không có "Quản trị"', 1200)
  await page.goto(BASE + '/#/admin')
  await page.getByText('Bạn không có quyền truy cập').waitFor()
  await sleep(2000)
})

await record('11', 'Phiên đăng nhập hết hạn (giả lập)', async (page, h) => {
  await h.login(ACC.student, 'sinh viên')
  await page.goto(BASE + '/#/problems/sample-sum')
  await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
  await h.cap('Soạn dở một bài, chưa nộp', 300)
  await page.getByLabel('Trình soạn thảo mã nguồn').fill('')
  await h.type(page.getByLabel('Trình soạn thảo mã nguồn'), 'print("ban nhap chua nop")')
  await h.cap('GIẢ LẬP: từ lúc này mọi API trả 401 như khi token và cookie đã hết hạn (không đổi TTL thật)', 2500)
  await page.route('**/api/v1/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Token hết hạn', requestId: 'demo' } }) }))
  await h.click(h.nav().getByRole('link', { name: 'Lịch sử' }), 0)
  await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor({ timeout: 20000 })
  await h.cap('Về form đăng nhập với thông báo "Phiên đã hết hạn"', 2400)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await h.login(ACC.student, 'lại cùng tài khoản')
  await page.goto(BASE + '/#/problems/sample-sum')
  await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
  await h.cap('Bản nháp chưa nộp vẫn còn', 2600)
})

await browser.close()
await writeFile(path.join(OUT, 'index.json'), JSON.stringify({ base: BASE, at: new Date().toISOString(), account: fresh.email, classCode, videos: made }, null, 1))
console.log(`\n${made.filter((v) => v.ok).length}/${made.length} video OK → ${OUT}`)
