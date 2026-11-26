# FIX preflight + PWA 업데이트 안내

변경: front/web/src/app/global.css(preflight layer(base) 추가, 전역 요소 규칙을 @layer base로), vite.config.ts(registerType 'prompt', injectRegister false), src/app/PwaUpdateNotice.tsx(표시), PwaUpdatePrompt.tsx(등록·1시간 업데이트 확인·SKIP_WAITING·controllerchange 후 reload), main.tsx 연결, test/pwa-update.test.tsx.
결정: virtual:pwa-register/react는 workbox-window(미설치 의존성) 필요 -> 승인 없이 추가하지 않고 navigator.serviceWorker로 직접 등록(PROD만).
미확인: preflight로 구 CSS Modules 화면(목록 점·제목 크기) 시각 점검 안 함. SW 실제 동작은 스테이징 확인 필요.
