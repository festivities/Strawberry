import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: ['es2022', 'safari15'],
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8080',
      '/v4': 'http://127.0.0.1:8080',
      '/notice': 'http://127.0.0.1:8080',
      '/cherry': 'http://127.0.0.1:8080',
      '/ws': {
        target: 'ws://127.0.0.1:8080',
        ws: true,
      },
    },
  },
});
