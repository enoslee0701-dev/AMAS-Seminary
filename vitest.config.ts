import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: false,
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'server/**/*.{test,spec}.mjs'],
    setupFiles: ['./vitest.setup.ts'],
  },
});
