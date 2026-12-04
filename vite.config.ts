import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    // В разработке /oneai повторяет релей из deploy/worker.mjs: ключ браузера в заголовке.
    proxy: {
      '/oneai': {
        target: 'https://api.oneaiapikey.com',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/oneai/, '/v1'),
      },
    },
  },
});
