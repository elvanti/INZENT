# bozone 디자인 스펙 (단일 원천)

- 상태: v0.4(5장 컴포넌트 추가, TASK-021 착수 준비). v0.3 요약: 사용자 확정 3건 반영: (1) 브랜드 색 = 1안 로열 블루 확정, (2) 다크 = 토큰만 정의·MVP UI 미노출(라이트 고정), (3) 서체 = Pretendard **임시** 확정. v0.3은 독립 검증(review/2026-11-11_design-spec-review.md) 지적 반영. 값의 기계 원천은 `design/tokens.draft.json` -> `packages/design-tokens/tokens.json`(D-018). 이 문서는 의도·규칙·검증 결과, 코드블록은 tokens.json에서 생성될 CSS의 기준 형태.
- **변수 이름 = 이 문서의 이름이 정답**(Master 결정). JSON의 키 구조는 예외 매핑 없이 규칙만으로 이 이름이 나오도록 맞춰져 있다. 규칙은 JSON `$description`에 있고 요약은 2-6.
- 스택: Radix UI + CSS Modules(D-010a). variant = `data-*` 속성(D-023 확정). RN 포팅 대비: 토큰은 값만, 셀렉터 의존 로직 없음.
- 참고 이미지 없음. 브랜드 색은 사용자가 1안(로열 블루)으로 확정.

## 1. 디자인 언어

- 성격: 신뢰감, 차분함, 정보 밀도 높은 업무 앱. 설계사가 고객 앞에서 한 손으로 쓴다 -> 모바일 우선, 큰 터치 타깃, 명확한 위계.
- 색 사용: 중립(slate) 90% + 브랜드 블루는 행동(주 버튼, 링크, 선택 상태)에만. 상태색은 의미 전달에만 쓰고 색 단독 의존 금지(아이콘/텍스트 병행).
- bocare 대비 개선점: 정보 과밀 화면을 카드 + 단계 위계로 분리, 주 행동 1개 원칙(화면당 primary 버튼 1개), 다크 테마 토큰 정의(MVP UI 미노출, 2-4 참조), 전 컴포넌트 포커스 링·44px 타깃 보장.

## 2. 컬러 규정집

### 2-1. 브랜드 방향

| 안 | 구성 | 인상 | 상태 |
|---|---|---|---|
| **1안(확정)** | 로열 블루 `#1D4ED8` + 슬레이트 중립 | 금융/보험의 신뢰·안정, 링크/주 버튼 인지 명확 | 사용자 확정, 이 문서 코드 반영 |
| 2안(기각된 대안) | 딥 틸 `#0F766E` + 앰버 액센트 | 건강·보장 느낌 | 기각. 코드 미반영 |

### 2-2. 체계 (3층)

1. 원시(primitive): `--blue-700` 등 값 팔레트. **컴포넌트 CSS에서 직접 사용 금지**.
2. 의미(semantic): `--color-*`. 컴포넌트는 이것만 참조. 테마는 이 층의 매핑만 바꾼다.
3. (선택, 필요 시) 컴포넌트 토큰: `--button-bg` 등. 지금은 두지 않는다(YAGNI).

의미 토큰 분류: 브랜드(`primary*`), 배경(`bg-canvas`), 표면(`surface*`, `surface-scrim`), 텍스트(`text-*`), 보더(`border-subtle`, `border-control`, `border-error`), 텍스트 추가(`text-danger`, `text-placeholder`), 상태(`success|warning|danger|info` x `solid|on-solid|subtle|on-subtle`), 포커스(`focus-ring`).

### 2-3. 코드블록: 원시 팔레트

```css
:root {
  --white: #FFFFFF;
  --scrim: rgba(11, 18, 32, 0.5);
  --slate-50: #F8FAFC;  --slate-100: #F1F5F9; --slate-200: #E2E8F0; --slate-300: #CBD5E1;
  --slate-400: #94A3B8; --slate-500: #64748B; --slate-600: #475569; --slate-700: #334155; --slate-900: #0F172A;
  --night-950: #0B1220; --night-900: #131C31; --night-800: #1B263D;
  --blue-50: #EFF6FF;  --blue-200: #BFDBFE; --blue-300: #93C5FD; --blue-400: #60A5FA;
  --blue-700: #1D4ED8; --blue-800: #1E40AF; --blue-900: #1E3A8A; --blue-950: #172554;
  --green-50: #F0FDF4; --green-400: #4ADE80; --green-700: #15803D; --green-800: #166534; --green-950: #0F2A1D;
  --amber-50: #FFFBEB; --amber-400: #FBBF24; --amber-500: #F59E0B; --amber-900: #78350F; --amber-950: #2B2108;
  --red-50: #FEF2F2;   --red-400: #F87171;   --red-700: #B91C1C;   --red-800: #991B1B;   --red-950: #301517;
  --sky-50: #F0F9FF;   --sky-400: #38BDF8;   --sky-700: #0369A1;   --sky-800: #075985;   --sky-950: #0C2438;
}
```

### 2-4. 코드블록: 의미 토큰 (라이트 `:root` / 다크 `[data-theme='dark']`)

MVP 정책: 다크 토큰은 정의만 하고 UI에 노출하지 않는다. 테마 토글 없음, 라이트 고정, `data-theme` 미지정 시 항상 라이트. 시스템 다크 설정 자동 추종도 비활성.

