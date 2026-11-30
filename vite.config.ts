import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // In development the save service runs beside Vite with `npx wrangler dev`.
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any);
