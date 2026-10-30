import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    env: { SCRYPT_LOG_N: '14' },
    setupFiles: ['./tests/setup.ts'],
    exclude: ['tests/api.test.ts', 'node_modules/**', 'dist/**'],
    coverage: { reporter: ['text', 'html'] },
  },
});
