// Chụp tab "Vận hành trực tiếp" của admin trên dữ liệu thật của cụm lab (desktop).
// Dùng: CJ_ACCOUNTS=<file tài khoản lab> node qa/ui-review/ops-live-shots.mjs
// Ảnh: artifacts/ui-review/ops-live/screenshots/ (gitignored). Không chụp/ghi mật khẩu, token.
import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const env = process.env
const BASE = env.CJ_BASE_URL ?? 'http://localhost:5173'
const OUT = env.CJ_OUT ?? path.resolve('artifacts/ui-review/ops-live/screenshots')
const accounts = JSON.parse(await readFile(env.CJ_ACCOUNTS, 'utf8'))
await mkdir(OUT, { recursive: true })

const browser = await chromium.launch({ channel: env.CJ_CHANNEL ?? 'chrome', headless: true, args: ['--lang=vi-VN'] })
const context = await browser.newContext({ viewport: { width: Number(env.CJ_WIDTH ?? 1440), height: 900 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' })
const page = await context.newPage()
const shot = async (name, full = false) => {
  await page.screenshot({ path: path.join(OUT, name), fullPage: full })
  console.log('ảnh', name)
}

await page.goto(BASE + '/#/admin/ops')
await page.getByLabel('Email').fill(accounts.admin.email)
await page.getByLabel('Mật khẩu', { exact: true }).fill(accounts.admin.password)
await page.locator('form button[type=submit]').click()
await page.getByText('Đang cập nhật trực tiếp').waitFor({ timeout: 30000 })
await page.getByRole('figure', { name: 'CPU theo thành phần' }).waitFor({ timeout: 30000 })
await page.waitForTimeout(1500)
await shot('01-tong-quan.png')
await shot('02-toan-trang.png', true)

const cpu = page.getByRole('figure', { name: 'CPU theo thành phần' })
await cpu.scrollIntoViewIfNeeded()
const box = await cpu.locator('svg').boundingBox()
if (box) await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5)
await page.waitForTimeout(400)
await cpu.screenshot({ path: path.join(OUT, '03-bieu-do-cpu-hover.png') })

const feed = page.getByRole('heading', { name: 'Dòng sự kiện' }).locator('xpath=ancestor::section[1]')
await feed.getByRole('button', { name: 'Gatekeeper' }).click()
await feed.scrollIntoViewIfNeeded()
await feed.screenshot({ path: path.join(OUT, '04-su-kien-gatekeeper.png') })
const vault = page.getByRole('heading', { name: 'Vault' }).locator('xpath=ancestor::section[1]')
await vault.screenshot({ path: path.join(OUT, '05-vault.png') })
await browser.close()
