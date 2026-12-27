import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    // `.next` holds the production build, whose standalone output copies src
    // (including *.test.ts) — running those duplicates every test.
    exclude: ['**/node_modules/**', '**/dist/**', '**/.claude/**', '**/.git/**', '**/.next/**'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
