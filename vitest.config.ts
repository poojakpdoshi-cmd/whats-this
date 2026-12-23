import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Build dist/ once before any test file runs: the CLI and MCP tests start it as a real program.
    globalSetup: ['test/build-once.ts'],
  },
})
