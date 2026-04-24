import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1];
const isUserPagesRepo = repositoryName?.endsWith('.github.io');
const base = repositoryName ? (isUserPagesRepo ? '/' : `/${repositoryName}/`) : '/';

// Root index.html is a meta-refresh to /recovered/ so the deployed site shows
// the finished iOS-recovered UI. The React source rebuild lives behind dev.html
// so we can keep iterating on it without blocking the visible product.
export default defineConfig({
  base,
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        dev: fileURLToPath(new URL('./dev.html', import.meta.url)),
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4174,
  },
  preview: {
    host: '127.0.0.1',
    port: 4174,
  },
});
