import { defineConfig } from 'vitest/config'

// Real-browser tests: WT_CHROMIUM=/path/to/chrome npm run test:e2e
export default defineConfig({
  test: { include: ['test/e2e/**/*.e2e.ts'], fileParallelism: false, testTimeout: 30_000 },
})
