# TASK-001 모노레포 스캐폴딩 + packages/design-tokens

작성: coder, 2026-11-11. 상태: 구현 완료, reviewer 판정 전. 커밋은 Master.

## 변경 파일

| 파일 | 내용 |
|---|---|
| `.nvmrc` | `22` |
| `package.json` | private 루트. `packageManager: pnpm@11.28.9`, `engines.node >=22`, 스크립트 `tokens:build` / `tokens:check` / `typecheck`. devDependency는 `typescript` 하나 |
| `pnpm-workspace.yaml` | `apps/*`, `packages/*` |
| `pnpm-lock.yaml` | 설치 결과 |
| `tsconfig.base.json` | strict, ES2022, ESNext + Bundler 해석, `noEmit` |
| `packages/design-tokens/package.json` | `@bozone/design-tokens`. exports: `.` → `tokens.ts`, `./tokens.css`, `./tokens.json` |
| `packages/design-tokens/tsconfig.json` | base 상속, `tokens.ts`만 포함 |
| `packages/design-tokens/tokens.json` | `design/tokens.draft.json`의 바이트 동일 복사(원본 유지) |
| `packages/design-tokens/scripts/tokens.mjs` | 로더, 참조 해석, 이름 규칙 |
| `packages/design-tokens/scripts/build.mjs` | `tokens.css`, `tokens.ts` 생성 |
| `packages/design-tokens/scripts/contrast-pairs.mjs` | DESIGN_SPEC §2-5 표의 42쌍(의미 토큰 이름 기준)과 스펙 수기값 |
| `packages/design-tokens/scripts/check-contrast.mjs` | WCAG 2.1 대비 계산과 판정 |
| `packages/design-tokens/tokens.css`, `tokens.ts` | 생성물 |

`apps/*`와 다른 패키지는 만들지 않았다. 빌드·검증 스크립트는 의존성 없는 Node ESM이다.

## 결정

1. **pnpm 11.28.9 고정.** 최신은 12.18.0이지만 Node 22.14에 번들된 corepack 0.31.0이 pnpm 12를 실행하지 못한다(`bin/pnpm.cjs`를 찾는데 12는 `pnpm.mjs`만 제공). corepack을 전역 업그레이드하지 않고 11 계열 최신으로 고정했다. `corepack enable pnpm`을 한 번 실행해 nvm의 Node 22.14 bin에 pnpm shim을 만들었다.
2. **의미 색 이름 예외 2건.** `$description`의 "경로-kebab" 규칙대로면 `--color-primary-on-primary`, `--color-primary-on-subtle`이 되지만 DESIGN_SPEC §2-4와 stack-proposal은 `--color-on-primary`, `--color-on-primary-subtle`을 쓴다. 스펙 이름을 따르도록 `tokens.mjs`의 `SEMANTIC_NAME_OVERRIDES`에 명시했다. tokens.json 키를 바꾸면 예외를 없앨 수 있다(designer 영역).
3. **그 외 이름 규칙.** `DEFAULT` 세그먼트 생략(`--color-primary`, `--color-surface`), `motion.*`은 그룹명 생략(`--duration-fast`, `--easing-standard`), `font.style.*`은 `style` 생략(`--font-caption`). 모두 DESIGN_SPEC §3 형태에 맞춘 것.
4. **CSS 구조.** `:root`(원시 색 + 기본 토큰) / `:root, [data-theme='light']`(라이트 의미 토큰) / `[data-theme='dark']`. 의미 토큰은 `var(--blue-700)`처럼 원시 변수를 참조한다. `prefers-color-scheme` 블록은 생성하지 않는다.
5. **tokens.ts 형태.** `tokens.color.primitive`(중첩), `tokens.color.light` / `tokens.color.dark`(camelCase 평면 키, 풀린 hex), 나머지는 px/ms를 숫자로 변환. `as const`, 타입 `Tokens`, `ThemeMode` export.
6. **대비 쌍은 의미 토큰 이름으로 정의.** 의미 매핑이 바뀌면 검사에 걸리게 하기 위함. 스펙이 "미달 → 금지"로 적은 `text-muted / surface-muted`(라이트)는 `forbidden`으로 표시해 실패로 치지 않고 미달 여부만 출력한다.
7. **typescript 설치.** tsconfig base와 생성된 `tokens.ts` 타입체크용. 해석된 버전은 7.0.2.

## 검증

깨끗한 상태(node_modules, 생성물 삭제)에서 `pnpm install && pnpm tokens:build && pnpm tokens:check` 종료 코드 0. `pnpm typecheck`도 0.

- 생성 수: 원시 색 42, 의미 색 라이트 36 / 다크 36, 기본 토큰 42.
- DESIGN_SPEC §2-3, §2-4, §3 코드블록의 변수 114개와 생성 CSS를 일회성 스크립트로 대조: 이름·값 모두 일치(`0px`와 `0`, shadow의 spread 표기 차이는 동치로 처리). 스펙에 없고 CSS에만 있는 변수 6개: `--font-family-mono`, `--font-weight-*` 4개, `--easing-decelerate`(tokens.json에는 있음).
- 대비: 42쌍 중 기준 미달 0. 금지쌍은 4.34로 미달 확인.

스펙 수기값과 다른 쌍(전부 ±0.01, 판정 변화 없음, 고치지 않음):

| 모드 | 쌍 | 계산 | 스펙 |
|---|---|---|---|
| light | text-secondary / bg-canvas (slate-600 / slate-50) | 7.24 | 7.25 |
| light | on-primary-subtle / primary-subtle (blue-800 / blue-50) | 8.01 | 8.02 |
| light | success-on-solid / success-solid (white / green-700) | 5.02 | 5.01 |
| light | info-on-subtle / info-subtle (sky-800 / sky-50) | 7.09 | 7.10 |
| dark | text-muted / surface (slate-400 / night-900) | 6.61 | 6.62 |
| dark | on-primary / primary (night-950 / blue-400) | 7.36 | 7.37 |
| dark | success-on-subtle / success-subtle (green-400 / green-950) | 8.80 | 8.81 |
| dark | danger-on-subtle / danger-subtle (red-400 / red-950) | 6.10 | 6.09 |

미검증: 기준 미달 시 exit 1 경로는 실제 미달 토큰으로 실행해 보지 않았다. 브라우저에서 CSS를 적용해 본 적도 없다(소비 앱 없음).

## 남은 이슈·제안

- **생성물 커밋 여부**: 커밋을 제안한다. 소비 측이 `tokens.ts`를 소스로 직접 import하고 빌드 순서를 잡아 줄 도구(turbo 등)가 아직 없어서, ignore하면 새 클론에서 `tokens:build` 전까지 타입체크와 Vite가 깨진다. 토큰 변경의 실제 CSS diff도 리뷰에서 보인다. 원천과 어긋날 위험은 CI에서 빌드 후 `git diff --exit-code`로 막을 수 있다(미구현).
- 대비 표에 없는 쌍(예: 라이트 `on-primary / primary-active`, 다크 `text-secondary / surface`)은 검사하지 않는다. 표에 있는 것만 옮겼다.
- stylelint(의미 토큰 외 값 금지)와 Pretendard 셀프 호스팅은 이 TASK 범위 밖.
