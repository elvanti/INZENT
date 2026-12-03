// 내부 작업자 도구. 개발: /internal-api 를 로컬 admin-api(dev, 127.0.0.1:8081)로 넘긴다 — 배포와 같은 경로 모양.
// 배포(Vercel): VITE_ADMIN_API=https://bozone.subpa.kr/internal-api (다른 출처, admin-api 가 이 사이트 출처만 CORS 허용)
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const TARGET = process.env.BZ_DEV_ADMIN_API ?? 'http://127.0.0.1:8081';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: { '/internal-api': { target: TARGET, rewrite: (p) => p.replace(/^\/internal-api/, '') } },
  },
  // CSP font-src 'self': 글꼴은 파일로만 낸다
  build: { assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined) },
  plugins: [react()],
});
