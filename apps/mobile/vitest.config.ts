import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./tests/support/expo-fetch-mock.ts'],
    reporters: ['dot'],
    silent: 'passed-only',
    include: ['tests/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reportOnFailure: true,
      reporter: ['text-summary', 'json-summary', 'lcovonly', 'json'],
      reportsDirectory: './coverage',
      include: ['**/*.{js,jsx,ts,tsx}'],
      exclude: [
        'tests/**/*.test.{js,jsx,ts,tsx}',
        '**/*.test.{js,jsx,ts,tsx}',
        '**/__tests__/**',
        '**/*.d.ts',
        'vendor/**',
      ],
    },
  },
})
