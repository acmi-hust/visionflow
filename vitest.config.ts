import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Only our workspaces: benchmarks/ has its own test runner.
    include: ['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
  },
})