```css
:root, [data-theme='light'] {
  color-scheme: light;
  --color-primary: var(--blue-700);
  --color-primary-hover: var(--blue-800);
  --color-primary-active: var(--blue-900);
  --color-on-primary: var(--white);
  --color-primary-subtle: var(--blue-50);
  --color-on-primary-subtle: var(--blue-800);

  --color-bg-canvas: var(--slate-50);
  --color-surface: var(--white);
  --color-surface-muted: var(--slate-100);
  --color-surface-overlay: var(--white);
  --color-surface-scrim: var(--scrim);

  --color-text-primary: var(--slate-900);
  --color-text-secondary: var(--slate-600);
  --color-text-muted: var(--slate-500);
  --color-text-link: var(--blue-700);
  --color-text-inverse: var(--white);
  --color-text-disabled: var(--slate-400);
  --color-text-danger: var(--red-800);
  --color-text-placeholder: var(--slate-600);

  --color-border-subtle: var(--slate-200);
  --color-border-control: var(--slate-500);
  --color-border-error: var(--red-700);
  --color-focus-ring: var(--blue-700);

  --color-success-solid: var(--green-700); --color-success-on-solid: var(--white);
  --color-success-subtle: var(--green-50); --color-success-on-subtle: var(--green-800);
  --color-warning-solid: var(--amber-500); --color-warning-on-solid: var(--slate-900);
  --color-warning-subtle: var(--amber-50); --color-warning-on-subtle: var(--amber-900);
  --color-danger-solid: var(--red-700);    --color-danger-on-solid: var(--white);
  --color-danger-subtle: var(--red-50);    --color-danger-on-subtle: var(--red-800);
  --color-info-solid: var(--sky-700);      --color-info-on-solid: var(--white);
  --color-info-subtle: var(--sky-50);      --color-info-on-subtle: var(--sky-800);
}

[data-theme='dark'] {
  color-scheme: dark;
  --color-primary: var(--blue-400);
  --color-primary-hover: var(--blue-300);
  --color-primary-active: var(--blue-200);
  --color-on-primary: var(--night-950);
  --color-primary-subtle: var(--blue-950);
  --color-on-primary-subtle: var(--blue-200);

  --color-bg-canvas: var(--night-950);
  --color-surface: var(--night-900);
  --color-surface-muted: var(--night-800);
  --color-surface-overlay: var(--night-800);
  --color-surface-scrim: var(--scrim);

  --color-text-primary: var(--slate-100);
  --color-text-secondary: var(--slate-300);
  --color-text-muted: var(--slate-400);
  --color-text-link: var(--blue-400);
  --color-text-inverse: var(--night-950);
  --color-text-disabled: var(--slate-600);
  --color-text-danger: var(--red-400);
  --color-text-placeholder: var(--slate-400);

  --color-border-subtle: var(--slate-700);
  --color-border-control: var(--slate-500);
  --color-border-error: var(--red-400);
  --color-focus-ring: var(--blue-300);

  --color-success-solid: var(--green-400); --color-success-on-solid: var(--night-950);
  --color-success-subtle: var(--green-950); --color-success-on-subtle: var(--green-400);
  --color-warning-solid: var(--amber-400); --color-warning-on-solid: var(--night-950);
  --color-warning-subtle: var(--amber-950); --color-warning-on-subtle: var(--amber-400);
  --color-danger-solid: var(--red-400);    --color-danger-on-solid: var(--night-950);
  --color-danger-subtle: var(--red-950);   --color-danger-on-subtle: var(--red-400);
  --color-info-solid: var(--sky-400);      --color-info-on-solid: var(--night-950);
  --color-info-subtle: var(--sky-950);     --color-info-on-subtle: var(--sky-400);
}

/* [MVP 비활성] prefers-color-scheme 자동 적용은 MVP에서 생성/적용하지 않는다. 테마 토글 UI 없음, 라이트 고정.
   post-MVP에 켤 때만 아래를 활성화(값은 dark 블록과 동일하게 빌드가 생성).
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) { }
} */
```

### 2-5. 대비 검증 (WCAG 2.1 상대 휘도 수식, 소수 둘째 자리 반올림. v0.3 수치는 독립 검증 스크립트 `review/scripts/verify_design_tokens.py` 재계산값, 오차 0.01 이내)

기준: 일반 텍스트 4.5:1, 비텍스트(보더·포커스) 3:1. 비활성 요소는 면제.

| 용도 | 전경 / 배경 | 대비 | 판정 |
|---|---|---|---|
| L 본문 | slate-900 / white | 17.85 | AA/AAA |
| L 본문 on canvas | slate-900 / slate-50 | 17.06 | AA/AAA |
| L 보조 텍스트 | slate-600 / white · canvas | 7.58 · 7.24 | AA/AAA |
| L 흐린 텍스트 | slate-500 / white · canvas | 4.76 · 4.55 | AA (여유 작음) |
| L 흐린 텍스트 on surface-muted | slate-500 / slate-100 | 4.34 | **미달 -> 금지** |
| L 주 버튼 / 링크 | white on blue-700 / blue-700 on white | 6.70 | AA |
| L 주 버튼 hover | white on blue-800 | 8.72 | AA/AAA |
| L primary-subtle | blue-800 / blue-50 | 8.01 | AA/AAA |
| L success solid / subtle | white on green-700 / green-800 on green-50 | 5.02 / 6.81 | AA |
| L warning solid / subtle | slate-900 on amber-500 / amber-900 on amber-50 | 8.31 / 8.75 | AA/AAA |
| L danger solid / subtle | white on red-700 / red-800 on red-50 | 6.47 / 7.60 | AA |
| L info solid / subtle | white on sky-700 / sky-800 on sky-50 | 5.93 / 7.09 | AA |
| L 입력 보더 | slate-500 / white | 4.76 | 비텍스트 3:1 통과 |
| L 포커스 링 | blue-700 / white | 6.70 | 통과 |
| D 본문 | slate-100 / night-950 · night-900 · night-800 | 17.09 · 15.48 · 13.78 | AA/AAA |
| D 보조 | slate-300 / night-800 | 10.17 | AA/AAA |
| D 흐린 텍스트 | slate-400 / night-900 · night-800 | 6.61 · 5.89 | AA |
| D 주 버튼 | night-950 on blue-400 | 7.36 | AA/AAA |
| D 링크 on surface-muted | blue-400 / night-800 | 5.94 | AA |
| D primary-subtle | blue-200 / blue-950 | 10.34 | AA/AAA |
| D success / warning / danger / info subtle (텍스트) | 400톤 / 950톤 | 8.80 / 9.50 / 6.10 / 7.40 | AA |
| D solid 위 on-solid | night-950 on green/amber/red/sky-400 | 10.74 / 11.22 / 6.77 / 8.74 | AA |
| D 입력 보더 | slate-500 / night-950 · 900 · 800 | 3.93 · 3.56 · 3.17 | 비텍스트 3:1 통과 |
| D 포커스 링 | blue-300 / night-950 | 10.38 | 통과 |
| L text-danger (오류 문구) | red-800 / white · surface-muted | 8.31 · 7.59 | AA/AAA |
| D text-danger | red-400 / night-900 · night-800 | 6.13 · 5.46 | AA |
| L text-placeholder | slate-600 / white · canvas · surface-muted | 7.58 · 7.24 · 6.92 | AA/AAA |
| D text-placeholder | slate-400 / night-950 · night-900 · night-800 | 7.30 · 6.61 · 5.89 | AA |
| L border-error | red-700 / white · surface-muted | 6.47 · 5.91 | 비텍스트 3:1 통과 |
| D border-error | red-400 / night-900 · night-800 | 6.13 · 5.46 | 비텍스트 3:1 통과 |
| L warning-solid 를 표면 위 아이콘·경계로 사용 | amber-500 / white · slate-100 | 2.15 · 1.96 | **미달 -> 금지(채움 전용)** |
| L 표면 위 경고 아이콘·문구 | warning-on-subtle: amber-900 / white · slate-100 | 9.07 · 8.28 | AA/AAA |
| L 링크 대 본문 색 구분 | blue-700 / slate-900 | 2.66 | 3:1 미달 -> 본문 속 링크 밑줄 필수 |
| D 링크 대 본문 색 구분 | blue-400 / slate-100 | 2.32 | 3:1 미달 -> 밑줄 필수 |
| L 포커스 링 대 주 버튼 | blue-700 / blue-700 | 1.00 | offset 없으면 안 보임 -> `focus-ring-offset` 필수 |

