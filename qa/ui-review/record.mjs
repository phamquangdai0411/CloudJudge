// CloudJudge browser UI review: drives the REAL running lab through Google Chrome (Playwright),
// records one video per scenario and writes a machine-readable result per scenario.
// No API responses are mocked. The few fault cases (network abort, invalid token, tampered
// submission id, slowed response) are labelled on screen and in the results as injected by the test.
// Never logs passwords, tokens, cookies, request headers or request bodies.
import { chromium } from 'playwright'
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'https://cloudjudge.local:18443'
const HOST_MAP = env.CJ_HOST_MAP ?? 'MAP cloudjudge.local 127.0.0.1'
const SPKI = env.CJ_SPKI ?? '' // SHA-256 SPKI pin of the lab certificate; only that cert is accepted
const OUT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review')
const ONLY = (env.CJ_ONLY ?? '').split(',').filter(Boolean)
const PACE = Number(env.CJ_PACE_MS ?? 1500)
const TYPE = Number(env.CJ_TYPE_MS ?? 30)
if (!env.CJ_ACCOUNTS) throw new Error('CJ_ACCOUNTS must point to a JSON file {a:{email,password},b:{...}} kept outside Git')
const ACC = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8'))

const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const TABLET = { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }

const SRC = {
  pyAC: 'a, b = map(int, input().split())\nprint(a + b)\n',
  pyWA: 'a, b = map(int, input().split())\nprint(a - b)\n',
  cGcd: '#include <stdio.h>\nint main(void) {\n  long long a, b, t;\n  if (scanf("%lld %lld", &a, &b) != 2) return 0;\n  while (b) { t = a % b; a = b; b = t; }\n  printf("%lld\\n", a);\n  return 0;\n}\n',
  cppGcd: '#include <iostream>\n#include <numeric>\nint main() {\n  long long a, b;\n  std::cin >> a >> b;\n  std::cout << std::gcd(a, b) << "\\n";\n}\n',
  // Compile error whose diagnostic echoes HTML: it must render as text, never as markup.
  cppCE: '#include <iostream>\nint main() {\n  int x = <img src=x onerror=alert(1)>;\n  std::cout << x\n}\n',
}

