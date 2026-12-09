// Screenshots of the real running UI at several viewports: login (incl. error), problem list
// (incl. empty search), workspace, AC / WA / CE results, history detail, user menu.
// Submissions are real (test account only); passwords and tokens are never logged.
import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
const env = process.env
const BASE = env.CJ_BASE_URL ?? 'https://cloudjudge.local:18443'
const OUT = path.resolve(env.CJ_OUT ?? 'snap')
const acc = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8')).a
const args = [`--host-resolver-rules=${env.CJ_HOST_MAP ?? 'MAP cloudjudge.local 127.0.0.1'}`]
if (env.CJ_SPKI) args.push(`--ignore-certificate-errors-spki-list=${env.CJ_SPKI}`)
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args })
const PY_AC = 'a, b = map(int, input().split())\nprint(a + b)\n'
const PY_WA = 'a, b = map(int, input().split())\nprint(a - b)\n'
const CPP_CE = ['#include <iostream>', 'int main() {', '    long long a, b;', '    std::cin >> a >> b;', '    std::cout << a + b << "\\n" // thiếu dấu chấm phẩy', '}', ''].join('\n')
const sizes = (env.CJ_SIZES ?? '1440x900,768x1024,390x844,360x780').split(',')
await mkdir(OUT, { recursive: true })
const report = []
for (const size of sizes) {
  const [width, height] = size.split('x').map(Number)
  const mobile = width < 1024 // below the lg breakpoint the workspace uses tabs
  const touch = width < 800
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch, locale: 'vi-VN' })
  const shot = async (name, full = true) => {
    await page.waitForTimeout(400)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    await page.screenshot({ path: path.join(OUT, `${size}-${name}.png`), fullPage: full, animations: 'disabled' })
    report.push(`${size} ${name} ${overflow > 1 ? 'OVERFLOW ' + overflow : 'ok'}`)
    console.log(report.at(-1))
  }
  const submit = async (language, source, name) => {
    if (mobile && (await page.getByRole('tab', { name: 'Mã nguồn' }).count())) await page.getByRole('tab', { name: 'Mã nguồn' }).click()
    await page.getByLabel('Ngôn ngữ').selectOption(language)
    await page.getByLabel('Trình soạn thảo mã nguồn').fill(source)
    const before = await page.getByText('Mã bài nộp:', { exact: false }).innerText().catch(() => '')
    await page.getByRole('button', { name: 'Nộp bài' }).click()
    // Wait for a new submission id, then for its verdict to be terminal (no pending note left).
    await page.waitForFunction((prev) => {
      const el = [...document.querySelectorAll('p, span, div')].find((n) => n.childElementCount === 0 && n.textContent.includes('Mã bài nộp:'))
      return el && el.textContent !== prev
    }, before.trim(), { timeout: 20000 })
    await page.getByText('Bài đang trong hàng đợi hoặc đang chấm', { exact: false }).waitFor({ state: 'detached', timeout: 90000 })
    await page.waitForTimeout(500)
    await shot(name)
  }

  await page.goto(BASE + '/')
  await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
  await shot('01-login', false)
  await page.getByLabel('Email').fill(acc.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill('mat-khau-sai-de-thu')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByRole('alert').waitFor()
  await shot('02-login-error', false)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(acc.password)
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByRole('heading', { name: 'Chinh phục từng dòng code' }).waitFor()
  await page.locator('table a:visible, ul a:visible').first().waitFor()
  await shot('03-problems')
  await page.getByLabel('Tìm bài tập theo tên').fill('khong-co-bai-nay-xyz')
  await page.getByText('Xoá bộ lọc').first().waitFor({ timeout: 10000 })
  await shot('04-problems-empty', false)

  await page.goto(BASE + '/#/problems/sample-sum')
  await page.getByRole('heading', { name: 'Tổng hai số', level: 1 }).waitFor()
  await shot('05-workspace')
  if (size === '1440x900' || size === '390x844') {
    await submit('python', PY_AC, '06-result-ac')
    if (size === '1440x900') {
      await submit('python', PY_WA, '07-result-wa')
      await submit('cpp', CPP_CE, '08-result-ce')
    }
  }
  await page.goto(BASE + '/#/history')
  await page.getByRole('heading', { name: 'Bài nộp của tôi' }).waitFor()
  await page.locator('table a:visible, ul a:visible').first().waitFor()
  await shot('09-history')
  await page.locator('table a:visible, ul a:visible').first().click()
  await page.getByText('Mã bài nộp:', { exact: false }).waitFor()
  await shot('10-history-detail')
  await page.getByRole('button', { name: /Tài khoản/ }).click()
  await page.getByRole('menuitem', { name: 'Đăng xuất' }).or(page.getByRole('button', { name: 'Đăng xuất' })).first().waitFor()
  await shot('11-user-menu', false)
  await page.close()
}
await browser.close()
console.log(report.some((r) => r.includes('OVERFLOW')) ? 'HAS OVERFLOW' : 'no horizontal overflow')
