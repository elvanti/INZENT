# bozone 디자인 스펙 (단일 원천)

- 상태: v0.2. 사용자 확정 3건 반영: (1) 브랜드 색 = 1안 로열 블루 확정, (2) 다크 = 토큰만 정의·MVP UI 미노출(라이트 고정), (3) 서체 = Pretendard **임시** 확정. 값의 기계 원천은 `design/tokens.draft.json` -> `packages/design-tokens/tokens.json`(D-018). 이 문서는 의도·규칙·검증 결과, 코드블록은 tokens.json에서 생성될 CSS의 기준 형태.
- 스택: Radix UI + CSS Modules(D-010a). variant = `data-*` 속성(N23 추천안). RN 포팅 대비: 토큰은 값만, 셀렉터 의존 로직 없음.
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

의미 토큰 분류: 브랜드(`primary*`), 배경(`bg-canvas`), 표면(`surface*`, `surface-scrim`), 텍스트(`text-*`), 보더(`border-subtle`, `border-control`), 상태(`success|warning|danger|info` x `solid|on-solid|subtle|on-subtle`), 포커스(`focus-ring`).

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

  --color-border-subtle: var(--slate-200);
  --color-border-control: var(--slate-500);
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

  --color-border-subtle: var(--slate-700);
  --color-border-control: var(--slate-500);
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

### 2-5. 대비 검증 (WCAG 2.1 상대 휘도 수식으로 직접 계산, 소수 둘째 자리 반올림)

기준: 일반 텍스트 4.5:1, 비텍스트(보더·포커스) 3:1. 비활성 요소는 면제.

| 용도 | 전경 / 배경 | 대비 | 판정 |
|---|---|---|---|
| L 본문 | slate-900 / white | 17.85 | AA/AAA |
| L 본문 on canvas | slate-900 / slate-50 | 17.06 | AA/AAA |
| L 보조 텍스트 | slate-600 / white · canvas | 7.58 · 7.25 | AA/AAA |
| L 흐린 텍스트 | slate-500 / white · canvas | 4.76 · 4.55 | AA (여유 작음) |
| L 흐린 텍스트 on surface-muted | slate-500 / slate-100 | 4.34 | **미달 -> 금지** |
| L 주 버튼 / 링크 | white on blue-700 / blue-700 on white | 6.70 | AA |
| L 주 버튼 hover | white on blue-800 | 8.72 | AA/AAA |
| L primary-subtle | blue-800 / blue-50 | 8.02 | AA/AAA |
| L success solid / subtle | white on green-700 / green-800 on green-50 | 5.01 / 6.81 | AA |
| L warning solid / subtle | slate-900 on amber-500 / amber-900 on amber-50 | 8.31 / 8.75 | AA/AAA |
| L danger solid / subtle | white on red-700 / red-800 on red-50 | 6.47 / 7.60 | AA |
| L info solid / subtle | white on sky-700 / sky-800 on sky-50 | 5.93 / 7.10 | AA |
| L 입력 보더 | slate-500 / white | 4.76 | 비텍스트 3:1 통과 |
| L 포커스 링 | blue-700 / white | 6.70 | 통과 |
| D 본문 | slate-100 / night-950 · night-900 · night-800 | 17.09 · 15.5 · 13.78 | AA/AAA |
| D 보조 | slate-300 / night-800 | 10.2 | AA/AAA |
| D 흐린 텍스트 | slate-400 / night-900 · night-800 | 6.62 · 5.89 | AA |
| D 주 버튼 | night-950 on blue-400 | 7.37 | AA/AAA |
| D 링크 on surface-muted | blue-400 / night-800 | 5.94 | AA |
| D primary-subtle | blue-200 / blue-950 | 10.3 | AA/AAA |
| D success / warning / danger / info subtle (텍스트) | 400톤 / 950톤 | 8.81 / 9.50 / 6.09 / 7.40 | AA |
| D solid 위 on-solid | night-950 on green/amber/red/sky-400 | 10.7 / 11.2 / 6.77 / 8.74 | AA |
| D 입력 보더 | slate-500 / night-950 · 900 · 800 | 3.93 · 3.56 · 3.17 | 비텍스트 3:1 통과 |
| D 포커스 링 | blue-300 / night-950 | 10.4 | 통과 |

사용 제약(규칙):
- `text-muted`는 `surface-muted` 위에서 사용 금지(라이트). 거기선 `text-secondary`.
- `border-subtle`(장식용, 라이트 slate-200)은 입력·체크박스 경계에 쓰지 않는다. 컨트롤 경계는 `border-control`.
- 상태는 색 + 아이콘/문구 병행. 포커스 링은 `outline: 2px solid var(--color-focus-ring); outline-offset: 2px`.
- 주의: 도구 실행 환경이 없어 수식을 수기 계산했다. coder가 `tokens:build` 후 자동 대비 테스트(예: culori/wcag-contrast)로 재검증할 것.

