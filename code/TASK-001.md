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

---

# TASK-001b 디자인 스펙 v0.3 정렬 + 검수 권고 R1~R3

작성: coder, 2026-11-11. 상태: 구현 완료, 검수 전. 위 TASK-001 메모의 "결정 2, 3"(이름 예외)은 이 작업으로 폐기됐다.

## 변경 파일 (모두 `packages/design-tokens/`)

| 파일 | 내용 |
|---|---|
| `tokens.json` | `design/tokens.draft.json` v0.3 바이트 동일 복사 |
| `scripts/tokens.mjs` | 이름 예외 매핑·`baseName` 삭제, 단일 `tokenName(전체 경로)`로 통일. R1·R2·R3 추가 |
| `scripts/build.mjs` | `number` 타입, shadow spread 0px 생략, 전체 이름 중복 검사, 참조를 `tokenName`으로 직렬화 |
| `scripts/contrast-pairs.mjs` | v0.3 표 기준 67쌍. 플래그 `expectBelow`(스펙이 미달로 적고 제약을 둔 쌍), `unverified`(스펙이 미검증이라 적은 쌍) |
| `scripts/check-contrast.mjs` | 플래그 처리, 의미 토큰 이름을 `color-` 접두로 조회 |
| `scripts/check-font-input.mjs` (신규) | `font.input.fontSize >= 16px` 단언 |
| `scripts/check-spec.mjs` (신규) | 생성 CSS와 DESIGN_SPEC §2-3·§2-4·§3 코드블록의 이름·값 대조 |
| `package.json` | `check` = 대비 + font.input, `check:spec` 추가 |
| `tokens.css`, `tokens.ts` | 재생성 |

## 결정

1. **R1은 "throw" 쪽으로.** 의미 토큰 값이 `{color.primitive.*}` 참조가 아니면 throw한다. 의미→의미, 다른 그룹 참조뿐 아니라 리터럴 색(`#123456`)도 막힌다(3층 체계상 의미 토큰은 원시 참조만 가진다고 보았다). 리터럴을 허용해야 하면 조건 한 줄을 풀면 된다.
2. **R3 중복 검사 범위.** 테마별 의미 토큰끼리, 그리고 한 요소에 같이 선언되는 원시 + 기본 + 의미 전체. 전자는 build·check 공통, 후자는 build에서만 걸린다.
3. **`check:spec`은 `tokens:check`에 묶지 않았다.** 스펙 문서가 토큰보다 늦게 갱신되는 동안 빌드 검증이 깨지는 것을 피하려는 것. D-018 개정(스펙 §8 b)이 정해지면 CI에 넣을지 결정하면 된다.
4. **대비 표의 "구분용" 행**(링크 대 본문 2.66·2.32, 포커스 링 대 주 버튼 1.00)은 비텍스트 3.0 기준의 `expectBelow` 쌍으로 옮겼다. 실패가 아니라 표시만 한다.
5. **tokens.ts 구조 변화**(키 구조를 그대로 따름): `font.style.*` → `font.*`, `motion.duration/easing` → 최상위 `duration`/`easing`, 신규 `borderWidth`, `focus`, `zIndex`, `breakpoint`. 의미 색 키는 CSS 이름에서 `color-`를 뗀 camelCase(이전과 같은 결과: `onPrimary`, `onPrimarySubtle`).

## 검증

- 생성물 삭제 후 `pnpm tokens:build && pnpm tokens:check && pnpm typecheck` exit 0. 원시 색 42, 의미 색 39 / 39, 기본 토큰 56. 대비 67쌍 중 기준 미달 0, 스펙 표 값과 불일치 0.
- `check:spec`: 스펙 변수 137개, 생성 변수 137개, 불일치 0건.
- 스펙 미검증 쌍 계산값: light text-danger / bg-canvas 7.94, dark 6.77, light border-error / bg-canvas 6.18, dark 6.77. 모두 기준 통과.
- 실패 경로(스크래치 복사본, 저장소 무변경):

| 케이스 | 변경 | 결과 |
|---|---|---|
| R1 의미→의미 | light text.link = `{color.semantic.light.primary.DEFAULT}` | build·check exit 1, `의미 토큰은 color.primitive.* 만 참조할 수 있음: color.semantic.light.text.link = ...` |
| R1 다른 그룹 | light text.link = `{space.4}` | 같은 오류, exit 1 |
| R1 리터럴 | light text.link = `#123456` | 같은 오류, exit 1 |
| R2 순환 | blue.700 ↔ blue.800 | build·check exit 1, `순환 참조: color.primitive.blue.700 -> color.primitive.blue.800 -> color.primitive.blue.700` |
| R3 의미 중복 | light에 최상위 `on-primary-subtle` 추가 | build·check exit 1, `변수 이름 중복: --color-on-primary-subtle (...)` |
| R3 그룹 간 중복 | 최상위 그룹 `color-primary` 추가 | build exit 1, `변수 이름 중복: --color-primary (...)`. check-contrast는 exit 0(의미 토큰만 읽음) |
| font.input | fontSize 14px | check-font-input exit 1, `font.input.fontSize 는 16px 이상이어야 함: "14px"` |

## 남은 이슈

- 스펙 §3이 언급한 `@custom-media` 생성은 요청 범위가 아니라 만들지 않았다. 브레이크포인트는 `--breakpoint-*`(참조용)와 `tokens.breakpoint`(숫자)만 있다.
- TASK-001 검수의 R4(.gitignore), R5(drift 검사)는 Master·CI 영역이라 손대지 않았다.
