# TASK-020 구현 메모: apps/web 골격

## 변경 파일
- `apps/web/**` 신규(package.json, tsconfig, vite.config.ts, index.html, public/icon.svg, src/, test/)
- 루트: `pnpm-lock.yaml`, `vitest.config.mjs`(include 에 `apps/*/test/**/*.test.{ts,tsx}` 추가), `eslint.config.mjs`(apps/web 브라우저 전역 + `crypto`/`SubtleCrypto` 전역 금지, keystore 폴더만 예외)

## 의존성(정확 고정)
react 19.3.1, react-dom 19.3.1, react-router 8.5.1, @tanstack/react-query 5.107.1, zustand 5.1.0, vite 8.3.8, @vitejs/plugin-react 6.3.0, vite-plugin-pwa 2.0.0, @types/react 19.3.0, @types/react-dom 19.3.0, @testing-library/react 16.3.3, jsdom 29.1.1(31은 Node >=22.22 필요, 로컬 22.14에서 실패. 29는 22.13+).

## 결정
- 라우터: React Router(stack-proposal 추천) 선언형 `<Routes>`. 가드는 `RequireAuth`(Outlet).
- 가짜 로그인: `devLogin` 은 `import.meta.env.DEV` 에서만 동작, 운영 빌드는 로그인 불가 문구.
- Vite 설정이 워크스페이스 .ts(design-tokens)를 import 하므로 `--configLoader runner` 사용(dev/build 스크립트).
- 템플릿: `import.meta.glob` 으로 `data/claim-templates/*/v*.json` 번들 후 `parseTemplate`. contextKeys 는 개발용 텍스트 입력(true/false 문자열→불리언).
- 민감/rrn 필드는 `type=password` 마스킹 + "민감 · 저장 안 됨" 배지, 화면 상단 "저장되지 않습니다" 안내.
- PWA: `runtimeCaching: []`, `/api/` navigateFallbackDenylist → 앱 셸만 precache.
- 테스트는 파일 상단 `// @vitest-environment jsdom` 으로 jsdom 사용(루트 vitest 에 apps 추가로 CI 포함).
- 빌드 시 tsc 타입체크 선행.

## 남은 이슈
- refresh 구현·로그인·keystore 실구현은 후속 TASK. CI 수정은 불필요(루트 스크립트로 apps/web 포함됨). `pnpm --filter @bozone/web build` 는 CI 에 없음 → 추가 권장.
- `packages/ui`(Radix) 미도입: 이번엔 네이티브 폼 요소만 사용.
- 아이콘은 SVG 하나(placeholder, 하드코딩 색 포함). 192/512 PNG는 디자인 후.
