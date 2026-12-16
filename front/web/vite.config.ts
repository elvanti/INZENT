import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { tokens } from '@inzent/design-tokens';
import { stripApiOrigin } from '../../tooling/csp-check/api-origin.mjs';

// PWA: 앱 셸(정적 자산)만 precache 한다.
// API·민감 데이터는 서비스워커가 절대 캐시하지 않는다: runtimeCaching 을 두지 않고, 탐색 폴백에서 /v1/ 을 제외한다.
// 개발: /v1 을 로컬 API(back/api, 기본 127.0.0.1:8080)로 프록시 — 같은 출처라 refresh 쿠키(__Host-rt)·Origin 검사가 운영과 같게 동작
const API_TARGET = process.env.BZ_DEV_API ?? 'http://127.0.0.1:8080';

// 미리보기(빌드 산출물)에는 배포와 같은 보안 헤더(security-headers.json, TASK-097)를 걸어 CSP 위반을 로컬에서 잡는다.
// 같은 출처 프록시라 {API_ORIGIN}은 비우고, http 로컬이라 HSTS·upgrade-insecure-requests만 뺀다. dev 서버는 HMR 때문에 걸지 않는다.
const securityHeaders = JSON.parse(readFileSync(new URL('./security-headers.json', import.meta.url), 'utf8')) as Record<
  string,
  string
>;
const previewHeaders = Object.fromEntries(
  Object.entries(securityHeaders)
    .filter(([k]) => !k.startsWith('$') && k !== 'Strict-Transport-Security')
    .map(([k, v]) => [
      k,
      k === 'Content-Security-Policy' ? stripApiOrigin(v).replace(/;\s*upgrade-insecure-requests/, '') : v,
    ]),
);

export default defineConfig({
  server: { proxy: { '/v1': { target: API_TARGET, changeOrigin: false } } },
  preview: { headers: previewHeaders, proxy: { '/v1': { target: API_TARGET, changeOrigin: false } } },
  // CSP font-src 'self' 는 data: 를 막는다. 폰트(woff2)는 base64 인라인하지 않고 항상 파일로 낸다.
  build: { assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined) },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'theme-color-meta',
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: { name: 'theme-color', content: tokens.color.light.bgInteractivePrimary },
          injectTo: 'head' as const,
        },
      ],
    },
    VitePWA({
      registerType: 'prompt',
      injectRegister: false, // 등록은 src/app/PwaUpdatePrompt.tsx 가 직접 한다
      manifest: {
        name: 'INZENT',
        short_name: 'INZENT',
        description: '보험 청구 관리',
        lang: 'ko',
        display: 'standalone',
        start_url: '/',
        theme_color: tokens.color.light.bgInteractivePrimary,
        background_color: tokens.color.light.bgSecondary,
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        // API 경로는 /v1 하나다(back/api). 예전 /api/ 항목은 TASK-020 골격 때의 가정이라 뺐다(R13)
        navigateFallbackDenylist: [/^\/v1\//],
        runtimeCaching: [],
        // 상담 일정 알림(웹 푸시): 알림 받기·누르기 처리(public/push-sw.js, 같은 출처)
        importScripts: ['push-sw.js'],
      },
    }),
  ],
});