새 토큰 text-danger·text-placeholder·border-error 는 `surface`·`surface-muted`·`surface-overlay`(및 placeholder 는 canvas) 위에서만 검증했다. `bg-canvas` 위 text-danger·border-error 는 미검증이라 그 위에 직접 쓰지 말고 `surface` 카드 안에서 쓴다.

사용 제약(규칙):
- `text-muted`는 `surface-muted` 위에서 사용 금지(라이트). 거기선 `text-secondary`.
- `border-subtle`(장식용, 라이트 slate-200)은 입력·체크박스 경계에 쓰지 않는다. 컨트롤 경계는 `border-control`.
- 상태는 색 + 아이콘/문구 병행.
- **포커스 링**: `outline: var(--focus-ring-width) solid var(--color-focus-ring); outline-offset: var(--focus-ring-offset)`. **offset 생략 금지**(`--focus-ring-offset` 2px). 주 버튼·위험 버튼에서 링 색이 배경과 같거나 비슷해(primary 대비 1.00, 다크 1.41) offset 없이는 링이 보이지 않는다. 안쪽 링(inset)으로 바꾸는 것도 금지.
- **`warning-solid`는 채움 전용**: 그 위에 `warning-on-solid`를 올리는 조합만 쓴다. 표면 위에 직접 그리는 경고 아이콘·문구·외곽선은 `warning-on-subtle`(표면 위 비텍스트·텍스트 모두 통과). 다른 상태 `solid`는 표면 위 3:1 통과라 제한 없음.
- **본문 속 링크는 밑줄 필수**(`text-decoration: underline`). `text-link`와 `text-primary`는 색만으로 3:1 구분이 안 된다. 독립된 컨트롤(ghost 버튼, 내비 항목)은 해당 없음.
- **오류 표시(폼)**: 오류 문구 색은 `--color-text-danger`, 오류 입력 경계는 `--color-border-error`(두께는 `--border-width-thick`로 올려 색 단독 의존 회피), 오류 문구 앞에 아이콘 병행. `text-danger`·`border-error`는 `surface*` 위에서만(canvas 위 직접 사용은 미검증).
- **placeholder 색은 `--color-text-placeholder`만**. `text-muted`는 `surface-muted` 위 입력에서 4.5 미달이라 placeholder에 쓰지 않는다. placeholder는 라벨 대체 금지(라벨 별도).
- **`text-inverse`** 는 현재 올릴 반전 표면 토큰이 없어 사용 보류. 필요하면 먼저 반전 표면 토큰을 규정집에 추가한다.
- **hover**: 모든 `:hover` 스타일은 `@media (hover: hover)`로 감싼다(터치 기기 hover 고착 방지). 상태 보장은 `:active`/`:focus-visible`/`data-state`로.

### 2-6. 변수 이름 생성 규칙 (JSON -> CSS, 예외 매핑 없음)

전체 규칙은 `front/design-tokens/tokens.json`의 `$description`이 원천. 요약:
- 이름 = `--` + 토큰 경로를 `-`로 이은 것. 키 `DEFAULT`는 생략. (`primary.DEFAULT` -> `--color-primary`, `on-primary.subtle` -> `--color-on-primary-subtle`)
- 접두 처리는 두 곳: `color.primitive.*`는 `color.primitive`를 뗀다(`--blue-700`), `color.semantic.{mode}.*`는 `semantic.{mode}`를 떼고 `color`를 남긴다.
- 나머지 그룹은 경로 그대로(`--font-caption`, `--duration-fast`, `--easing-standard`, `--z-index-dialog`). typography는 `font.{이름}`, duration/easing은 최상위 그룹.
- 값 직렬화: 참조 -> `var(--이름)`, typography -> `font` 단축 속성, shadow -> `x y blur color`(spread 0 생략), cubicBezier -> `cubic-bezier(a, b, c, d)`.

## 3. 기본 토큰 (모바일 우선, 값 원천은 front/design-tokens/tokens.json)

```css
:root {
  --space-0: 0px; --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px; --space-12: 48px;

  --radius-sm: 6px; --radius-md: 10px; --radius-lg: 14px; --radius-xl: 20px; --radius-full: 9999px;

  --size-tap-min: 44px; --size-control-sm: 36px; --size-control-md: 44px; --size-control-lg: 52px;
  --size-content-max: 720px;

  --border-width-thin: 1px; --border-width-thick: 2px;
  --focus-ring-width: 2px; --focus-ring-offset: 2px;

  --font-family-sans: 'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif;
  --font-family-mono: ui-monospace, SFMono-Regular, Menlo, monospace;
  --font-weight-regular: 400; --font-weight-medium: 500; --font-weight-semibold: 600; --font-weight-bold: 700;
  --font-caption:  500 12px/16px var(--font-family-sans);
  --font-body-sm:  400 14px/20px var(--font-family-sans);
  --font-body-md:  400 16px/24px var(--font-family-sans);
  --font-label-md: 600 14px/20px var(--font-family-sans);
  --font-label-lg: 600 16px/24px var(--font-family-sans);
  --font-title-sm: 600 18px/26px var(--font-family-sans);
  --font-title-md: 700 20px/28px var(--font-family-sans);
  --font-headline: 700 24px/32px var(--font-family-sans);
  --font-input:    400 16px/24px var(--font-family-sans);  /* 입력 전용. 16px 미만 금지 */

  --shadow-sm: 0px 1px 2px rgba(15, 23, 42, 0.08);
  --shadow-md: 0px 4px 12px rgba(15, 23, 42, 0.12);
  --shadow-lg: 0px 12px 32px rgba(15, 23, 42, 0.18);

  --duration-fast: 120ms; --duration-base: 200ms; --duration-slow: 320ms;
  --easing-standard: cubic-bezier(0.2, 0, 0, 1);
  --easing-decelerate: cubic-bezier(0, 0, 0, 1);

  --z-index-base: 0; --z-index-sticky: 100; --z-index-overlay: 200;
  --z-index-dialog: 300; --z-index-popover: 400; --z-index-toast: 500;

  --breakpoint-sm: 480px; --breakpoint-md: 768px; --breakpoint-lg: 1024px; /* 참조용. @media 안에서 var() 불가 */
}
```

z-index 용도: base=일반 흐름, sticky=상단·하단 고정 바, overlay=scrim, dialog=Dialog/Sheet, popover=Select·Dropdown·Tooltip(Dialog 안에서도 위), toast=알림. 컴포넌트는 숫자 리터럴 대신 이 토큰만 쓴다. 브레이크포인트는 모바일 우선 `min-width`: sm 480(큰 폰), md 768(태블릿), lg 1024(admin 데스크톱). media 조건은 TS 토큰 값 또는 빌드가 생성하는 `@custom-media`를 쓴다.