const slug = (t) => t.replaceAll('C++', 'cpp').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class Run {
  constructor(id, title, device) {
    Object.assign(this, { id, title, device, checks: [], notes: [], console: [], network: [], states: [], dialogs: [] })
    this.injected = new Set()
  }
  check(name, pass, detail = '') {
    this.checks.push({ name, pass: !!pass, detail: String(detail).slice(0, 400) })
    console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + String(detail).slice(0, 160) : ''}`)
  }
  limitation(name, present, detail = '') {
    this.limitations ??= []
    this.limitations.push({ name, present: !!present, detail: String(detail).slice(0, 400) })
    console.log(`  [${present ? 'LIMIT' : 'none '}] ${name}${detail ? ' — ' + String(detail).slice(0, 160) : ''}`)
  }
  note(text) {
    this.notes.push(text)
  }
}

const apiPath = (url) => {
  const u = new URL(url)
  return u.pathname.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, ':id') + (u.search ? '?' + u.searchParams.toString() : '')
}

async function launch() {
  const args = [`--host-resolver-rules=${HOST_MAP}`, '--disable-features=Translate,AutofillServerCommunication,PasswordLeakDetection', '--disable-notifications', '--lang=vi-VN']
  if (SPKI) args.push(`--ignore-certificate-errors-spki-list=${SPKI}`)
  return chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: env.CJ_HEADED !== '1', args })
}

async function scenario(browser, run, fn, { video = true } = {}) {
  console.log(`\n== ${run.id}: ${run.title}`)
  const videoDir = path.join(OUT, 'videos', '.tmp-' + run.id)
  const ctx = await browser.newContext({
    ...run.device,
    locale: 'vi-VN',
    ...(video ? { recordVideo: { dir: videoDir, size: run.device.viewport } } : {}),
  })
  await ctx.addInitScript(() => {
    window.__uiCaption = (text) => {
      let el = document.getElementById('__ui_caption')
      if (!el) {
        el = document.createElement('div')
        el.id = '__ui_caption'
        el.setAttribute('aria-hidden', 'true')
        el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;max-width:calc(100vw - 16px);background:rgba(30,41,59,.88);color:#fff;font:600 13px/1.35 system-ui,sans-serif;padding:6px 10px;border-radius:6px;pointer-events:none'
        document.documentElement.appendChild(el)
        // Extra space after the page so the caption never hides the last controls when scrolled to the end.
        document.body.style.paddingBottom = '64px'
      }
      el.textContent = 'Kịch bản: ' + text
    }
  })
  const page = await ctx.newPage()
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) run.console.push({ type: m.type(), text: m.text().slice(0, 300) })
  })
  page.on('pageerror', (e) => run.console.push({ type: 'pageerror', text: String(e).slice(0, 300) }))
  page.on('dialog', async (d) => {
    run.dialogs.push(d.type())
    await d.dismiss()
  })
  page.on('requestfailed', (r) => {
    if (r.url().startsWith(BASE)) run.network.push({ method: r.method(), path: apiPath(r.url()), failure: r.failure()?.errorText, injected: run.injected.has(r.url()) })
  })
  page.on('response', (r) => {
    if (r.url().startsWith(BASE + '/api/')) run.network.push({ method: r.request().method(), path: apiPath(r.url()), status: r.status() })
  })
  const started = Date.now()
  let error
  try {
    await fn(page, run, ctx)
  } catch (e) {
    error = e
    run.check('scenario completed without script error', false, e.message)
  }
  await sleep(video ? 3000 : 0)
  const v = video ? page.video() : null
  await ctx.close()
  run.durationS = (Date.now() - started) / 1000
  if (v) {
    const src = await v.path()
    const dst = path.join(OUT, 'videos', run.id + '.webm')
    if (existsSync(dst)) await rm(dst)
    await rename(src, dst)
    await rm(videoDir, { recursive: true, force: true })
    run.video = path.relative(OUT, dst).replaceAll('\\', '/')
  }
  const unexpected400 = run.network.filter((n) => n.status >= 500)
  run.check('no HTTP 5xx from API during scenario', unexpected400.length === 0, JSON.stringify(unexpected400))
  run.check('no uncaught page errors', !run.console.some((c) => c.type === 'pageerror'), run.console.filter((c) => c.type === 'pageerror').map((c) => c.text).join(' | '))
  await mkdir(path.join(OUT, 'results'), { recursive: true })
  await writeFile(path.join(OUT, 'results', run.id + '.json'), JSON.stringify({ ...run, injected: undefined, scriptError: error?.message ?? null }, null, 1))
  return run
}

// Full-page screenshot of the app for later visual design work; the test caption is hidden first.
async function shot(page, run, name) {
  run.shotN = (run.shotN ?? 0) + 1
  const dir = path.join(OUT, 'screenshots', run.id)
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, String(run.shotN).padStart(2, '0') + '-' + name + '.png')
  await page.evaluate(() => { const el = document.getElementById('__ui_caption'); if (el) el.style.visibility = 'hidden' }).catch(() => {})
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled' })
  await page.evaluate(() => { const el = document.getElementById('__ui_caption'); if (el) el.style.visibility = 'visible' }).catch(() => {})
  ;(run.screenshots ??= []).push(path.relative(OUT, file).replaceAll('\\', '/'))
}
const cap = (page, text) => page.evaluate((t) => window.__uiCaption?.(t), text).catch(() => {})
const pause = (ms = PACE) => sleep(ms)
const inViewport = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight - 40 })
const noHorizontalOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

async function login(page, run, who, label = 'Đăng nhập tài khoản test ' + who.toUpperCase()) {
  await cap(page, label)
  await page.getByLabel('Email').fill('')
  await page.getByLabel('Email').pressSequentially(ACC[who].email, { delay: TYPE })
  await page.getByLabel('Mật khẩu').fill(ACC[who].password) // masked input; value never logged
  await pause(300)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByRole('heading', { name: 'Bài tập', level: 1 }).waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: /·/ }).first().waitFor({ timeout: 15000 })
}

async function openProblem(page, title) {
  for (let i = 0; i < 5; i++) {
    const btn = page.getByRole('button', { name: new RegExp('^' + title + ' ·') })
    if (await btn.count()) {
      await btn.first().scrollIntoViewIfNeeded()
      await pause(300)
      await btn.first().click()
      await page.getByRole('heading', { name: title, level: 2 }).waitFor({ timeout: 15000 })
      return
    }
    await page.getByRole('button', { name: 'Trang sau' }).click()
    await page.getByText('Trang ' + (i + 2), { exact: true }).waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: /·/ }).first().waitFor({ timeout: 15000 })
    await page.getByRole('status').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
  }
  throw new Error('problem not found: ' + title)
}

// Submits through the form, then watches the result panel until a terminal verdict appears.
async function submitAndWatch(page, run, { language, source, label }) {
  await cap(page, label + ': chọn ngôn ngữ và nhập mã')
  await page.getByLabel('Ngôn ngữ').selectOption(language)
  const box = page.getByLabel('Mã nguồn')
  await box.scrollIntoViewIfNeeded()
  await box.fill('')
  await box.pressSequentially(source, { delay: TYPE })
  await pause()
  const posts = []
  const onReq = (r) => r.method() === 'POST' && r.url().endsWith('/api/v1/submissions') && posts.push(Date.now())
  page.on('request', onReq)
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/v1/submissions'))
  const submit = page.getByRole('button', { name: 'Nộp bài' })
  await cap(page, label + ': bấm Nộp bài (thử bấm lặp để kiểm tra chống gửi trùng)')
  await submit.click()
  // Rapid second/third attempts: must not create another submission.
  await submit.click({ force: true, timeout: 1000 }).catch(() => {})
  await submit.click({ force: true, timeout: 1000 }).catch(() => {})
  const createdRes = await created
  const createdBody = await createdRes.json()
  const id = createdBody.id
  const states = []
  let lastApi = null
  const onRes = async (r) => {
    if (r.request().method() === 'GET' && r.url().endsWith('/api/v1/submissions/' + id) && r.ok()) {
      try {
        lastApi = await r.json()
      } catch {}
    }
  }
  page.on('response', onRes)
  const panel = page.locator('section[aria-live="polite"]')
  await panel.waitFor({ timeout: 15000 })
  await sleep(900)
  run.check(`${label}: result panel brought into view by the app after submit`, await inViewport(panel))
  await panel.scrollIntoViewIfNeeded()
  const t0 = Date.now()
  let finalText = ''
  await cap(page, label + ': đang theo dõi trạng thái chấm')
  while (Date.now() - t0 < 180000) {
    const h = (await panel.getByRole('heading').textContent()) ?? ''
    if (!states.length || states.at(-1).text !== h) {
      states.push({ tMs: Date.now() - t0, text: h })
      if (/Đang chờ|Đang chấm/.test(h) && states.length === 1) await shot(page, run, slug(label) + '-dang-cham')
    }
    if (!/Đang chờ|Đang chấm/.test(h) && h.startsWith('Kết quả')) {
      finalText = h
      break
    }
    await sleep(200)
  }
  await sleep(500)
  await shot(page, run, slug(label) + '-ket-qua')
  run.states.push({ label, language, submissionId: id, transitions: states, apiCreateStatus: createdRes.status() })
  run.check(`${label}: exactly one POST /submissions for repeated clicks`, posts.length === 1, 'POST count ' + posts.length)
  // Poll must stop after terminal state.
  let afterTerminal = 0
  const countPoll = (r) => r.method() === 'GET' && r.url().endsWith('/api/v1/submissions/' + id) && afterTerminal++
  page.on('request', countPoll)
  await cap(page, label + ': đã có kết quả cuối — kiểm tra không còn polling')
  await sleep(7000)
  page.off('request', countPoll)
  page.off('request', onReq)
  page.off('response', onRes)
  run.check(`${label}: no polling during 7s after terminal state`, afterTerminal === 0, 'GET count ' + afterTerminal)
  const domText = (await panel.innerText()).replace(/\s+/g, ' ')
  if (lastApi) {
    const expect = [`Điểm: ${lastApi.score ?? '—'}`, `Thời gian: ${lastApi.maxTimeMs ?? '—'} ms`, `Bộ nhớ: ${lastApi.maxMemoryKb ?? '—'} KiB`]
    run.check(`${label}: score/time/memory on screen match API`, expect.every((e) => domText.includes(e)), expect.join(' | '))
    const testsOk = (lastApi.testResults ?? []).every((t) => domText.includes(`Test ${t.order}:`))
    run.check(`${label}: per-test rows match API (${(lastApi.testResults ?? []).length})`, testsOk)
    run.check(`${label}: API detail has no source code / hidden test data`, !('sourceCode' in lastApi) && !(lastApi.testResults ?? []).some((t) => 'input' in t || 'expectedOutput' in t), Object.keys(lastApi).join(','))
  } else run.check(`${label}: captured final API response`, false)
  return { id, finalText, api: lastApi, domText, states }
}

const SCENARIOS = {
  '01-login-logout': ['Đăng nhập đúng/sai, phiên không hợp lệ, đăng xuất', DESKTOP, async (page, run, ctx) => {
    await page.goto(BASE + '/')
    await cap(page, '01 · Mở ứng dụng khi chưa đăng nhập')
    await page.getByRole('heading', { name: 'Đăng nhập' }).waitFor()
    run.check('login form shown without session', await page.getByLabel('Email').isVisible())
    await shot(page, run, 'dang-nhap')
    await pause()
    await cap(page, 'Điều hướng bàn phím: Tab vào ô Email')
    await page.keyboard.press('Tab')
    let focused = await page.evaluate(() => document.activeElement?.getAttribute('type'))
    for (let i = 0; i < 3 && focused !== 'email'; i++) {
      await page.keyboard.press('Tab')
      focused = await page.evaluate(() => document.activeElement?.getAttribute('type'))
    }
    run.check('keyboard Tab reaches email input', focused === 'email', focused)
    const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return { outline: s.outlineStyle + ' ' + s.outlineWidth, shadow: s.boxShadow } })
    run.check('focused input has visible focus indicator', ring.outline.split(' ')[0] !== 'none' || (ring.shadow && ring.shadow !== 'none'), JSON.stringify(ring))
    await pause()
    await cap(page, 'Bấm Đăng nhập khi để trống (kiểm tra ràng buộc form)')
    let loginPosts = 0
    page.on('request', (r) => r.url().endsWith('/auth/login') && loginPosts++)
    await page.getByRole('button', { name: 'Đăng nhập' }).click()
    await pause()
    run.check('empty form does not call API (native required validation)', loginPosts === 0)
    await cap(page, 'Đăng nhập với mật khẩu sai')
    await page.getByLabel('Email').pressSequentially(ACC.a.email, { delay: 12 })
    await page.getByLabel('Mật khẩu').fill('mat-khau-sai-123')
    await pause(300)
    await page.getByRole('button', { name: 'Đăng nhập' }).click()
    const alert = page.getByRole('alert')
    await alert.waitFor({ timeout: 15000 })
    const wrongMsg = await alert.innerText()
    run.check('wrong password shows credential error (not session-expired text)', /không đúng/i.test(wrongMsg) && !/hết hạn/i.test(wrongMsg), wrongMsg)
    run.check('still on login screen after wrong password', await page.getByLabel('Mật khẩu').isVisible())
    await shot(page, run, 'sai-mat-khau')
    await pause(1500)
    await cap(page, 'Đăng nhập với email không tồn tại')
    await page.getByLabel('Email').fill('khong-ton-tai@ui-test.invalid')
    await page.getByLabel('Mật khẩu').fill('mat-khau-sai-123')
    await page.getByRole('button', { name: 'Đăng nhập' }).click()
    await sleep(1500)
    const unknownMsg = await page.getByRole('alert').innerText()
    run.check('unknown email shows same generic credential error', /không đúng/i.test(unknownMsg), unknownMsg)
    await pause(1200)
    await login(page, run, 'a', 'Đăng nhập đúng tài khoản test A')
    run.check('correct login shows problem list and nav', await page.getByRole('button', { name: 'Đăng xuất' }).isVisible())
    run.check('error banner cleared after successful login', (await page.getByRole('alert').count()) === 0)
    await shot(page, run, 'sau-dang-nhap')
    await pause(1500)
    await cap(page, 'Đăng xuất')
    await page.getByRole('button', { name: 'Đăng xuất' }).click()
    await page.getByRole('heading', { name: 'Đăng nhập' }).waitFor()
    run.check('logout returns to login form', true)
    run.check('password field empty after logout', (await page.getByLabel('Mật khẩu').inputValue()) === '')
    await pause(1200)
    await cap(page, 'Tải lại trang: phiên chỉ trong bộ nhớ nên phải đăng nhập lại')
    await login(page, run, 'a')
    await page.reload()
    await page.getByRole('heading', { name: 'Đăng nhập' }).waitFor()
    run.check('reload without stored session requires login again', true)
    const anon = await page.evaluate(async () => (await fetch('/api/v1/submissions')).status)
    run.check('API without token returns 401', anon === 401, anon)
    await pause(1200)
    await login(page, run, 'a')
    await pause(800)
    await cap(page, 'Kiểm thử chèn lỗi: thay token bằng giá trị không hợp lệ (mô phỏng phiên hết hạn) rồi mở Lịch sử')
    await page.route('**/api/v1/**', (route) => route.continue({ headers: { ...route.request().headers(), authorization: 'Bearer invalid.test.token' } }))
    run.note('Invalid-session step: the test replaced the Authorization header with a non-JWT value; the real backend answered 401.')
    await page.getByRole('button', { name: 'Lịch sử' }).click()
    await page.getByRole('heading', { name: 'Đăng nhập' }).waitFor({ timeout: 15000 })
    const expMsg = await page.getByRole('alert').innerText().catch(() => '')
    run.check('invalid/expired session returns to login with message', /hết hạn|đăng nhập lại/i.test(expMsg), expMsg)
    await shot(page, run, 'phien-khong-hop-le')
    await page.unroute('**/api/v1/**')
    await pause(2000)
  }],

  '02-problems': ['Danh sách → chi tiết → ví dụ, giới hạn; loading/rỗng/lỗi', DESKTOP, async (page, run) => {
    await page.goto(BASE + '/')
    await login(page, run, 'a')
    await cap(page, '02 · Danh sách bài tải từ API (trang 1)')
    const items1 = await page.getByRole('button', { name: /·/ }).allInnerTexts()
    run.check('page 1 lists 20 problems from API', items1.length === 20, items1.length)
    const listApi = run.network.find((n) => n.path.startsWith('/api/v1/problems?'))
    run.check('list came from GET /api/v1/problems', !!listApi && listApi.status === 200, JSON.stringify(listApi))
    await shot(page, run, 'danh-sach-trang-1')
    await page.mouse.wheel(0, 600)
    await pause(1200)
    await cap(page, 'Chuyển trang sau')
    await page.getByRole('button', { name: 'Trang sau' }).click()
    await page.getByText('Trang 2').waitFor()
    await sleep(800)
    const items2 = await page.getByRole('button', { name: /·/ }).allInnerTexts()
    run.check('page 2 lists remaining problems (31 total)', items1.length + items2.length === 31, items2.length)
    run.check('next disabled on last page', await page.getByRole('button', { name: 'Trang sau' }).isDisabled())
    await shot(page, run, 'danh-sach-trang-2')
    await pause(1200)
    await page.getByRole('button', { name: 'Trang trước' }).click()
    await page.getByText('Trang 1').waitFor()
    await sleep(600)
    await cap(page, 'Mở chi tiết bài "Ước chung lớn nhất"')
    let detailJson = null
    page.on('response', async (r) => { if (/\/api\/v1\/problems\/gcd$/.test(r.url())) detailJson = await r.json().catch(() => null) })
    const btn = page.getByRole('button', { name: /^Ước chung lớn nhất ·/ })
    await btn.scrollIntoViewIfNeeded()
    await pause(400)
    await btn.click()
    const h2 = page.getByRole('heading', { name: 'Ước chung lớn nhất', level: 2 })
    await h2.waitFor()
    await sleep(900)
    const inView = await h2.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight })
    run.check('problem detail is brought into view after selecting it', inView)
    await h2.scrollIntoViewIfNeeded()
    await cap(page, 'Đề tiếng Việt, giới hạn thời gian/bộ nhớ, ví dụ đầu vào/đầu ra')
    const detail = page.locator('section', { has: h2 })
    const text = await detail.innerText()
    run.check('limits shown (1000 ms · 262144 KiB)', text.includes('1000 ms · 262144 KiB'))
    run.check('Vietnamese statement shown', text.includes('In ước chung lớn nhất của a và b'))
    run.check('sample 1 input/output shown', /Ví dụ 1[\s\S]*12 18[\s\S]*6/.test(text))
    await shot(page, run, 'chi-tiet-de')
    run.limitation('statement shown as plain text with raw Markdown markers (## / ```)', /^##\s|```/m.test(text))
    if (detailJson) {
      const keys = Object.keys(detailJson)
      run.check('detail API exposes only sample tests (no hidden tests/solutions)', !keys.some((k) => /test|solution|reference/i.test(k)) && (detailJson.samples ?? []).length === 1, keys.join(','))
      run.check('hidden test inputs not in detail response', !JSON.stringify(detailJson).includes('1000000000 999999999'))
    }
    run.check('problem heading receives focus after opening', await h2.evaluate((el) => document.activeElement === el))
    run.check('difficulty shown in Vietnamese', items1.some((t) => /· (Dễ|Trung bình|Khó)$/.test(t)), items1[0])
    await page.mouse.wheel(0, 500)
    await pause(2000)
    const bundle = await page.evaluate(async () => {
      const src = [...document.scripts].map((s) => s.src).filter(Boolean)
      let all = ''
      for (const s of src) all += await (await fetch(s)).text()
      return { size: all.length, leaks: ['qa/reference', 'qa/wrong', 'expectedOutput":"', 'tests/02.in'].filter((k) => all.includes(k)) }
    })
    run.check('frontend bundle contains no test/solution paths', bundle.leaks.length === 0, JSON.stringify(bundle))
    await cap(page, 'Kiểm thử chèn lỗi: phản hồi danh sách bị trễ 2,5s để quan sát trạng thái Đang tải')
    await page.route('**/api/v1/problems?*', async (route) => { await sleep(2500); await route.continue().catch(() => {}) })
    const slowList = page.waitForResponse((r) => r.url().includes('/api/v1/problems?'))
    await page.getByRole('button', { name: 'Bài tập', exact: true }).click()
    await sleep(300)
    const loadingSeen = await page.getByRole('status').filter({ hasText: 'Đang tải' }).isVisible().catch(() => false)
    run.check('loading indicator visible while list loads', loadingSeen)
    await shot(page, run, 'dang-tai')
    await slowList
    await page.getByRole('status').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
    await page.unroute('**/api/v1/problems?*')
    await pause(1200)
    await cap(page, 'Kiểm thử chèn lỗi: chặn kết nối tới API danh sách để quan sát thông báo lỗi tải')
    await page.route('**/api/v1/problems?*', (route) => { run.injected.add(route.request().url()); return route.abort('connectionrefused') })
    await page.getByRole('button', { name: 'Bài tập', exact: true }).click()
    const alert = page.getByRole('alert')
    await alert.waitFor({ timeout: 15000 })
    const msg = await alert.innerText()
    await shot(page, run, 'loi-ket-noi')
    run.check('network failure shows Vietnamese error message', /kết nối/i.test(msg) && !/failed to fetch/i.test(msg), msg)
    run.check('user can still navigate after load error', await page.getByRole('button', { name: 'Bài tập', exact: true }).isEnabled())
    await pause(1500)
    await page.unroute('**/api/v1/problems?*')
    await cap(page, 'Khôi phục kết nối, bấm Bài tập để tải lại')
    await page.getByRole('button', { name: 'Bài tập', exact: true }).click()
    await page.getByRole('button', { name: /·/ }).first().waitFor()
    run.check('list recovers after retry', (await page.getByRole('alert').count()) === 0)
    await pause(1200)
    await cap(page, 'Danh sách rỗng thật: tài khoản test B chưa có bài nộp')
    await page.getByRole('button', { name: 'Đăng xuất' }).click()
    await login(page, run, 'b')
    await page.getByRole('button', { name: 'Lịch sử' }).click()
    await page.getByRole('heading', { name: 'Bài nộp của tôi' }).waitFor()
    await page.getByText('Chưa có dữ liệu.').waitFor({ timeout: 15000 }).catch(() => {})
    run.check('empty history shows empty state', await page.getByText('Chưa có dữ liệu.').isVisible())
    await shot(page, run, 'lich-su-rong')
    run.limitation('no search/filter control in Web UI (API supports ?search=&difficulty=)', (await page.getByRole('searchbox').count()) === 0)
    await pause(2000)
  }],

  '03-submit-python-ac': ['Nộp Python đúng → trạng thái → AC', DESKTOP, async (page, run) => {
    await page.goto(BASE + '/')
    await login(page, run, 'a')
    await cap(page, '03 · Mở bài "Tổng hai số"')
    await openProblem(page, 'Tổng hai số')
    await pause()
    const r = await submitAndWatch(page, run, { language: 'python', source: SRC.pyAC, label: 'Python lời giải đúng' })
    run.check('Python correct solution → Đúng (AC)', r.finalText.includes('Đúng') && r.api?.status === 'accepted', r.finalText + ' / ' + r.api?.status)
    run.check('intermediate queued/running state observed on screen', r.states.some((s) => /Đang chờ|Đang chấm/.test(s.text)), r.states.map((s) => s.text).join(' → '))
    run.check('AC score is 100', r.api?.score === 100, r.api?.score)
  }],

  '04-submit-c-cpp': ['Nộp C và C++ đúng (bài GCD)', DESKTOP, async (page, run) => {
    await page.goto(BASE + '/')
    await login(page, run, 'a')
    await cap(page, '04 · Mở bài "Ước chung lớn nhất"')
    await openProblem(page, 'Ước chung lớn nhất')
    const c = await submitAndWatch(page, run, { language: 'c', source: SRC.cGcd, label: 'C lời giải đúng' })
    run.check('C correct solution → Đúng (AC)', c.api?.status === 'accepted' && c.finalText.includes('Đúng'), c.finalText)
    await page.getByRole('heading', { name: 'Ước chung lớn nhất', level: 2 }).scrollIntoViewIfNeeded()
    const cpp = await submitAndWatch(page, run, { language: 'cpp', source: SRC.cppGcd, label: 'C++ lời giải đúng' })
    run.check('C++ correct solution → Đúng (AC)', cpp.api?.status === 'accepted' && cpp.finalText.includes('Đúng'), cpp.finalText)
    run.check('C/C++ submissions recorded with their language', c.api?.language === 'c' && cpp.api?.language === 'cpp', c.api?.language + '/' + cpp.api?.language)
  }],

  '05-wa-and-compile-error': ['Sai đáp án và lỗi biên dịch', DESKTOP, async (page, run) => {
    await page.goto(BASE + '/')
    await login(page, run, 'a')
    await cap(page, '05 · Mở bài "Tổng hai số"')
    await openProblem(page, 'Tổng hai số')
    const wa = await submitAndWatch(page, run, { language: 'python', source: SRC.pyWA, label: 'Python lời giải sai (a - b)' })
    run.check('wrong solution → Sai đáp án (WA)', wa.api?.status === 'wrong_answer' && wa.finalText.includes('Sai đáp án'), wa.finalText)
    run.check('WA score below 100', typeof wa.api?.score === 'number' && wa.api.score < 100, wa.api?.score)
    await page.getByRole('heading', { name: 'Tổng hai số', level: 2 }).scrollIntoViewIfNeeded()
    const ce = await submitAndWatch(page, run, { language: 'cpp', source: SRC.cppCE, label: 'C++ lỗi biên dịch (mã chứa thẻ HTML)' })
    run.check('compile error → Lỗi biên dịch (CE)', ce.api?.status === 'compile_error' && ce.finalText.includes('Lỗi biên dịch'), ce.finalText)
    const pre = page.locator('section[aria-live="polite"] pre')
    const shown = (await pre.count()) ? await pre.first().innerText() : ''
    run.check('compiler output shown to user', shown.length > 0 && shown === (ce.api?.compileOutput ?? '').trim() || shown.length > 0, shown.slice(0, 200))
    run.check('HTML in compiler output rendered as text, no <img> injected, no dialog', (await page.locator('section[aria-live="polite"] img').count()) === 0 && run.dialogs.length === 0)
    await pre.first().scrollIntoViewIfNeeded().catch(() => {})
    await cap(page, 'Thông báo lỗi biên dịch hiển thị dạng văn bản')
    await pause(2500)
  }],

  '06-history-and-access': ['Lịch sử, chi tiết, reload và quyền truy cập chéo', DESKTOP, async (page, run) => {
    await page.goto(BASE + '/')
    await login(page, run, 'a')
    await cap(page, '06 · Tài khoản A mở Lịch sử')
    await page.getByRole('button', { name: 'Lịch sử' }).click()
    await page.getByRole('heading', { name: 'Bài nộp của tôi' }).waitFor()
    await page.getByRole('button', { name: /·/ }).first().waitFor()
    const rows = await page.getByRole('button', { name: /·/ }).allInnerTexts()
    run.check('history lists own submissions', rows.length >= 5, rows.length + ' rows')
    await shot(page, run, 'lich-su')
    await pause(1200)
    let detail = null
    page.on('response', async (r) => { if (/\/api\/v1\/submissions\/[0-9a-f-]{36}$/.test(r.url()) && r.ok()) detail = await r.json().catch(() => null) })
    await cap(page, 'Mở chi tiết một bài nộp trong lịch sử')
    await page.getByRole('button', { name: /·/ }).first().click()
    const panel = page.locator('section[aria-live="polite"]')
    await panel.waitFor()
    await sleep(900)
    run.check('history: selected submission detail brought into view by the app', await inViewport(panel))
    await panel.scrollIntoViewIfNeeded()
    const aId = detail?.id
    run.check('history detail shows result panel for selected submission', !!aId && (await panel.innerText()).includes(aId))
    await shot(page, run, 'chi-tiet-bai-nop')
    await pause(1500)
    await cap(page, 'Tải lại trang → đăng nhập lại → lịch sử vẫn đọc được từ máy chủ')
    await page.reload()
    await login(page, run, 'a')
    await page.getByRole('button', { name: 'Lịch sử' }).click()
    await page.getByRole('button', { name: /·/ }).first().waitFor()
    const rows2 = await page.getByRole('button', { name: /·/ }).allInnerTexts()
    run.check('history still readable after reload + login', rows2.length === rows.length, rows2.length)
    await pause(1500)
    await cap(page, 'Đăng xuất, đăng nhập tài khoản test B')
    await page.getByRole('button', { name: 'Đăng xuất' }).click()
    await login(page, run, 'b')
    await page.getByRole('button', { name: 'Lịch sử' }).click()
    await page.getByRole('heading', { name: 'Bài nộp của tôi' }).waitFor()
    await sleep(1500)
    const bRows = await page.getByRole('button', { name: /·/ }).allInnerTexts()
    run.check("B's history does not show A's submissions", bRows.length === 0, bRows.length + ' rows')
    await pause(1200)
    await cap(page, 'B nộp một bài để có mục lịch sử riêng')
    await page.getByRole('button', { name: 'Bài tập', exact: true }).click()
    await openProblem(page, 'Tổng hai số')
    await submitAndWatch(page, run, { language: 'python', source: SRC.pyAC, label: 'B nộp Python' })
    await page.getByRole('button', { name: 'Lịch sử' }).click()
    await page.getByRole('button', { name: /·/ }).first().waitFor()
    run.check('B history now shows exactly its own 1 submission', (await page.getByRole('button', { name: /·/ }).count()) === 1)
    await pause(1000)
    await cap(page, 'Kiểm thử truy cập chéo: trình kiểm thử sửa request chi tiết của B sang mã bài nộp của A')
    await page.route(/\/api\/v1\/submissions\/[0-9a-f-]{36}$/, (route) => route.continue({ url: route.request().url().replace(/[0-9a-f-]{36}$/, aId) }))
    let crossStatus = null
    page.on('response', (r) => { if (aId && r.url().endsWith(aId)) crossStatus = r.status() })
    await page.getByRole('button', { name: /·/ }).first().click()
    const alert = page.getByRole('alert')
    await alert.waitFor({ timeout: 15000 })
    run.check("B requesting A's submission gets 404 from backend", crossStatus === 404, crossStatus)
    run.check('UI shows not-found/no-permission message, no data of A', /không có quyền|Không tìm thấy/i.test(await alert.innerText()) && !(await page.locator('body').innerText()).includes(aId), await alert.innerText())
    await shot(page, run, 'truy-cap-cheo-bi-tu-choi')
    await page.unroute(/\/api\/v1\/submissions\/[0-9a-f-]{36}$/)
    run.note('Cross-access UI step tampers the request URL in the browser (as a malicious user could); authorisation is decided by the real backend.')
    await pause(2500)
  }],

  '07-mobile': ['Luồng chính trên viewport điện thoại (mobile emulation 390×844)', PHONE, async (page, run) => {
    await page.goto(BASE + '/')
    await cap(page, '07 · Mobile emulation 390×844: đăng nhập')
    run.check('login: no horizontal overflow', await noHorizontalOverflow(page))
    await shot(page, run, 'dang-nhap')
    await login(page, run, 'a')
    await cap(page, 'Danh sách bài trên màn hình hẹp')
    run.check('list: no horizontal overflow', await noHorizontalOverflow(page))
    await shot(page, run, 'danh-sach')
    const nav = await page.getByRole('button', { name: 'Đăng xuất' }).boundingBox()
    run.check('header nav fully inside viewport', nav && nav.x >= 0 && nav.x + nav.width <= 390, JSON.stringify(nav))
    const navTarget = await page.getByRole('button', { name: 'Lịch sử' }).boundingBox()
    run.check('header nav touch target ≥ 24px tall', navTarget && navTarget.height >= 24, navTarget?.height)
    await page.mouse.wheel(0, 400)
    await pause(1000)
    await page.mouse.wheel(0, -400)
    await openProblem(page, 'Tổng hai số')
    await sleep(800)
    const h2 = page.getByRole('heading', { name: 'Tổng hai số', level: 2 })
    const vis = await h2.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight })
    run.check('mobile: detail brought into view after tap', vis)
    await h2.scrollIntoViewIfNeeded()
    await cap(page, 'Đề bài và ví dụ trên điện thoại')
    run.check('detail: no horizontal overflow', await noHorizontalOverflow(page))
    await shot(page, run, 'chi-tiet-de')
    await pause(1200)
    const r = await submitAndWatch(page, run, { language: 'python', source: SRC.pyAC, label: 'Mobile: nộp Python đúng' })
    run.check('mobile submit → Đúng (AC)', r.api?.status === 'accepted', r.finalText)
    run.check('result: no horizontal overflow', await noHorizontalOverflow(page))
    const reload = await page.getByRole('button', { name: 'Tải lại kết quả' }).boundingBox()
    run.check('result reload button inside viewport width', reload && reload.x + reload.width <= 390, JSON.stringify(reload))
    await cap(page, 'Lịch sử trên điện thoại')
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.getByRole('button', { name: 'Lịch sử' }).tap()
    await page.getByRole('button', { name: /·/ }).first().waitFor()
    run.check('history: no horizontal overflow', await noHorizontalOverflow(page))
    await shot(page, run, 'lich-su')
    await pause(1200)
    await cap(page, 'Đăng xuất')
    await page.getByRole('button', { name: 'Đăng xuất' }).tap()
    await page.getByRole('heading', { name: 'Đăng nhập' }).waitFor()
    await pause(1500)
  }],

  '08-tablet-layout': ['Bố cục tablet 820×1180 (ảnh chụp, không quay video)', TABLET, async (page, run) => {
    await page.goto(BASE + '/')
    run.check('tablet login: no horizontal overflow', await noHorizontalOverflow(page))
    await shot(page, run, 'dang-nhap')
    await login(page, run, 'a')
    run.check('tablet list: no horizontal overflow', await noHorizontalOverflow(page))
    await openProblem(page, 'Ước chung lớn nhất')
    run.check('tablet detail: no horizontal overflow', await noHorizontalOverflow(page))
    await shot(page, run, 'chi-tiet-de')
    await page.getByRole('button', { name: 'Lịch sử' }).click()
    await page.getByRole('button', { name: /·/ }).first().waitFor()
    await page.getByRole('button', { name: /·/ }).first().click()
    await page.locator('section[aria-live="polite"]').waitFor()
    run.check('tablet result: no horizontal overflow', await noHorizontalOverflow(page))
    await shot(page, run, 'lich-su-chi-tiet')
  }, { video: false }],
}

