import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'pages' ? './' : '/',
  resolve: {
    alias: {
      '@fixtures': path.resolve(here, '../../fixtures'),
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(here, '../..')],
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:18787',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: mode === 'pages' ? 'dist-pages' : 'dist',
    emptyOutDir: true,
  },
}));
