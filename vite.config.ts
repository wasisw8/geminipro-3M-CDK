import { defineConfig, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

const v2Proxy: Record<string, ProxyOptions> = {
  '/api-v2': {
    target: 'https://get-gemini.lemonycoconut.chatgpt.site',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api-v2/, '/api'),
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq) => {
        proxyReq.removeHeader('origin');
        proxyReq.removeHeader('referer');
      });
    },
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: true,
    proxy: v2Proxy,
  },
  preview: {
    allowedHosts: true,
    proxy: v2Proxy,
  },
});
