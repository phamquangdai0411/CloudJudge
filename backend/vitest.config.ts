import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Test tích hợp dùng chung một CSDL (xoá schema mỗi lần dựng harness) -> chạy tuần tự từng file
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    // npm run test:coverage -w backend (tiêu chí 2.6: ≥ 70% dòng cho auth/problems; cần TEST_* để chạy test tích hợp)
    coverage: { provider: 'v8', include: ['src/**'], reporter: ['text', 'json-summary'] },
  },
});
