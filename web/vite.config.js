import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.API_URL || 'http://api:4000';

// Host allowlist: the platform supplies the sandbox domain (the Host header the
// preview proxy forwards) and the extra-host list Vite understands. Keep the
// allowlist narrow — never a blanket wildcard.
const extraHosts = (process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS || '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);
const sandboxDomain = (process.env.BASE44_SANDBOX_HOST_DOMAIN || '').trim();
const allowedHosts = [
  'localhost',
  '127.0.0.1',
  ...extraHosts,
  ...(sandboxDomain ? [`.${sandboxDomain}`] : []),
];

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: false,
        ws: false,
      },
    },
    watch: {
      usePolling: true,
      interval: 400,
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