## 3. 기본 토큰 (모바일 우선, 값 원천은 tokens.draft.json)

```css
:root {
  --space-0: 0; --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px; --space-12: 48px;

  --radius-sm: 6px; --radius-md: 10px; --radius-lg: 14px; --radius-xl: 20px; --radius-full: 9999px;

  --size-tap-min: 44px; --size-control-sm: 36px; --size-control-md: 44px; --size-control-lg: 52px;
  --size-content-max: 720px;

  --font-family-sans: 'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif;
  --font-caption:  500 12px/16px var(--font-family-sans);
  --font-body-sm:  400 14px/20px var(--font-family-sans);
  --font-body-md:  400 16px/24px var(--font-family-sans);
  --font-label-md: 600 14px/20px var(--font-family-sans);
  --font-label-lg: 600 16px/24px var(--font-family-sans);
  --font-title-sm: 600 18px/26px var(--font-family-sans);
  --font-title-md: 700 20px/28px var(--font-family-sans);
  --font-headline: 700 24px/32px var(--font-family-sans);

  --shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.08);
  --shadow-md: 0 4px 12px rgba(15, 23, 42, 0.12);
  --shadow-lg: 0 12px 32px rgba(15, 23, 42, 0.18);

  --duration-fast: 120ms; --duration-base: 200ms; --duration-slow: 320ms;
  --easing-standard: cubic-bezier(0.2, 0, 0, 1);
}
```

서체: Pretendard **임시 확정**(최종 아님). 셀프 호스팅 웹폰트 전제(외부 CDN 의존 없음). coder/devops 확인 항목: (a) 라이선스(OFL) 및 배포 고지, (b) 한글 서브셋·`unicode-range` 분할과 용량, (c) `font-display: swap` 및 폰트 폴백(위 `--font-family-sans` 스택) 동작, (d) RN 포팅 시 폰트 파일 번들 방식.

규칙: 간격은 4px 배수만. 입력 글자 16px 이상(iOS 확대 방지). 기본 화면 좌우 패딩 `--space-4`. 하단 고정 바는 `padding-bottom: env(safe-area-inset-bottom)`. 모션은 `prefers-reduced-motion: reduce`에서 duration 0으로.

## 4. variant 규칙 (초안, N23 전제)

1. 컴포넌트는 `data-variant`(의미: primary/secondary/ghost/danger), `data-size`(sm/md/lg), 상태는 Radix `data-state`/`data-disabled`를 사용. TS props 유니언으로 값 제한.
2. 모든 색은 `var(--color-*)`만. **하드코딩 색(`#fff`, `rgb()`), 원시 토큰(`--blue-700`) 직접 참조 금지**(stylelint `declaration-property-value-allowed-list` 또는 정규식 규칙 [제안]). 간격·반경·글꼴도 토큰만.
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
.root:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
.root[data-variant='primary'] { background: var(--color-primary); color: var(--color-on-primary); }
.root[data-variant='primary']:hover { background: var(--color-primary-hover); }
.root[data-variant='primary']:active { background: var(--color-primary-active); }
.root[data-variant='secondary'] { background: var(--color-primary-subtle); color: var(--color-on-primary-subtle); }
.root[data-variant='ghost'] { background: transparent; color: var(--color-text-link); }
.root[data-variant='danger'] { background: var(--color-danger-solid); color: var(--color-danger-on-solid); }
.root[data-size='lg'] { min-height: var(--size-control-lg); }
.root[data-disabled] { color: var(--color-text-disabled); background: var(--color-surface-muted); }
```
(hover는 RN 포팅 시 무시되는 보조 효과. `:active`/`:focus-visible`로 상태를 보장.)

## 5. 컴포넌트 / 6. 화면별 스펙

미작성(캡처·화면 정의 수령 후 추가). 우선순위 제안: Button, Input, Badge(상태 4종), Card, Dialog/Sheet, MaskedValue, 하단 탭 내비.

## 7. 변경 이력

| 버전 | 날짜 | 내용 |
|---|---|---|
| v0.1 | 2026-11-11 | 최초 작성: 컬러 규정집(1안 블루, 라이트/다크), 대비 검증, 기본 토큰, variant 규칙 초안, tokens.draft.json |
| v0.2 | 2026-11-11 | 사용자 확정 3건 반영: 1안 블루 확정(2안 틸 기각 보존), 다크 토큰만 정의·MVP UI 미노출·prefers-color-scheme 비활성, Pretendard 임시 확정(라이선스/서브셋/폴백은 coder/devops 확인) |

## 8. 사용자 확정 질문 (해소됨)

| 질문 | 결과 |
|---|---|
| 브랜드 색 | 해소됨: 1안 로열 블루 |
| 다크 테마 노출 | 해소됨: 토큰만 정의, MVP UI 미노출, 라이트 고정 |
| 서체 | 해소됨(임시): Pretendard 셀프 호스팅. 최종 확정 아님 |
