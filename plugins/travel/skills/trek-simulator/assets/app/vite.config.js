import { defineConfig } from 'vite';
export default defineConfig({
  server: { hmr: false, port: 5173, host: '127.0.0.1', watch: { ignored: ['**/public/data/**', '**/data-raw/**', '**/shots/**'] } },
  build: { copyPublicDir: false, target: 'esnext', chunkSizeWarningLimit: 4000 }, // the map data stays in public/, server.mjs serves both
  worker: { format: 'es' },
});
