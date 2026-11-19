import { defineConfig } from 'vitest/config';

// Browser-side unit tests: pure logic only (no network, no database, no React rendering).
// Kept apart from vite.config.ts because that file loads the server code.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // The speed test in patientSearch.test.ts measures real milliseconds. Running 33 worker
    // processes on an 8-core laptop starves it, so keep a few cores free for the test itself.
    maxWorkers: 4,
  },
});