서체: Pretendard **임시 확정**(최종 아님). 셀프 호스팅 웹폰트 전제(외부 CDN 의존 없음). coder/devops 확인 항목: (a) 라이선스(OFL) 및 배포 고지, (b) 한글 서브셋·`unicode-range` 분할과 용량, (c) `font-display: swap` 및 폰트 폴백(위 `--font-family-sans` 스택) 동작, (d) RN 포팅 시 폰트 파일 번들 방식.

**입력 16px 이상 강제(토큰 방식)**: 입력 계열(`input`, `textarea`, `select`, 입력형 Radix 컴포넌트)은 `font: var(--font-input)`만 쓴다. `--font-input`은 `label-md`(14px) 등과 분리된 입력 전용 토큰이다. 강제 수단 3중: (1) stylelint로 입력 셀렉터의 `font`/`font-size`는 `var(--font-input)` 외 금지 [제안], (2) 토큰 빌드 테스트에서 `font.input.fontSize >= 16px` 단언, (3) web-tester가 입력 요소 계산 font-size >= 16px 점검. `body-md`를 줄여도 입력은 영향받지 않도록 값을 별도 보유한다.

규칙: 간격은 4px 배수만. 금액·수치 열은 `font-variant-numeric: tabular-nums`. 기본 화면 좌우 패딩 `--space-4`. 하단 고정 바는 `padding-bottom: env(safe-area-inset-bottom)`. 모션은 `prefers-reduced-motion: reduce`에서 duration 0으로.

## 4. variant 규칙 (D-023 확정)

1. 컴포넌트는 `data-variant`(의미: primary/secondary/ghost/danger), `data-size`(sm/md/lg), 상태는 Radix `data-state`/`data-disabled`를 사용. TS props 유니언으로 값 제한.
2. 모든 색은 `var(--color-*)`만. **하드코딩 색(`#fff`, `rgb()`), 원시 토큰(`--blue-700`) 직접 참조 금지**(stylelint `declaration-property-value-allowed-list` 또는 정규식 규칙 [제안]). 간격·반경·글꼴·보더/포커스 두께·z-index도 토큰만(길이·숫자 리터럴 금지, `0` 제외).
3. 새 외형 = 새 variant 값 추가. 기존 variant 의미 변경 금지. 새 색이 필요하면 디자이너가 규정집(의미 토큰)에 먼저 추가한 뒤 사용.
4. 테마 대응은 컴포넌트가 신경 쓰지 않는다(의미 토큰이 테마별로 값이 바뀜). 컴포넌트에 `[data-theme]` 셀렉터 금지.
5. 최소 터치 타깃 44px: `sm`(36px)은 관리자(admin) 데스크톱 전용, 모바일 화면에서 사용 금지.

```css
/* button.module.css (발췌) */
.root {
  min-height: var(--size-control-md); padding: 0 var(--space-4);
  border-radius: var(--radius-md); font: var(--font-label-lg);
  transition: background-color var(--duration-fast) var(--easing-standard);
}
.root:focus-visible { outline: var(--focus-ring-width) solid var(--color-focus-ring); outline-offset: var(--focus-ring-offset); } /* offset 생략 금지 */
.root[data-variant='primary'] { background: var(--color-primary); color: var(--color-on-primary); }
@media (hover: hover) {
  .root[data-variant='primary']:hover { background: var(--color-primary-hover); }
}
.root[data-variant='primary']:active { background: var(--color-primary-active); }
.root[data-variant='secondary'] { background: var(--color-primary-subtle); color: var(--color-on-primary-subtle); }
.root[data-variant='ghost'] { background: transparent; color: var(--color-text-link); }
.root[data-variant='danger'] { background: var(--color-danger-solid); color: var(--color-danger-on-solid); }
.root[data-size='lg'] { min-height: var(--size-control-lg); }
.root[data-disabled] { color: var(--color-text-disabled); background: var(--color-surface-muted); }
```
(hover는 RN 포팅 시 무시되는 보조 효과이며 항상 `@media (hover: hover)` 안에 둔다. `:active`/`:focus-visible`로 상태를 보장.)

## 5. 컴포넌트 (TASK-021 `front/ui` 1차, v0.4)

### 5-0. 공통 규약

- 패키지 `front/ui`, 컴포넌트당 `X.tsx` + `X.module.css`. 스타일은 CSS Modules, 색·간격·반경·글꼴·z-index는 3장 토큰만(4장 규칙 2).
- 모든 컴포넌트는 `ref` 전달(`forwardRef`), 나머지 네이티브 속성 passthrough, `className` 외부 주입은 레이아웃 용도만.
- variant는 `data-variant`/`data-size`, 상태는 `data-state`(Radix) 또는 `data-invalid`/`data-disabled`/`data-masked`/`data-loading`. 값 유니언은 TS props로 제한. `sm`은 모바일 화면 사용 금지(admin 전용).
- 공통 포커스 링(2-5 규칙): `outline: var(--focus-ring-width) solid var(--color-focus-ring); outline-offset: var(--focus-ring-offset)`. 모든 `:hover`는 `@media (hover: hover)` 안. 모션 `transition`은 `--duration-fast`/`--easing-standard`, `prefers-reduced-motion: reduce`에서 `transition: none`.
- 입력 계열은 `font: var(--font-input)` 고정. 터치 타깃은 시각 크기와 무관하게 hit area 44px(`--size-tap-min`).
- 아이콘: 인라인 SVG, `fill/stroke: currentColor`, 장식은 `aria-hidden`. 아이콘 크기 토큰은 없음 -> 8장 제안 Q5, 그 전엔 `--space-5`(20px) 사용.
- Radix 사용 규칙: Radix는 동작·접근성만 담당, 외형은 우리 CSS. Radix 패키지는 컴포넌트별 개별 설치(`@radix-ui/react-dialog` 등)이며 설치는 TASK-021 담당 1인만(lockfile 슬롯).
- 네이티브 우선: Radix가 이점이 없는 곳(Button, Select, 텍스트 입력)은 네이티브 요소.

### 5-1. 1차 목록 (최소)

| 구분 | 컴포넌트 | 기반 | 현재 화면 근거 |
|---|---|---|---|
| A. 현재 화면이 이미 씀 | Button | native `button` | ClaimForm 입력 확인, Coverage 분석/수정/샘플, 로그아웃, 보기/가리기 |
| | Field (라벨·도움말·오류 래퍼) | 없음(`useId`) | ClaimForm `.field`+`.label`+`.help`+`.error` 반복 |
| | TextField / Textarea | native `input`/`textarea` + Field | ClaimForm, Coverage 증권 텍스트 |
| | SensitiveField | TextField + Button | ClaimForm `sensitive`·`rrn` 필드, Coverage 주민번호 가림 |
| | Select | native `select` + Field | 청구서 종류, 필드 select |
| | Checkbox | `@radix-ui/react-checkbox` | multi_select, boolean, 가입된 항목만 보기 |
| | RadioGroup | `@radix-ui/react-radio-group` | ClaimForm radio |
| | Badge | 없음 | ClaimForm "민감 · 저장 안 됨" |
| | Notice | 없음 | "저장되지 않습니다" 안내가 2화면 반복 |
| | AppHeader (내비) | `react-router` `NavLink` 주입 | AppLayout |
| B. 고객·청구 화면에 곧 필요 | Dialog (모바일 sheet 겸용) | `@radix-ui/react-dialog` | 삭제·종료 확인, 고객 선택 |
| | Toast | `@radix-ui/react-toast` | 저장·복사 결과 알림 |

