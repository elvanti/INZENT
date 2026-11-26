# UX-01a 변경 메모
- 설치(정확 고정): ui `react-hook-form 7.92.0`, `input-otp 1.5.0`; web `react-hook-form 7.92.0`, `@hookform/resolvers 7.0.6`(7.0.7+는 2주 미만), `pretendard 1.3.9`. `sonner` 제거.
- shadcn 추가(`front/ui/src/shadcn/`): sidebar, sheet, tabs, dropdown-menu, breadcrumb, alert, skeleton, pagination, progress, input-otp, form, use-mobile. `shadcn add`가 `front/ui/@/shadcn`에 잘못 써서 직접 옮기고 import를 상대경로로 고침. sonner.tsx 삭제, ScrollArea 없음. calendar·popover·command·toggle-group·table은 기존.
- sidebar: 쿠키 -> localStorage(`bz.sidebar.open`), 폭 14rem.
- global.css: 스펙 §1-2 OKLCH 토큰(라이트/다크), 밀도 토큰(§1-6), 상태·사이드바·shadow 매핑, 스크롤 잠금 정적 CSS, Pretendard 동적 서브셋 import. CSS Modules용 `--color-*`(tokens.css)는 유지.
- vite.config.ts: 폰트 확장자 assetsInlineLimit 비활성.
- 남은 이슈: 다크 subtle 배경은 스펙의 근사값(UX-01b에서 대비 검증). 기존 shadcn 컴포넌트가 새 토큰(ring-offset 등)과 맞는지 UX-01c 실측. 브라우저 렌더 육안 확인 미수행.

## 의존성 표 (게시일, 2주 규칙 기준일 11-12)
| 패키지 | 버전 | 게시일 |
|---|---|---|
| tailwindcss, @tailwindcss/vite | 4.3.5 | 2026-11-06 |
| tw-animate-css | 1.4.0 | 2025-09-24 |
| radix-ui | 1.8.1 | 2026-10-12 |
| cmdk | 1.1.1 | 2025-03-14 |
| react-day-picker | 10.0.2 | 2026-09-30 |
| class-variance-authority | 0.7.1 | 2024-11-26 |
| clsx | 2.1.1 | 2024-04-23 |
| tailwind-merge | 3.7.0 (3.7.1은 11-19라 하향) | 2026-09-12 |
| lucide-react | 1.70.0 (1.80.0은 11-25라 하향) | 2026-11-06 |
| date-fns | 4.4.0 | 2026-05-29 |
| react-hook-form | 7.92.0 (ui만) | 2026-11-11 |
| @hookform/resolvers | 7.0.6 (ui만) | 2026-11-11 |
| input-otp | 1.5.0 | 2026-08-18 |
| pretendard | 1.3.9 | 2023-11-05 |
| papaparse 5.7.1 / qrcode 1.5.4 / @types/papaparse 5.5.2 / @types/qrcode 1.5.6 | | 11-11 / 2024-08 / 2025-12 / 2025-10 |
| read-excel-file | 9.3.15 (9.3.20은 11-19라 하향) | 2026-11-11 |
| zod | 4.6.7 | 2026-10-12 |
정리: ui에서 `cn`·`zod` 제거, web에서 react-hook-form·@hookform/resolvers·lucide-react 제거, global.css 중복 sidebar 매핑 8줄 삭제.
