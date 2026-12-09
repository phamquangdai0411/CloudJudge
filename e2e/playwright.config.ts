import { defineConfig, devices } from '@playwright/test'

// E2E chạy trên hệ thống THẬT đang chạy sẵn (không có mock): PostgreSQL + Redis + Backend + Frontend.
// Cách chạy: xem e2e/README.md. Không đặt mật khẩu ở đây; admin lấy từ biến môi trường.
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'vi-VN',
  },
  // E2E_CHANNEL=chrome dùng Google Chrome đã cài thay cho Chromium tải về (`npm run install:browsers`).
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {}) } }],
})
