import { defineConfig } from 'vite';
// base './' so that the build also runs from a folder; no hot reload, which would restart the light in the middle of a test
export default defineConfig({ base: './', server: { port: 5173, host: '127.0.0.1', hmr: false }, build: { target: 'es2022' } });
