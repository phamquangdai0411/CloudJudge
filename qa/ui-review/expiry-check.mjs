// Real session-expiry check: log in, type a draft, keep the page idle until the JWT
// (JWT_EXPIRES_IN, 1h in the lab) has expired on the server, then use the UI. No token tampering.
// Screenshots only (no video). Never logs passwords or tokens.
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'https://cloudjudge.local:18443'
const OUT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review/redesign/session-expiry')
const WAIT_MIN = Number(env.CJ_EXPIRY_WAIT_MIN ?? 61)
const acc = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8')).a
const DRAFT = 'print("ban nhap chua nop")'
const args = [`--host-resolver-rules=${env.CJ_HOST_MAP ?? 'MAP cloudjudge.local 127.0.0.1'}`]
if (env.CJ_SPKI) args.push(`--ignore-certificate-errors-spki-list=${env.CJ_SPKI}`)
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' })
const shots = path.join(OUT, 'screenshots')
await mkdir(shots, { recursive: true })
await mkdir(path.join(OUT, 'results'), { recursive: true })
const statuses = []
page.on('response', (r) => r.url().includes('/api/v1/') && statuses.push({ at: new Date().toISOString(), path: new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, ':id'), status: r.status() }))
const login = async () => {
  await page.getByLabel('Email').fill(acc.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(acc.password)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).waitFor({ timeout: 15000 })
}
const result = { browser: browser.version(), waitMinutes: WAIT_MIN, checks: [] }
const check = (name, pass, detail = '') => result.checks.push({ name, pass: !!pass, detail })
await page.goto(BASE + '/#/problems/sample-sum')
await login()
const editor = page.getByLabel('Trình soạn thảo mã nguồn')
await editor.fill(DRAFT)
result.loggedInAt = new Date().toISOString()
await page.screenshot({ path: path.join(shots, 'expiry-1-logged-in-with-draft.png') })
console.log('logged in at', result.loggedInAt, '- waiting', WAIT_MIN, 'min')
await new Promise((r) => setTimeout(r, WAIT_MIN * 60000))
result.actedAt = new Date().toISOString()
await page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', { name: 'Lịch sử' }).click()
const back = await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor({ timeout: 20000 }).then(() => true, () => false)
const msg = await page.getByRole('alert').innerText().catch(() => '')
await page.screenshot({ path: path.join(shots, 'expiry-2-after-expiry.png') })
check('server rejected expired JWT with 401', statuses.some((s) => s.at >= result.actedAt && s.status === 401))
check('UI returned to login form', back)
check('login form shows session-expired message', /hết hạn/i.test(msg), msg)
await login()
await page.goto(BASE + '/#/problems/sample-sum')
const kept = await editor.inputValue().catch(() => '')
await page.screenshot({ path: path.join(shots, 'expiry-3-relogin-draft-kept.png') })
check('same user re-login keeps the unsent draft in memory', kept === DRAFT)
result.responses = statuses
await writeFile(path.join(OUT, 'results', 'session-expiry.json'), JSON.stringify(result, null, 1))
console.log(JSON.stringify(result.checks))
await browser.close()
