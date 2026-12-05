import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The sandbox preview reaches this dev server through a rotating hostname.
// Only widen the host allowlist inside the sandbox preview (BASE44_PREVIEW_MODE=1).
const previewMode = process.env.BASE44_PREVIEW_MODE === '1';
const sandboxDomain = process.env.BASE44_SANDBOX_HOST_DOMAIN || '';

const allowedHosts = ['localhost', '127.0.0.1'];
if (previewMode && sandboxDomain) allowedHosts.push(`.${sandboxDomain}`);

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: Number(process.env.PORT || 3000),
    strictPort: true,
    allowedHosts,
    proxy: {
      '/api': {
        target: process.env.API_URL || 'http://api:4000',
        changeOrigin: false,
      },
    },
    watch: {
      usePolling: process.env.CHOKIDAR_USEPOLLING === 'true',
      interval: 400,
    },
  },
});
