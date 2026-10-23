import { defineConfig } from 'vitest/config';

// Browser-side unit tests: pure logic only (no network, no database, no React rendering).
// Kept apart from vite.config.ts because that file loads the server code.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
