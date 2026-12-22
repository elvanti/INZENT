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

// UI v2(2026-12-22 사용자 결정): 같은 코드에서 한 번 더 빌드해 /uiv2/ 아래에 둔다(한 컨테이너, 두 화면).
//   vite build                → v1, dist/        (루트 /)
//   vite build --mode uiv2    → v2, dist/uiv2/   (화면·레이아웃이 다른 앱. API·흐름·로직은 features 를 같이 쓴다)
// v2 는 public/ 을 다시 복사하지 않는다: 글꼴·카카오 SDK·아이콘은 루트(v1 빌드가 낸 /fonts·/vendor·/yuzu.svg)를 같이 쓴다.
const UIV2_BASE = '/uiv2/';

export default defineConfig(({ mode }) => {
  const v2 = mode === 'uiv2';
  return {
    base: v2 ? UIV2_BASE : '/',
    publicDir: v2 ? false : 'public',
    server: { proxy: { '/v1': { target: API_TARGET, changeOrigin: false } } },
    preview: { headers: previewHeaders, proxy: { '/v1': { target: API_TARGET, changeOrigin: false } } },
    // CSP font-src 'self' 는 data: 를 막는다. 폰트(woff2)는 base64 인라인하지 않고 항상 파일로 낸다.
    build: {
      assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
      // v2 는 v1 산출물(dist/) 안에 넣는다. v1 빌드가 먼저 dist/ 를 비운다
      ...(v2 ? { outDir: 'dist/uiv2', emptyOutDir: true } : {}),
    },
    plugins: [
      // v2 는 INZENT 이름을 쓰지 않는다(가칭 yuzu)
      v2 && {
        name: 'uiv2-title',
        transformIndexHtml: (html: string) =>
          html.replace('<title>INZENT</title>', '<title>yuzu</title>').replace('href="/icon.svg"', 'href="/yuzu.svg"'),
      },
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
          name: v2 ? 'yuzu' : 'INZENT',
          short_name: v2 ? 'yuzu' : 'INZENT',
          description: '보험 청구 관리',
          lang: 'ko',
          display: 'standalone',
          start_url: v2 ? UIV2_BASE : '/',
          scope: v2 ? UIV2_BASE : '/',
          theme_color: tokens.color.light.bgInteractivePrimary,
          background_color: tokens.color.light.bgSecondary,
          icons: [{ src: v2 ? '/yuzu.svg' : '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
        },
        workbox: {
          // v2 는 새 버전 안내 화면이 없다: 배포 뒤 다음 새로고침에 바로 새 화면이 나오게 한다
          ...(v2 ? { skipWaiting: true, clientsClaim: true } : {}),
          globPatterns: ['**/*.{js,css,html,svg,woff2}'],
          // API 경로는 /v1 하나다(back/api). 예전 /api/ 항목은 TASK-020 골격 때의 가정이라 뺐다(R13)
          // v1(범위 /)의 서비스워커가 /uiv2/ 화면 요청을 v1 셸로 바꿔치지 않게 뺀다. v2 서비스워커는 범위가 /uiv2/ 라 /v1/ 만 본다
          navigateFallbackDenylist: v2 ? [/^\/v1\//] : [/^\/v1\//, /^\/uiv2(\/|$)/],
          runtimeCaching: [],
          // 상담 일정 알림(웹 푸시): 알림 받기·누르기 처리(public/push-sw.js, 같은 출처)
          // v2 는 public 을 복사하지 않으므로 루트의 같은 파일을 읽는다
          importScripts: [v2 ? '/push-sw.js' : 'push-sw.js'],
        },
      }),
    ],
  };
});
