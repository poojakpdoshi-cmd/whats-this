import { defineConfig } from 'vitest/config'

// Real-browser tests: WT_CHROMIUM=/path/to/chrome npm run test:e2e
// They fail on purpose when no browser is set, instead of being skipped.
export default defineConfig({
  test: {
    include: ['test/e2e/**/*.e2e.ts'],
    globalSetup: ['test/e2e/need-browser.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
})
