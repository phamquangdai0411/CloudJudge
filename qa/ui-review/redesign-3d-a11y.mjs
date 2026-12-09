// Keyboard and motion checks of the 3D redesign in real Chrome against the lab API (no screenshots).
// - account menu: opens from the keyboard, Esc closes it and returns focus to the button
// - archive dialog: focus moves inside, Tab stays inside (trap), Esc cancels without a request, focus returns
// - prefers-reduced-motion: no running animations on the sky, art or reveal elements
// - hidden tab: <html data-paused> is set so CSS animations pause
// - phones / coarse pointer: far cloud layer hidden, drift animation off
// Env: CJ_ACCOUNTS, CJ_COURSE_CODE, CJ_BASE_URL (default http://127.0.0.1:5173), CJ_OUT (default artifacts/ui-review/redesign-3d)
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'http://127.0.0.1:5173'
const ROOT = path.resolve(env.CJ_OUT ?? 'artifacts/ui-review/redesign-3d')
const ACC = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8'))
const CODE = env.CJ_COURSE_CODE
const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true })
const checks = []
const check = (name, pass, detail = '') => {
  checks.push({ name, pass: !!pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const focused = (page) => page.evaluate(() => {
  const el = document.activeElement
  return { tag: el?.tagName, name: el?.getAttribute('aria-label') || el?.textContent?.trim().slice(0, 40), inDialog: !!el?.closest('[role=dialog]') }
})
async function login(page, who) {
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Mật khẩu', { exact: true }).fill(who.password)
  await page.locator('form button[type=submit]').first().click()
  await page.getByRole('navigation', { name: 'Điều hướng chính' }).waitFor({ timeout: 20000 })
}

// ---- Keyboard: account menu and archive dialog (lecturer)
let page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' })
await page.goto(BASE + '/')
await login(page, ACC.lecturer)
const menuButton = page.getByRole('button', { name: /Tài khoản/ })
await menuButton.focus()
await page.keyboard.press('Enter')
const logoutItem = page.getByRole('button', { name: 'Đăng xuất' })
check('menu opens with Enter', await logoutItem.isVisible())
check('menu button reports aria-expanded=true', (await menuButton.getAttribute('aria-expanded')) === 'true')
await page.keyboard.press('Escape')
check('Esc closes the menu', !(await logoutItem.isVisible()))
check('focus returns to the menu button', /Tài khoản/.test((await focused(page)).name ?? ''))

await page.goto(BASE + '/#/teach')
await page.getByRole('link', { name: new RegExp(CODE) }).click()
await page.getByRole('heading', { name: /Sinh viên trong lớp/ }).waitFor()
let patches = 0
page.on('request', (r) => r.method() === 'PATCH' && patches++)
const archive = page.getByRole('button', { name: 'Lưu trữ lớp' })
await archive.focus()
await page.keyboard.press('Enter')
await page.getByRole('dialog').waitFor()
check('dialog is modal', (await page.getByRole('dialog').getAttribute('aria-modal')) === 'true')
check('focus moves into the dialog', (await focused(page)).inDialog)
let trapped = true
for (let i = 0; i < 6; i++) {
  await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab')
  if (!(await focused(page)).inDialog) trapped = false
}
for (let i = 0; i < 5; i++) {
  await page.keyboard.press('Tab')
  if (!(await focused(page)).inDialog) trapped = false
}
check('Tab / Shift+Tab stay inside the dialog', trapped)
await page.keyboard.press('Escape')
await page.getByRole('dialog').waitFor({ state: 'detached' })
check('Esc cancels the dialog without a PATCH request', patches === 0, `PATCH=${patches}`)
check('focus returns to "Lưu trữ lớp"', ((await focused(page)).name ?? '').includes('Lưu trữ lớp'))

// ---- Hidden tab pauses animations
const before = await page.evaluate(() => document.documentElement.hasAttribute('data-paused'))
await page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
  document.dispatchEvent(new Event('visibilitychange'))
})
const paused = await page.evaluate(() => ({
  attr: document.documentElement.hasAttribute('data-paused'),
  state: getComputedStyle(document.querySelector('.sky-cloud')).animationPlayState,
}))
check('hidden tab sets data-paused and pauses the cloud drift', !before && paused.attr && paused.state === 'paused', `play-state=${paused.state}`)
await page.close()

// ---- Reduced motion
const running = (p) => p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName ?? a.constructor.name))
page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' })
await page.goto(BASE + '/')
await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
await page.waitForTimeout(800)
const normal = await running(page)
check('default motion: sky and art animate', normal.length > 0, `${normal.length} running`)
await page.close()
page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN', reducedMotion: 'reduce' })
await page.goto(BASE + '/')
await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
await page.waitForTimeout(800)
const reduced = await running(page)
check('prefers-reduced-motion: no running animations', reduced.length === 0, reduced.slice(0, 5).join(', '))
await page.close()

// ---- Phone (Chrome mobile emulation, not a real phone)
page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'vi-VN' })
await page.goto(BASE + '/')
await page.getByRole('heading', { name: 'Chào mừng trở lại' }).waitFor()
const phone = await page.evaluate(() => ({
  far: getComputedStyle(document.querySelector('.sky-far')).display,
  drift: getComputedStyle(document.querySelector('.sky-cloud')).animationName,
}))
check('phone emulation: far cloud layer hidden, drift off', phone.far === 'none' && phone.drift === 'none', JSON.stringify(phone))
await page.close()

await browser.close()
await mkdir(path.join(ROOT, 'results'), { recursive: true })
await writeFile(path.join(ROOT, 'results', 'a11y-motion.json'), JSON.stringify({ base: BASE, browser: 'Google Chrome (Playwright, headless)', at: new Date().toISOString(), checks }, null, 1))
console.log(`${checks.filter((c) => c.pass).length}/${checks.length} đạt`)
