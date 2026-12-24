import { defineConfig } from 'vitest/config';

// Key derivation is slow on purpose, so tests get more time than the default.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 20_000 } });