제외(YAGNI, 필요 시 후속): Card/Section(feature CSS로 충분), Tabs, Radix Select, Tooltip, 다크 테마 UI. Radix Select를 쓰지 않는 이유는 5-2 Select.

### 5-2. 컴포넌트 규칙

**Button**
- props: `variant: 'primary'|'secondary'|'ghost'|'danger'`(기본 primary), `size: 'md'|'lg'`(기본 md, `sm`은 admin 전용 타입 분리), `block?: boolean`(전폭), `loading?: boolean`, 네이티브 `button` 속성. `type` 기본값 `'button'`.
- data: `data-variant`, `data-size`, `data-block`, `data-loading`, `data-disabled`(disabled일 때 함께 설정).
- 토큰: 4장 코드블록 그대로. 높이 `--size-control-md|lg`, `font: var(--font-label-lg)`, 반경 `--radius-md`. secondary는 `--color-primary-subtle`/`--color-on-primary-subtle`, ghost는 `--color-text-link`, danger는 `--color-danger-solid`/`--color-danger-on-solid`.
- 상태: hover는 primary만 `--color-primary-hover`, ghost는 `--color-surface-muted` 배경. secondary/danger는 hover 색 토큰이 없어 `:active`에서만 변화(8장 Q6). focus-visible 링. disabled는 `--color-text-disabled` on `--color-surface-muted`, `cursor: not-allowed`. loading은 `aria-busy`, 클릭 무시(`disabled`로 처리하되 라벨 유지), 스피너는 `currentColor`.
- 접근성: 아이콘 단독 버튼은 `aria-label` 필수(타입으로 강제). 화면당 primary 1개는 규약(린트 불가, 리뷰 항목).
- 360px: `block`은 폼 하단 액션에서 사용. 2버튼 나란히는 `flex-wrap`, 각 `min-width: 0`.

**Field (래퍼)**
- props: `label: ReactNode`, `required?: boolean`, `help?: ReactNode`, `error?: ReactNode`, `badge?: ReactNode`, `children: (ctrl) => ReactNode`. `ctrl = { id, 'aria-describedby', 'aria-invalid', 'aria-required' }`를 render prop으로 컨트롤에 주입(ID는 `useId`).
- 구조: 라벨 행(`label` + `(필수)` 문구 + badge) -> 컨트롤 -> help -> error. 라벨은 `<label htmlFor>`, `(필수)`는 텍스트(색 단독 아님), help와 error의 id를 `aria-describedby`에 연결.
- 토큰: 라벨 `--font-label-md`/`--color-text-primary`, help `--font-body-sm`/`--color-text-secondary`, error `--font-body-sm`/`--color-text-danger` + 아이콘, 간격 `--space-1`(라벨-컨트롤), `--space-2`(컨트롤-문구). 필드 간 `--space-4`.
- error 영역은 `role="alert"`를 쓰지 않고 `aria-live="polite"` 영역에 둔다(입력마다 알림이 겹쳐 읽히는 문제 방지). 제출 후 요약 알림은 화면 쪽 `role="status"`.
- 배경 제약: `text-danger`/`border-error`는 `surface*` 위에서만(2-5). 폼을 담는 카드/섹션은 `--color-surface`.

**TextField / Textarea**
- props: `Field` props + 네이티브 `input`/`textarea` 속성, `invalid?: boolean`(= error 존재와 동기), `size: 'md'|'lg'`.
- data: `data-invalid`, `data-size`, `data-disabled`.
- 토큰: `min-height: var(--size-control-md)`, `padding: 0 var(--space-3)`, `font: var(--font-input)`, `background: var(--color-surface)`, `color: var(--color-text-primary)`, 보더 `--border-width-thin solid --color-border-control`, 반경 `--radius-md`, placeholder `--color-text-placeholder`. invalid는 보더 `--border-width-thick`+`--color-border-error`. disabled는 `--color-surface-muted` 배경, `--color-text-disabled`.
- focus-visible: 공통 링(보더 색은 유지). Textarea는 `min-height: calc(var(--space-12) * 2)`, `resize: vertical`, `rows` 기본 4.
- 접근성: 라벨 필수(placeholder 대체 금지), `type=tel|number|date|time`은 모바일 키보드용. `autoComplete` 기본 `off`(민감 입력 규칙과 일치).
- 360px: 항상 `width: 100%`, `min-width: 0`.

**SensitiveField (가림·보기, 주민번호 뒷자리 규칙)**
- 목적: 민감 입력이 화면에 평문으로 남는 시간을 최소화. 값은 항상 부모(controlled)가 보유, 이 컴포넌트는 저장·로깅·전송을 하지 않는다(D-024 경계).
- props: `kind: 'text'|'textarea'|'rrn'`, `value`, `onChange(value)`, Field props, `revealLabel?`(기본 "보기"/"가리기").
- 공통 동작: 기본 가림. "보기/가리기" 토글 버튼(`Button variant="ghost"`, `aria-pressed`, `aria-controls`). 평문 표시는 입력창이 blur되거나 10초 경과 시 자동 재가림. `autoComplete="off"`, `spellCheck=false`, `autoCorrect="off"`, 클립보드 복사 제한은 걸지 않는다(사용성). 토스트·에러 문구·aria-label에 값 삽입 금지.
- `kind='rrn'` 규칙: 입력 2칸 `앞 6자리`(`type="text"`, `inputMode="numeric"`, `maxLength=6`, 항상 보임) + `-` + `뒤 7자리`(`type="password"`, `inputMode="numeric"`, `maxLength=7`, 보기 토글 대상). 뒷자리는 기본 가림, 평문으로 DOM에 노출되는 건 사용자가 "보기"를 누른 동안만. 숫자 외 문자 제거, 앞 6자리 완료 시 뒷자리로 포커스 이동(`aria-label` "주민등록번호 앞 6자리"/"뒤 7자리", 그룹은 `role="group"` + 라벨 연결). onChange는 합친 13자리 문자열(구분자 없음)을 돌려준다.
- `kind='text'|'textarea'`: `data-masked='true'`일 때 `-webkit-text-security: disc`(textarea 포함, 미지원 환경은 `type=password`로 대체하는 `text`만 보장). textarea 가림은 CSS 의존이라 한계가 있어 `kind='textarea'`는 "가림 보조"로 문서화하고 원문 입력창을 쓰는 화면(보장분석)은 아래 읽기 전용 표시를 쓴다.
- 읽기 전용 표시 `MaskedText`(SensitiveField와 같은 파일에서 export, 별도 컴포넌트 아님): 입력 미리보기는 주민번호 뒷자리 7자리 전부 가림(`######-*******`), 결과 화면 표시는 앞6+뒤1 허용(현재 `maskRrnFull`/`maskRrn` 규칙 유지). 정규식 유틸은 `@bozone/shared`로 이동해 공유(020b 리뷰 권고 1) -> ui는 문자열을 받아 표시만 하고 마스킹 로직은 갖지 않는다. 원문 입력이 전환되는 화면은 `<pre>`에 `aria-labelledby`로 라벨 연결(020c 권고).
- Tab 이동 중 입력창->미리보기 전환으로 포커스가 사라지는 문제(020c 권고): 전환 시 "수정" 버튼으로 포커스를 이동시키지 않고, 미리보기는 같은 높이(`min-height` 동일)를 유지해 레이아웃 이동을 막는다.
- 토큰/상태는 TextField와 동일. 토글 버튼은 44px.
- 360px: rrn은 `display: grid; grid-template-columns: 1fr auto 1fr`, 토글 버튼은 다음 줄 전폭 또는 우측 아이콘 버튼(44px 정사각) 중 택1 -> 기본 전폭 줄바꿈.