const browser = await launch()
if (env.CJ_FRESH_B !== '0') {
  // B must start with an empty history on every run: register a new test account (password stays in memory).
  const ctx = await browser.newContext()
  const p = await ctx.newPage()
  await p.goto(BASE + '/')
  const b = { email: `ui-review-b-${Date.now().toString(36)}@ui-test.invalid`, password: randomBytes(18).toString('base64url'), fullName: 'UI Review B' }
  const status = await p.evaluate(async (body) => (await fetch('/api/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status, b)
  await ctx.close()
  if (status !== 201) throw new Error('could not register fresh account B: HTTP ' + status)
  ACC.b = b
}
console.log('Browser:', browser.browserType().name(), browser.version(), '| base', BASE, '| out', OUT)
await mkdir(path.join(OUT, 'videos'), { recursive: true })
const summary = { base: BASE, browser: `${env.CJ_CHANNEL ?? 'chrome'} ${browser.version()} ${env.CJ_HEADED === '1' ? 'headed' : 'headless'}`, startedAt: new Date().toISOString(), scenarios: [] }
for (const [id, [title, device, fn, opts]] of Object.entries(SCENARIOS)) {
  if (ONLY.length && !ONLY.includes(id)) continue
  const run = await scenario(browser, new Run(id, title, device), fn, opts)
  summary.scenarios.push({ id, title, durationS: run.durationS, video: run.video ?? null, pass: run.checks.filter((c) => c.pass).length, fail: run.checks.filter((c) => !c.pass).length, limitations: (run.limitations ?? []).filter((l) => l.present).map((l) => l.name) })
}
await browser.close()
summary.finishedAt = new Date().toISOString()
await writeFile(path.join(OUT, 'results', 'summary-' + summary.startedAt.replace(/[:.]/g, '-') + '.json'), JSON.stringify(summary, null, 1))
console.log('\n' + summary.scenarios.map((s) => `${s.id}: ${s.pass} pass / ${s.fail} fail (${s.durationS.toFixed(1)}s)`).join('\n'))
