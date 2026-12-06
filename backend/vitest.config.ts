import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Test tích hợp dùng chung một CSDL (xoá schema mỗi lần dựng harness) -> chạy tuần tự từng file
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