**Select**
- 결정: 1차는 **네이티브 `<select>`**(Radix Select 미사용). 이유: 모바일 OS 피커의 접근성·키보드·성능, 번들·테스트 비용 절감, 16px 입력 규칙 자동 충족. 맞춤 스타일이 꼭 필요해질 때 Radix Select로 교체(props 계약 동일 유지).
- props: `Field` props + `options: {value, label, disabled?}[]`, `placeholder?`(첫 빈 옵션 "선택"), 네이티브 `select` 속성.
- 외형: TextField와 동일 토큰 + 우측 셰브런 아이콘(`pointer-events: none`, 래퍼 `position: relative`), `appearance: none`, `padding-right: var(--space-10)`, `width: 100%`, `min-width: 0`.
- 잘림 방지(360px): 고정 높이 금지(`min-height`만), 닫힌 상태의 긴 문구는 `text-overflow: ellipsis`로 처리하고, 옵션 문구는 짧게 유지(화면 책임). 현 ClaimForm `.input`의 `text-overflow: clip`은 select에서 ellipsis로 교체. (참고: 020b/020c 리뷰 문서에는 select 잘림 항목이 없어, 해당 지적의 출처는 확인 필요.)
- 접근성: 라벨 연결 필수, 오류는 `aria-invalid`+`aria-describedby`.

**Checkbox / RadioGroup**
- 기반 Radix. Checkbox props: `checked: boolean | 'indeterminate'`, `onCheckedChange`, `label: ReactNode`, `help?`, `disabled?`. RadioGroup props: `value`, `onValueChange`, `options: {value, label, disabled?}[]`, `legend`(필수, fieldset/legend 또는 `aria-labelledby`), `orientation?`.
- data: Radix `data-state='checked'|'unchecked'|'indeterminate'`, `data-disabled`, `data-invalid`.
- 구조: 항목 전체가 `<label>` 행, `min-height: var(--size-tap-min)`, 행 전체가 클릭 영역. 박스 24px(`--space-6`), 반경 `--radius-sm`(Radio는 `--radius-full`), 보더 `--border-width-thick solid --color-border-control`. checked는 배경 `--color-primary` + 체크 아이콘 `--color-on-primary`(색 단독 의존 금지, 아이콘 모양으로도 구분). disabled는 `--color-text-disabled`.
- 포커스 링은 박스에 적용. 키보드: Space 토글, Radio는 방향키 이동(Radix 제공).
- 360px: 선택지 세로 나열 기본(`gap: var(--space-1)`), 가로 나열 금지.

**Badge**
- props: `tone: 'neutral'|'info'|'success'|'warning'|'danger'`(기본 neutral), `children`, `icon?`.
- data: `data-tone`. 토큰: `--color-{tone}-subtle` 배경 + `--color-{tone}-on-subtle` 글자(warning도 on-subtle 사용), neutral은 `--color-surface-muted`+`--color-text-secondary`. `font: var(--font-caption)`, `padding: var(--space-1) var(--space-2)`, `--radius-full`. 상호작용 없음 -> 44px 비대상. 의미가 중요하면 텍스트를 병행(색 단독 금지).

**Notice**
- props: `tone: 'info'|'warning'|'danger'|'success'`(기본 info), `children`, `role?`(기본 `note`, 오류성은 호출자가 `alert`/`status`).
- 토큰: `--color-{tone}-subtle` 배경, `--color-{tone}-on-subtle` 글자, `--radius-md`, `padding: var(--space-3) var(--space-4)`, `font: var(--font-body-sm)`, 앞 아이콘 필수. 외곽선이 필요하면 on-subtle 색의 `--border-width-thin`(warning-solid 보더 금지, 2-5).

**AppHeader (내비)**
- props: `brand: ReactNode`, `items: {to, label, end?}[]`, `renderLink: (item, props) => ReactNode`(react-router `NavLink` 주입, ui는 라우터 비의존), `actions?: ReactNode`(로그아웃 Button).
- 구조/상태: 360px 규칙은 아래 5-3. 활성 항목은 `aria-current='page'`와 `data-state='active'` 동시 설정(CSS는 `data-state` 사용, `:global(.active)` 의존 제거). 항목 hover는 `@media (hover: hover)`로 `--color-surface-muted`. 텍스트 `--font-label-md`, 비활성 `--color-text-secondary`, 활성 `--color-on-primary-subtle` on `--color-primary-subtle`.
- 접근성: `<header>` 안 `<nav aria-label="주 메뉴">`, 항목 `min-height: var(--size-tap-min)`, sticky는 `--z-index-sticky`, 상단 `env(safe-area-inset-top)` 유지.

