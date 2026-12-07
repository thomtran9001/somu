import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 'prompt': phiên bản mới chỉ kích hoạt khi người dùng bấm "Cập nhật" -> không mất dữ liệu đang nhập
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'offline.html', 'logo.png'],
      manifest: {
        id: '/',
        name: 'Cổng Siêm Riệp — Vận hành vườn cao su',
        short_name: 'Siêm Riệp',
        description: 'Báo công, chốt công, sổ mủ, phiếu giao nhận — dùng được khi không có mạng',
        lang: 'vi',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#143d2b',
        theme_color: '#1f6b45',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2,webmanifest}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: '/index.html',
        // Không bao giờ phục vụ API từ cache Service Worker (dữ liệu nhạy cảm, luôn đi qua IndexedDB + sync)
        navigateFallbackDenylist: [/^\/v1\//, /^\/healthz/],
        runtimeCaching: [{ urlPattern: /\/v1\//, handler: 'NetworkOnly' }],
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: { '/v1': { target: process.env.API_PROXY ?? 'http://127.0.0.1:3000', changeOrigin: true } },
  },
  preview: {
    proxy: { '/v1': { target: process.env.API_PROXY ?? 'http://127.0.0.1:3000', changeOrigin: true } },
  },
  build: { target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 1500 },
});
