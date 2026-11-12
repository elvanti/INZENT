import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { tokens } from '@bozone/design-tokens';

// PWA: 앱 셸(정적 자산)만 precache 한다.
// API·민감 데이터는 서비스워커가 절대 캐시하지 않는다: runtimeCaching 을 두지 않고, 탐색 폴백에서 /api/ 를 제외한다.
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'theme-color-meta',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { name: 'theme-color', content: tokens.color.light.primary }, injectTo: 'head' as const },
      ],
    },
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'bozone',
        short_name: 'bozone',
        description: '보험 청구 관리',
        lang: 'ko',
        display: 'standalone',
        start_url: '/',
        theme_color: tokens.color.light.primary,
        background_color: tokens.color.light.bgCanvas,
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
      },
    }),
  ],
});