**Dialog (모바일 sheet 겸용)**
- 기반 `@radix-ui/react-dialog`. props: `open`, `onOpenChange`, `title`(필수, `Dialog.Title`), `description?`(`Dialog.Description`), `children`, `footer?`(Button 영역), `variant: 'center'|'sheet'`(기본 `sheet`. `center`를 지정해도 `<480px`에서는 CSS media로 sheet처럼 하단 고정).
- 토큰: 오버레이 `--color-surface-scrim`, `--z-index-overlay`; 콘텐츠 `--color-surface-overlay`, `--radius-xl`(sheet는 위쪽 모서리만), `--shadow-lg`, `--z-index-dialog`, 패딩 `--space-4`, 최대 폭 `min(100%, 480px)`(상수 토큰 없음 -> 8장 Q5), 최대 높이 `calc(100dvh - var(--space-8))`, 내용만 스크롤. sheet는 하단 고정, `padding-bottom: calc(var(--space-4) + env(safe-area-inset-bottom))`. 제목 `--font-title-sm`, 설명 `--font-body-sm`/`--color-text-secondary`.
- 상태/모션: `data-state='open'|'closed'`로 `--duration-base`+`--easing-decelerate`(열림), sheet는 translateY. reduced-motion이면 페이드 생략.
- 접근성: 포커스 트랩·ESC·외부 클릭 닫기·복귀 포커스는 Radix 기본. 닫기 아이콘 버튼 `aria-label="닫기"` 44px. 파괴적 확인은 danger Button + 취소 Button, 기본 포커스는 취소.
- 360px: 항상 sheet 권장, 푸터 버튼 세로 전폭(`block`) 배치.

**Toast**
- 기반 `@radix-ui/react-toast`. API: `ToastProvider` + `useToast().show({ tone, title, description?, duration? })`. 한 번에 최대 3개.
- 토큰: 배경 `--color-surface-overlay` + 보더 `--border-width-thin solid --color-border-subtle` + `--shadow-md`, 좌측 tone 아이콘은 `--color-{tone}-on-subtle`(solid가 아니라 on-subtle: 표면 위 대비 규칙), `--radius-md`, `--z-index-toast`, 위치 상단 중앙(키보드가 하단을 가림), `padding-top: env(safe-area-inset-top)`.
- 접근성: Radix `aria-live`(error는 assertive, 나머지 polite), 기본 5초(error 8초, 호버/포커스 시 일시정지), 닫기 버튼 44px. **민감 값·주민번호·고객 실명은 토스트에 넣지 않는다.**
- 360px: 좌우 `--space-4` 마진, 전폭.

### 5-3. 360px 헤더 (현 AppLayout 문제)

현재: brand + 내비 4개 + 로그아웃이 한 줄 `flex-wrap`이라 360px에서 줄바꿈이 불규칙하다(콘텐츠 폭 328px, 항목 5개 x 최소 44px+패딩). 추천안과 대안.

- **추천안 A: 2단 헤더.** 1행: brand(좌) + 로그아웃(우, ghost, 44px). 2행: 내비를 `display: grid; grid-auto-flow: column; grid-auto-columns: 1fr`로 균등 분할, 각 항목 `justify-content: center`, `padding: 0 var(--space-2)`, 활성 항목은 `primary-subtle` 배경. 4항목은 82px씩이라 "보장분석"(약 60px)이 들어간다. 항목이 5개 이상이 되면 2행에 `overflow-x: auto` 스크롤(스냅 없음, 스크롤바 숨김은 하지 않음)로 폴백. 장점: JS·오버레이 없음, 즉시 인지, 구현 가장 작음. 단점: 헤더 높이가 약 96px로 늘어 세로 공간 소모(sticky는 1행만 유지하고 2행은 스크롤 시 숨기는 개선은 후속).
- 대안 B: 하단 탭 바(`<480px`에서 내비를 하단 고정 `--z-index-sticky`, `padding-bottom: env(safe-area-inset-bottom)`), 상단은 brand + 로그아웃만. 한 손 엄지 도달성이 좋고 §1 "한 손" 원칙에 맞음. 단점: 본문 하단 여백(`.main` padding-bottom) 조정, 폼 하단 버튼·키보드와 충돌 검토 필요, 항목 5개 한계.
- 선택은 사용자 결정(8장 Q4). TASK-021은 A를 기본 구현하고 B를 `AppHeader`의 `layout` prop으로 확장할 여지만 남긴다(미구현).
- 768px 이상: 한 줄(brand, 내비, 우측 actions) 레이아웃.

### 5-4. 구현 순서와 done_when 초안

의존 순서: 0 설정(CSS Module 타입 선언, vitest+RTL+jest-axe 설정, 토큰 css import) -> 1 Button -> 2 Field -> 3 TextField/Textarea -> 4 Select -> 5 Checkbox/RadioGroup -> 6 Badge/Notice -> 7 SensitiveField -> 8 AppHeader -> 9 Dialog -> 10 Toast -> 11 web 화면 교체(AppLayout, ClaimForm, CoveragePanel). 1~6은 서로 독립이라 병렬 가능(단 package.json·index.ts 배럴은 한 명이 마지막에 통합).

공통 done_when: (a) RTL 테스트 통과, (b) jest-axe 위반 0, (c) CSS에 `#`/`rgb(`/원시 토큰/px 리터럴 없음(grep 또는 stylelint), (d) `:hover`는 모두 `@media (hover: hover)` 안, (e) 존재하지 않는 `--*` 변수 참조 없음(tokens.css 이름 대조 테스트), (f) 입력류 `font`가 `var(--font-input)`.

