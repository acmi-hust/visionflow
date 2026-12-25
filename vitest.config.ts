import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Only our workspaces: benchmarks/ has its own test runner.
    include: ['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
    // Dummy URLs so unit tests can import API modules without a local .env or running DB.
    env: {
      MONGODB_URI: 'mongodb://127.0.0.1:27018/visionflow-test',
      REDIS_URL: 'redis://127.0.0.1:6380',
      JWT_SECRET: 'visionflow-test-jwt-secret-must-be-32-chars',
    },
  },
})