| # | 컴포넌트 | done_when |
|---|---|---|
| 1 | Button | variant 4종 x size 2종이 올바른 `data-variant`/`data-size`를 렌더한다. `type` 기본 `button`. disabled/loading 시 클릭 핸들러가 호출되지 않고 `aria-busy`가 loading에서만 설정된다. 아이콘 단독 버튼에 `aria-label`이 없으면 타입 오류. Tab으로 포커스되고 Enter/Space로 동작한다. |
| 2 | Field | 라벨 클릭 시 컨트롤이 포커스된다. help/error 렌더 시 컨트롤 `aria-describedby`가 해당 id를 가리킨다. error가 있으면 `aria-invalid="true"`, required면 `aria-required`와 "(필수)" 텍스트가 보인다. |
| 3 | TextField/Textarea | error 있으면 `data-invalid`가 설정되고 보더 두께가 thick 토큰이다(스타일 소스 검사). 계산 font-size >= 16px(jsdom 대신 web-tester 확인 항목). disabled에서 입력 불가. `autoComplete` 기본 `off`. |
| 4 | Select | options가 렌더되고 선택 시 `onChange`가 값 문자열로 호출된다. 라벨 연결, `aria-invalid` 동작. 360px에서 긴 옵션 라벨이 컨트롤 밖으로 넘치지 않음(web-tester). |
| 5 | Checkbox/RadioGroup | 라벨 텍스트 클릭으로 토글된다. 키보드 Space(체크박스), 방향키(라디오)가 동작한다. checked 상태에 `data-state`가 반영되고 체크 아이콘이 존재한다. 클릭 영역 높이 >= 44px(스타일 소스 `min-height: var(--size-tap-min)`). RadioGroup은 legend 없이는 타입 오류. |
| 6 | Badge/Notice | tone 5/4종이 대응 `data-tone`을 설정한다. Notice 기본 `role="note"`, 아이콘이 `aria-hidden`이다. 색 토큰이 해당 tone의 subtle/on-subtle 쌍만 참조한다. |
| 7 | SensitiveField | 기본 상태에서 `type="password"`(또는 `data-masked='true'`)이다. 보기 버튼 클릭 시 평문 전환 + `aria-pressed="true"`, blur 또는 10초 후 자동 재가림(fake timers). rrn은 앞 6자리 평문/뒤 7자리 password 2칸이고 `onChange`가 13자리 숫자열을 반환한다. 값이 console/localStorage/sessionStorage/fetch에 쓰이지 않는다(spy 단언). DOM의 `aria-label`/`title`에 값이 없다. MaskedText: 입력 `900101-1234567` -> 표시에 `1234567`이 없다(문자열 마스킹은 shared 테스트). |
| 8 | AppHeader | `<nav aria-label="주 메뉴">`가 있고 활성 항목에 `aria-current="page"`+`data-state="active"`. 항목·로그아웃 `min-height` 토큰이 44px. 360px에서 가로 스크롤 없이(`document.documentElement.scrollWidth <= 360`) 모든 항목이 보인다(web-tester 실측). 키보드 Tab 순서: brand -> 내비 -> 로그아웃. |
| 9 | Dialog | open 시 `role="dialog"`와 title로 `aria-labelledby`가 연결된다. ESC·scrim 클릭으로 `onOpenChange(false)`. 닫힘 시 트리거로 포커스 복귀. 포커스가 다이얼로그 밖으로 나가지 않는다. 열린 동안 닫기 버튼 44px. |
| 10 | Toast | `show()` 호출 시 title이 `role="status"`(error는 `alert`)로 노출된다. 기본 시간 후 자동 사라짐(fake timers), 호버/포커스 중 유지. 최대 3개 초과 시 가장 오래된 것 제거. 닫기 버튼 접근 가능. |
| 11 | 화면 교체 | ClaimForm, CoveragePanel, AppLayout의 `<button>/<input>/<select>` 직접 사용과 기능 CSS의 중복 규칙이 제거되고 기존 테스트(190개)가 그대로 통과한다. 360px 실브라우저 스크린샷(web-tester)에서 가로 스크롤 없음. |

## 6. 화면별 스펙

미작성(캡처·화면 정의 수령 후 추가). 고객·청구 화면은 정의 수령 후 5-2 컴포넌트 조합으로 작성.

## 7. 변경 이력

| 버전 | 날짜 | 내용 |
|---|---|---|
| v0.1 | 2026-11-11 | 최초 작성: 컬러 규정집(1안 블루, 라이트/다크), 대비 검증, 기본 토큰, variant 규칙 초안, tokens.draft.json |
| v0.2 | 2026-11-11 | 사용자 확정 3건 반영: 1안 블루 확정(2안 틸 기각 보존), 다크 토큰만 정의·MVP UI 미노출·prefers-color-scheme 비활성, Pretendard 임시 확정(라이선스/서브셋/폴백은 coder/devops 확인) |
| v0.3 | 2026-11-11 | 독립 검증(FAIL) 반영. H1: 변수 이름은 문서 기준으로 확정, JSON 키 구조 변경(`on-primary` 분리, `font.style.*`->`font.*`, `motion.*` 해체)으로 예외 매핑 없이 규칙만으로 이름 생성, `DEFAULT` 생략·직렬화 규칙 `$description`에 명문화. JSON 전용 토큰 문서 반영(font-family-mono, font-weight-*, easing-decelerate). N23 표기 -> D-023 확정. 규칙 추가: warning-solid 채움 전용, 본문 링크 밑줄, 오류 문구·경계·placeholder, `@media (hover: hover)`, focus offset 필수, text-inverse 보류, tabular-nums. 신규 토큰: text-danger, text-placeholder, border-error, border-width-*, focus-ring-width/offset, z-index-*, breakpoint-*, font-input(입력 16px 강제). 대비 표 8칸 정정(+자릿수 통일), 신규 쌍 추가. 토큰 값은 변경 없음 |
| v0.4 | 2026-11-13 | 5장 컴포넌트 작성(TASK-021 1차 12종: Button, Field, TextField/Textarea, SensitiveField, Select(네이티브), Checkbox, RadioGroup, Badge, Notice, AppHeader, Dialog, Toast), 360px 헤더 추천/대안, 구현 순서·done_when 초안. 토큰 값 변경 없음, 신규 토큰은 8장 제안만 |

## 8. 사용자·architect 결정 대기 (질문, 추천안만)

| 질문 | 추천안 | 결정권자 |
|---|---|---|
| (a) 글꼴 크기 px vs rem | 추천: rem 전환(1rem=16px 기준, 값은 동일)으로 시스템 글자 크기 설정 추종. 고객 앞 업무 앱·넓은 연령대 설계사 고려. 단 레이아웃 깨짐 검증 필요, line-height는 단위 없는 비율 또는 rem. 현재는 px 유지(미결정) | 사용자 |
| (b) D-018 "문서는 이름·규칙만, 값은 두지 않는다"와 문서의 값 중복 보유 | 추천: D-018을 "문서의 코드블록은 tokens.json에서 생성되는 사본이며 CI가 동기 검사"로 개정하고, 빌드 스크립트로 문서 코드블록을 자동 생성·diff 검사. 대안(값 삭제)은 규칙 문서 가독성이 떨어짐. 결정 전까지 값은 JSON이 우선 | architect/사용자 |
| (Q4) 360px 헤더 | 추천: 5-3 안 A(2단 헤더, 균등 분할 내비). 대안 B: 하단 탭 바(로그아웃은 상단 유지) | 사용자 |
| (Q5) 신규 토큰 제안(제안만, tokens.json 미수정) | `--size-icon-md: 20px`(현재 `--space-5` 대용), `--size-dialog-max: 480px`(현재 리터럴 회피 위해 CSS 상수 불가 -> 토큰 필요) | designer->architect/Master 승인 |
| (Q6) 상태 토큰 제안 | `--color-danger-solid-hover`, `--color-primary-subtle-hover`(secondary/danger hover·active 표현용). 없으면 해당 variant는 hover 변화 없음 | designer->Master 승인 |
| (Q7) Select 1차를 네이티브로 확정 | 추천: 네이티브(5-2). 맞춤 외형 필요해지면 Radix Select 교체 | 사용자/architect |
| (Q8) 주민번호 마스킹 유틸 위치 | 추천: `@bozone/shared`로 이동(`maskRrn`, `maskRrnFull`), ui는 표시만(020b 권고 1) | architect |

## 9. 사용자 확정 질문 (해소됨)

| 질문 | 결과 |
|---|---|
| 브랜드 색 | 해소됨: 1안 로열 블루 |
| 다크 테마 노출 | 해소됨: 토큰만 정의, MVP UI 미노출, 라이트 고정 |
| 서체 | 해소됨(임시): Pretendard 셀프 호스팅. 최종 확정 아님 |
