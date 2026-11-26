# 디자인 스펙 v2: shadcn/ui 도입 (초안 v2.0)

- 상태: 초안. 사용자·architect 결정 대기 항목은 9장. 입력: `plan/log/2026-11-26_owner-review-1.md`(R1-01~23), 리뷰 스크린샷, `info/reference/dashboard-reference.html`.
- 관계: `design/DESIGN_SPEC.md`(v0.4)를 **개정**한다. 이 문서가 우선하는 부분: 색 팔레트(blue -> indigo), 컴포넌트 방식(CSS Modules + data-variant -> shadcn(Radix + Tailwind 4 + cva)), 크기 스케일(모바일 우선 44px -> 데스크톱 조밀형), 내비(상단 탭 -> 사이드바). v0.4에서 **유지**: 대비 규칙(2-5), 포커스 링 offset 필수, 본문 링크 밑줄, 상태색 단독 의존 금지, 민감값 토스트 금지, SensitiveField 동작 규칙(5-2), hover는 `(hover: hover)`.
- 참조 대시보드에서 가져오는 것: Pretendard, indigo 브랜드, slate 중립, 흰 카드 + 1px 테두리 + 아주 약한 그림자(shadow-xs), 작은 글자(12~14px)와 조밀한 폼, 선택 상태는 indigo 테두리 + 연한 indigo 배경, 결과 패널은 어두운 indigo 그라데이션 1곳. 버리는 것: 헤더의 기술 배지("D-024 브라우저 암호화" 등 개발자 문구), 그라데이션 로고 박스의 과한 그림자, CDN 의존, `animate-pulse` 상시 점멸.

## 1. 테마 토큰

### 1-1. 원칙

- 소스 우선순위(결정 9-1 대기): `front/design-tokens/tokens.json`의 원시 팔레트를 **hex 그대로 유지**(대비 스크립트가 hex를 읽음)하되 blue 계열을 indigo로 교체한다. 빌드가 hex에서 OKLCH 문자열을 생성해 shadcn 변수에 넣는다. 아래 코드블록의 OKLCH는 Tailwind v4 팔레트 값이며 괄호의 hex가 tokens.json 값이다.
- shadcn 변수가 **앱 컴포넌트의 유일한 참조 층**이다(`bg-primary`, `text-muted-foreground`). 기존 `--color-*`는 대비 검사·비shadcn CSS Modules 화면의 전환기 호환용이며 화면이 shadcn으로 옮겨지면 제거한다.
- 라이트가 기본, 다크는 `[data-theme='dark']`(기존 `@custom-variant dark` 유지). 다크 토글 UI 노출 여부는 v0.4 결정(MVP 미노출) 유지.

### 1-2. 코드블록: shadcn 변수 (global.css의 `:root` 블록을 대체)

```css
:root {
  color-scheme: light;
  --radius: 0.5rem;                                  /* 8px. 참조는 rounded-lg(8)·xl(12). 조밀형이라 한 단계 낮춤 */

  --background: oklch(0.984 0.003 247.86);           /* slate-50  #F8FAFC  앱 배경(canvas) */
  --foreground: oklch(0.208 0.042 265.76);           /* slate-900 #0F172A */
  --card: oklch(1 0 0);                              /* white */
  --card-foreground: var(--foreground);
  --popover: oklch(1 0 0);
  --popover-foreground: var(--foreground);

  --primary: oklch(0.511 0.262 276.97);              /* indigo-600 #4F46E5  white 대비 약 6.3 */
  --primary-foreground: oklch(1 0 0);
  --secondary: oklch(0.968 0.007 247.9);             /* slate-100 #F1F5F9 */
  --secondary-foreground: oklch(0.279 0.041 260.03); /* slate-800 */
  --muted: oklch(0.968 0.007 247.9);                 /* slate-100 */
  --muted-foreground: oklch(0.446 0.043 257.28);     /* slate-600 #475569 (muted 위에서도 7:1대, slate-500 금지) */
  --accent: oklch(0.962 0.018 272.31);               /* indigo-50 #EEF2FF  hover·선택 행 */
  --accent-foreground: oklch(0.398 0.195 277.37);    /* indigo-800 #3730A3 */

  --destructive: oklch(0.505 0.213 27.52);           /* red-700 #B91C1C  white 대비 약 6.5 */
  --destructive-foreground: oklch(1 0 0);

  --border: oklch(0.929 0.013 255.51);               /* slate-200 #E2E8F0 장식용(카드·구분선) */
  --input: oklch(0.554 0.046 257.42);                /* slate-500 #64748B 컨트롤 경계, 흰 바탕 대비 4.76 */
  --ring: oklch(0.511 0.262 276.97);                 /* indigo-600. 항상 offset 2px 동반 */

  /* 의미 상태색: shadcn 기본에 없어 추가(Badge·Notice·StatusBadge). 쌍은 1-5 */
  --success: oklch(0.527 0.154 150.07);              /* green-700 */
  --success-subtle: oklch(0.982 0.018 155.83);       /* green-50 */
  --success-subtle-foreground: oklch(0.448 0.119 151.33); /* green-800 */
  --warning-subtle: oklch(0.987 0.022 95.28);        /* amber-50 */
  --warning-subtle-foreground: oklch(0.414 0.112 45.9); /* amber-900 */
  --danger-subtle: oklch(0.971 0.013 17.38);         /* red-50 */
  --danger-subtle-foreground: oklch(0.444 0.177 26.9); /* red-800 */
  --info-subtle: oklch(0.977 0.013 236.62);          /* sky-50 */
  --info-subtle-foreground: oklch(0.443 0.11 240.79); /* sky-800 */

  /* 사이드바(shadcn sidebar 변수). 참조 대시보드처럼 흰 면 + 얇은 경계, 활성 항목만 indigo-50 */
  --sidebar: oklch(1 0 0);
  --sidebar-foreground: oklch(0.372 0.044 257.29);   /* slate-700 */
  --sidebar-primary: oklch(0.511 0.262 276.97);
  --sidebar-primary-foreground: oklch(1 0 0);
  --sidebar-accent: oklch(0.962 0.018 272.31);       /* indigo-50 */
  --sidebar-accent-foreground: oklch(0.398 0.195 277.37); /* indigo-800 */
  --sidebar-border: oklch(0.929 0.013 255.51);
  --sidebar-ring: oklch(0.511 0.262 276.97);

  /* 결과 패널(참조 대시보드의 어두운 indigo 카드). 청구금액·판정 결과 1곳에만 쓴다 */
  --hero-from: oklch(0.208 0.042 265.76);            /* slate-900 */
  --hero-via: oklch(0.257 0.09 281.29);              /* indigo-950 */
  --hero-foreground: oklch(1 0 0);
}

[data-theme='dark'] {
  color-scheme: dark;
  --background: oklch(0.129 0.042 264.7);            /* slate-950 #020617 */
  --foreground: oklch(0.968 0.007 247.9);            /* slate-100 */
  --card: oklch(0.208 0.042 265.76);                 /* slate-900 */
  --card-foreground: var(--foreground);
  --popover: oklch(0.279 0.041 260.03);              /* slate-800 */
  --popover-foreground: var(--foreground);

  --primary: oklch(0.673 0.182 276.94);              /* indigo-400 #818CF8 */
  --primary-foreground: oklch(0.129 0.042 264.7);    /* slate-950 */
  --secondary: oklch(0.279 0.041 260.03);
  --secondary-foreground: var(--foreground);
  --muted: oklch(0.279 0.041 260.03);                /* slate-800 */
  --muted-foreground: oklch(0.869 0.022 252.89);     /* slate-300 (400은 muted 위에서 5.9로 빠듯) */
  --accent: oklch(0.257 0.09 281.29);                /* indigo-950 */
  --accent-foreground: oklch(0.87 0.065 274.04);     /* indigo-200 */

  --destructive: oklch(0.704 0.191 22.22);           /* red-400 */
  --destructive-foreground: oklch(0.129 0.042 264.7);

  --border: oklch(0.372 0.044 257.29);               /* slate-700 */
  --input: oklch(0.554 0.046 257.42);                /* slate-500 */
  --ring: oklch(0.785 0.115 274.71);                 /* indigo-300 */

  --success: oklch(0.792 0.209 151.71);              /* green-400 */
  --success-subtle: oklch(0.2 0.04 160);             /* green-950 계열 */
  --success-subtle-foreground: oklch(0.792 0.209 151.71);
  --warning-subtle: oklch(0.2 0.04 85);
  --warning-subtle-foreground: oklch(0.837 0.128 66.29);   /* amber-400 */
  --danger-subtle: oklch(0.2 0.05 20);
  --danger-subtle-foreground: oklch(0.704 0.191 22.22);    /* red-400 */
  --info-subtle: oklch(0.2 0.04 235);
  --info-subtle-foreground: oklch(0.746 0.16 232.66);      /* sky-400 */

  --sidebar: oklch(0.208 0.042 265.76);
  --sidebar-foreground: oklch(0.869 0.022 252.89);
  --sidebar-primary: oklch(0.673 0.182 276.94);
  --sidebar-primary-foreground: oklch(0.129 0.042 264.7);
  --sidebar-accent: oklch(0.257 0.09 281.29);
  --sidebar-accent-foreground: oklch(0.87 0.065 274.04);
  --sidebar-border: oklch(0.372 0.044 257.29);
  --sidebar-ring: oklch(0.785 0.115 274.71);
}
```

주의: 위 OKLCH 값은 Tailwind 팔레트 기억값이며 **계산 검증 전**이다. 다크 subtle 배경(`oklch(0.2 …)`)은 임의 근사라 tokens.json의 기존 950 톤 hex(`green-950` 등)로 교체해 빌드가 변환한다. 확정은 1-5 스크립트 통과로 한다.

### 1-3. 코드블록: Tailwind 매핑 추가(`@theme inline`에 더할 줄)

```css
@theme inline {
  --color-success: var(--success);
  --color-success-subtle: var(--success-subtle);
  --color-success-subtle-foreground: var(--success-subtle-foreground);
  --color-warning-subtle: var(--warning-subtle);
  --color-warning-subtle-foreground: var(--warning-subtle-foreground);
  --color-danger-subtle: var(--danger-subtle);
  --color-danger-subtle-foreground: var(--danger-subtle-foreground);
  --color-info-subtle: var(--info-subtle);
  --color-info-subtle-foreground: var(--info-subtle-foreground);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
  --shadow-xs: 0 1px 2px 0 oklch(0.208 0.042 265.76 / 0.06);   /* 참조의 shadow-xs. 카드 기본 */
  --shadow-md: 0 4px 12px oklch(0.208 0.042 265.76 / 0.12);    /* 팝오버·드롭다운 */
}
```

### 1-4. 기존 design-tokens와의 매핑, 버릴 것

| 기존(v0.4) | v2 처리 |
|---|---|
| `--blue-*` 원시 | **삭제**. `--indigo-50/100/300/400/600/700/800/950`로 교체(tokens.json) |
| `--night-950/900/800` | **삭제**. 다크는 slate-950/900/800 사용 |
| `--color-primary*`, `--color-on-primary*` | `--primary`, `--primary-foreground`, `--accent(-foreground)`가 대체. `primary-hover/active`는 `bg-primary/90`, `/80` 불투명도로 표현(토큰 삭제) |
| `--color-bg-canvas / surface / surface-muted / surface-overlay` | `--background / --card / --muted / --popover` |
| `--color-text-primary/secondary/muted` | `--foreground / --muted-foreground`(secondary·muted 통합. slate-500 텍스트는 대비 여유가 작아 폐기) |
| `--color-text-danger`, `--color-border-error` | `text-destructive`, `border-destructive`(둘 다 red-700) |
| `--color-text-placeholder` | `placeholder:text-muted-foreground` |
| `--color-border-subtle / border-control` | `--border` / `--input` |
| `--color-focus-ring` | `--ring` |
| `--color-{success,warning,danger,info}-{solid,on-solid,subtle,on-subtle}` | subtle 쌍은 1-2의 `-subtle(-foreground)`로 유지. solid 쌍은 success·destructive만 유지, warning·info solid는 **삭제**(채움 버튼에 안 씀. warning-solid 금지 규칙도 함께 소멸) |
| `--space-*`, `--shadow-*`, `--duration-*`, `--easing-*`, `--z-index-*` | Tailwind 기본 스케일(4px 배수 동일)로 대체. `--z-index-*`는 shadcn 오버레이 z-50 단일로 통일하고 toast만 z-[60]. 값이 같은 것은 tokens.json에서 제거 |
| `--radius-sm/md/lg/xl` (6/10/14/20px) | **삭제**. 이름이 Tailwind `@theme`의 `--radius-*`와 충돌한다. `--radius`(8px) 하나에서 파생 |
| `--size-control-sm/md/lg` (36/44/52) | 데스크톱 기본 36px(`h-9`), 터치 기기는 44px. 1-6 참조 |
| `--font-*` 단축 속성 | Tailwind `text-xs/sm/base...` + 2장 스케일로 대체 |

### 1-5. 대비 쌍(`front/design-tokens/scripts/contrast-pairs.mjs` 갱신 목록)

라이트·다크 모두 텍스트 4.5, 비텍스트 3.0. 이름은 shadcn 변수로 바꾸고 mjs에 OKLCH 파서(또는 hex 원본 사용)를 둔다.

| 종류 | 전경 / 배경 |
|---|---|
| 텍스트 | `foreground` / `background`·`card`·`muted`·`popover`·`accent` |
| 텍스트 | `muted-foreground` / `background`·`card`·`muted`·`accent` |
| 텍스트 | `primary-foreground` / `primary`, `primary/90`(hover) |
| 텍스트 | `accent-foreground` / `accent`, `sidebar-accent-foreground` / `sidebar-accent` |
| 텍스트 | `destructive` / `card`·`muted`(오류 문구), `destructive-foreground` / `destructive` |
| 텍스트 | `{success,warning,danger,info}-subtle-foreground` / 같은 이름의 `-subtle`(4쌍) |
| 텍스트 | `success` 위 `primary-foreground`(green solid 채움이 필요할 때만) |
| 텍스트 | `sidebar-foreground` / `sidebar`, `hero-foreground` / `hero-from`·`hero-via` |
| 텍스트 | 링크 `primary`(밑줄 텍스트) / `card`·`background` |
| 비텍스트 | `input` / `card`·`background`(다크는 `muted`도). `ring` / `background`·`card`·`primary`(offset 있으니 `background` 기준). `destructive`(테두리) / `card` |
| 기대 미달(표시만) | `muted-foreground` / `muted` 위 slate-500 변형이 없으므로 없음. `border`(장식) / `card`는 3:1 대상 아님 |

테스트 기준 유지: 2-5의 "링크 vs 본문 색 구분 3:1 미달 -> 본문 링크 밑줄 필수", "focus ring vs primary 버튼 1.0 -> offset 필수"는 indigo에서도 같으므로 규칙 유지.

### 1-6. 크기·밀도 토큰 (데스크톱 조밀형)

```css
:root {
  --control-h: 2.25rem;     /* 36px: Input, Select, Button(default), DatePicker 트리거 */
  --control-h-sm: 2rem;     /* 32px: 테이블 행 내 버튼, 툴바 아이콘 버튼 */
  --control-h-lg: 2.5rem;   /* 40px: 페이지 단위 주 행동(청구 제출 등) 1개 */
  --page-max: 80rem;        /* 1280px(참조 max-w-7xl) */
  --form-max: 48rem;        /* 768px. 폼 화면 폭 상한 */
  --sidebar-w: 14rem;       /* 224px */
  --sidebar-w-icon: 3rem;   /* 48px */
  --topbar-h: 3rem;         /* 48px (참조 헤더 64px보다 낮춤) */
}
@media (pointer: coarse) {
  :root { --control-h: 2.75rem; --control-h-sm: 2.75rem; --control-h-lg: 3rem; } /* 터치는 44px 유지(접근성) */
}
```

규칙: v0.4 "44px 항상"을 "`pointer: coarse`에서 44px, 마우스 환경에서 36px"로 바꾼다(R1-07 반영). 모바일 폭(<768px) 레이아웃도 `pointer: coarse` 규칙을 따른다. 입력 글자는 데스크톱 14px, `pointer: coarse`에서 16px(iOS 확대 방지). 이에 따라 `check-font-input.mjs`의 "입력 >= 16px"을 "coarse에서 16px"로 완화해야 한다(9-3).

## 2. 타이포

- 자체 호스팅: npm `pretendard`. **동적 서브셋 CSS를 쓴다** 권장: `import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'`(한글 서브셋 약 90 파일을 필요한 만큼만 로드). 대안: 단일 가변 `PretendardVariable.woff2`(약 2MB) 하나를 `@font-face`로 직접 선언. 패키지 내 정확한 경로는 설치 후 확인(coder).
- CSP 대응: `font-src 'self'`는 `data:`를 막는다. Vite가 작은 폰트를 base64로 인라인하지 않도록 `build.assetsInlineLimit: 0`(또는 폰트 확장자만 제외)이 필요하다. 빌드 후 `dist/` CSS에 `data:font`가 없는지 csp-check에 추가한다. `font-display: swap`, 본문 폰트 1개만 `<link rel="preload" as="font" type="font/woff2" crossorigin>`.
- `--font-sans`: `'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif`(기존 스택 유지). 숫자는 `font-variant-numeric: tabular-nums`(금액·주민번호·전화번호). 코드·키는 `ui-monospace`.

| 용도 | 크기/행간 | 굵기 | Tailwind |
|---|---|---|---|
| 캡션·배지·테이블 보조 | 12/16 | 500 | `text-xs` |
| 본문·폼·테이블·사이드바 항목 | 14/20 | 400 (라벨 500) | `text-sm` |
| 카드 제목·섹션 제목 | 15/22(`text-[15px]`을 피하려면 16/24) | 600 | `text-base font-semibold` |
| 페이지 제목 | 20/28 | 700 | `text-xl font-bold tracking-tight` |
| 핵심 수치(청구금액·실손 결과) | 24/32 | 700 | `text-2xl font-bold tabular-nums` |

본문 기본은 14px(참조 대시보드는 12~14). 장문 안내(동의 문구 등)만 `text-sm leading-6`. 12px 미만 금지(참조의 `text-[11px]`는 가져오지 않는다).

## 3. 앱 셸

제안: **사이드바 + 상단바로 전환**. 이유: 메뉴가 9개로 늘어 상단 탭(현재 5개)이 360px·1280px 모두에서 넘친다. 데스크톱이 주 사용처. 도구류(실손·고지의무·보험사)를 업무 흐름과 분리해 보여줄 수 있다. 사이드바는 접으면 아이콘 레일(48px)이 되어 폼 폭을 확보한다.

```
┌ 사이드바 224px ┬ 상단바 48px ──────────────────────────────────────────┐
│ [BZ] inzent    │ ☰(모바일/접기)  홈 / 고객 / 홍길동            [기기 키 ●등록됨] [👤 데모 설계사2 ▾] │
│ 업무           ├────────────────────────────────────────────────────────┤
│  ⌂ 홈          │  페이지 영역 (max 1280, 패딩 24/16)                     │
│  ☺ 고객        │                                                        │
│  ▤ 청구        │                                                        │
│  ▦ 보장분석    │                                                        │
│ 도구           │                                                        │
│  ∑ 실손 계산기 │                                                        │
│  ⚖ 고지의무 판정│                                                       │
│  ▣ 보험사 목록 │                                                        │
│ 관리           │                                                        │
│  ⚙ 조직(권한) │                                                        │
│  ⛨ 보안        │                                                        │
└ 접기 ◂ ────────┴────────────────────────────────────────────────────────┘
```

- shadcn `Sidebar`(collapsible="icon"), `SidebarGroup` 3개(업무 / 도구 / 관리), 활성 항목 `data-active` = `bg-sidebar-accent text-sidebar-accent-foreground` + `aria-current="page"`. 항목 높이 32px(터치 40px), 글자 14px, 아이콘 16px(`icons.tsx` 재사용 또는 lucide, 9-4).
- **조직**은 소유자·관리자에게만 보인다(권한 없으면 항목 제거, 비활성 표시 안 함). 홈은 대시보드(오늘 할 일·최근 고객·미동의 고객·제출 대기 청구).
- 상단바: 왼쪽 SidebarTrigger + Breadcrumb(고객 > 홍길동처럼 상세 깊이), 오른쪽 "기기 키" 상태 배지(R1-01의 한 줄 상태, 클릭 시 보안 페이지) + 사용자 메뉴(DropdownMenu: 계정, 로그아웃). 조직명·역할은 사용자 메뉴 안에 둔다(현재 본문 위 "데모 설계사2 · 소유자" 줄 제거).
- 모바일(<768px): 사이드바는 숨기고 상단바의 ☰로 **Sheet**(Radix Dialog, 좌측)에서 연다. 같은 메뉴 구성. 항목 터치 44px, 항목 선택 시 자동 닫힘. 본문 패딩 16px, 하단 고정 액션 바는 `safe-area-inset-bottom`.
- 사이드바 접힘 상태 저장: shadcn 기본은 `document.cookie`에 쓴다. 쿠키 대신 `localStorage`로 바꾼다(9-4, 서버 쿠키 정책과 분리). 폭 CSS 변수는 React `style` 속성이므로 CSP 안전.
- 상태 표시 규칙: 로고 옆에 "개발용 배지"를 두지 않는다. 스테이징 환경 표시만 사이드바 하단에 작게 `STAGING`(Badge neutral).

## 4. 화면별 레이아웃 (공통: 페이지 제목 20px + 오른쪽 주 행동 버튼, 카드 `rounded-lg border shadow-xs p-4`, 섹션 간 16px)

### 4-1. 고객 목록
```
고객 (총 128)                                   [⬆ 일괄 업로드] [＋ 고객 등록]
[🔍 이름·전화 검색.........] [⛛ 필터·정렬 ▾]  [동의 미완료 ×] [칩: 퍼널=상담중 ×]
┌────────────────────────────────────────────────────────────────────┐
│ 이름 │ 전화 │ 퍼널(StatusBadge) │ 동의(StatusBadge) │ 최근 청구 │ ⋯ │
└────────────────────────────────────────────────────────────────────┘
행 높이 40px, 호버 bg-accent/50, 행 클릭=상세. 페이지네이션 하단 우측.
```
- 툴바 한 줄(R1-17): 검색 Input(flex-1, max 320) + 퍼널 아이콘 버튼 하나. 아이콘 버튼은 Popover(필터: 퍼널 단계 체크, 동의 상태 / 정렬: RadioGroup 이름·최근 등록·최근 청구). 선택된 필터는 칩으로 노출(칩 ×로 해제), 정렬이 기본값이 아니면 아이콘에 점 표시.
- 주민번호·계좌는 목록에 표시하지 않는다. 동의 열: 완료(success)/대기(warning)/없음(neutral) + 텍스트.
- 빈 상태: 일러스트 없이 한 줄 안내 + "고객 등록" 버튼.
- **일괄 업로드**(R1-08)는 Dialog(max-w-3xl) 3단계 Stepper: ① 템플릿 내려받기 + 파일 드롭(CSV·XLSX, FileDropzone) ② 미리보기 테이블(행별 상태: 정상/오류/중복(blind index)/동의 필요, 오류 행만 보기 토글) ③ 등록 확인(정상 N건 등록, 오류·중복은 건너뜀 선택). 결과는 요약 Notice + 오류 CSV 내려받기.

### 4-2. 고객 등록 (Sheet 또는 페이지. 기본은 페이지 `max-w-3xl`)
```
고객 등록                                                [취소] [등록]
┌ 기본 정보 ───────────────────────────────────────────────────────┐
│ 이름 *            │ 전화번호                                    │
│ [____________]    │ [010-____-____]                             │
│ 주민등록번호 *  [______]-[•••••••] 👁   생년월일 1985-03-07 · 남 │ <- 자동 표시(읽기 전용 텍스트)
│ 주소   [우편번호 ____] [🔍 주소 검색]                            │
│        [도로명/지번 주소 ______________________________]         │
│        [상세 주소 ____________]                                  │
│ 메모(선택) [Textarea 2행]                                        │
└──────────────────────────────────────────────────────────────────┘
등록 후 안내: "다음 단계: 개인정보·고유식별정보 동의 요청"(U-2)
```
- 2열 그리드(`grid-cols-2 gap-x-4 gap-y-3`), 모바일 1열. 입력 높이 36px, 라벨 12px/500 위, 도움말 12px.
- RrnInput(R1-09/12/13): **13자리 연속 마스킹 입력 하나**(앞 6 + `-` + 뒤 7, 뒤 7자리는 기본 가림, 👁 누르는 동안만 평문, 10초·blur 자동 재가림). 13자리 완성 시 체크섬 검사 -> 생년월일(세기 규칙은 R1-12)·성별(홀수 남 짝수 여)을 입력칸 오른쪽에 **읽기 전용 텍스트**로 보여 준다(입력칸 없음, 저장값만 채움). 7번째 자리가 유효하지 않으면 필드 오류.
- 중복(blind index)은 13자리 완성 시 비동기 확인 -> 중복이면 "이미 등록된 고객입니다 [열기]" 인라인 Notice(warning), 등록 버튼 비활성은 하지 않고 확인 후 진행.
- 주소: 버튼으로 AddressSearch Dialog(도로명·지번 탭, 검색 결과 리스트에서 선택하면 우편번호·주소 자동 채움), 상세 주소만 직접 입력. 방식 결정(9-5) 전에는 버튼 + 수동 입력 fallback.
- 날짜 입력이 필요하면 DatePicker(5장) 사용. 생년월일 입력칸은 만들지 않는다.

### 4-3. 고객 상세
```
홍길동  [StatusBadge 상담중] [동의 대기]                [청구 작성] [⋯]
010-1234-5678 · 1985-03-07 · 남 · 서울 …(주소 한 줄)
[기본][동의][청구][보장분석][메모]   <- Tabs(밑줄형, URL 쿼리와 동기)
```
- 기본: 2열 DescriptionList(이름·전화·주소·유입 경로). 주민번호는 "고유식별정보 열람" 버튼(2단계 인증·기기 키 필요) 눌러야 표시, 표시 시 10초 후 재마스킹.
- 동의: 동의 항목 표(항목·상태·일시·방식). 상단에 **미동의 시 경고 Notice** "동의가 없으면 청구를 제출할 수 없습니다" + [서명 받기(대면)] [동의 링크 보내기]. 동의 완료 후엔 요약 한 줄로 접는다(U-2).
- 청구: 이 고객 청구 목록(StatusBadge: 작성중·제출·완료·반려), 행 클릭=청구 상세. 빈 상태에 "청구 작성" 버튼.
- 보장분석: 저장된 분석 목록(분석일·증권 수·요약), [새 분석] 버튼(고객 선택 상태로 보장분석 화면 이동). 클릭하면 결과 보기(복호화 후 표시, U-3).
- 메모: Textarea + 저장. 안내문은 "등록한 기기에서 열람 가능"(R1-15). 로컬 전용으로 오해시키는 문구 금지.

### 4-4. 청구 작성
추천: **섹션형(한 페이지 + 우측 sticky 요약)**. 단계형은 PC에서 왕복 비용이 크고, 입력량이 적다(고객 선택·사고·첨부 3묶음). 입력 완성도는 우측 체크리스트로 보여 준다.
```
청구 작성                                           [임시 저장] [제출]
┌ 본문 (max 720) ──────────────────────────┐ ┌ 요약 sticky 280 ┐
│ 1 보험 종류   (손해)(생명)(배상책임)(펫)   │ │ 피보험자 —      │
│ 2 피보험자    [🔍 고객 검색 Combobox ▾]   │ │ 보험 종류 손해  │
│    없으면 [빠른 고객 등록] (Sheet)         │ │ ☑ 동의 확인     │
│ 3 사고 정보 (한 섹션, 2열)                │ │ ☐ 사고일        │
│    사고 유형(RadioGroup 가로) │ 사고일 DatePicker │ │ ☐ 첨부 1건 이상 │
│    사고 장소 │ 사고 원인 (Textarea 2행)    │ │ 예상 청구액 ₩ — │
│ 4 서명 방식   (대면)(비대면 링크) ToggleGroup │ │ [제출] 비활성   │
│ 5 첨부 서류   [FileDropzone]               │ └─────────────────┘
└────────────────────────────────────────────┘
```
- 보험 종류: ToggleGroup `type="single"` 배지형 4종(R1-18), 선택 시 `bg-accent border-primary text-accent-foreground`, 색 + 체크 아이콘 병행. 선택이 바뀌면 아래 필드 구성이 바뀐다(예: 실손은 청구금액 계산 링크 노출).
- 피보험자: CustomerCombobox(이름·전화 검색, 결과 행에 동의 StatusBadge). 이름 직접 입력 필드 삭제(R1-19). 동의 없는 고객을 고르면 필드 아래 warning Notice + 제출 버튼 비활성(U-2 게이트), 사유 툴팁 제공.
- 사고 정보: "사고 유형·사고일"과 "사고정보(장소·원인)"를 **한 섹션**으로 합친다(R1-20). 데이터 모델이 둘인지는 coder 확인 대기(9-6).
- 첨부: FileDropzone(5장). 건수·용량 한도 표시는 설정값(R1-21).
- 하단 모바일: 요약은 접힌 하단 바(제출 버튼 + "체크리스트 N/5")로 변경.
- 성능: 첨부 썸네일은 업로드 직후 생성·가상화(50장 이상이어도 스크롤 유지).

### 4-5. 보장분석
```
보장분석                    [사용법 보기 ▶]  (입력은 접힘)
┌ 입력 ▾ (분석 전 펼침, 분석 완료 시 자동 접힘 Collapsible) ┐
│ 고객 [CustomerCombobox]  증권 텍스트/파일 [Textarea 또는 드롭존] [분석] │
└────────────────────────────────────────────────────────────┘
[분석 결과] [저장된 분석 (N)]   <- Tabs
 결과: 요약 카드 3개(가입 건수·총 보장·미가입 항목) + 보장 표(필터 "가입된 항목만") + [저장]
 목록: 고객·분석일·증권 수·[열기][삭제]
```
- 입력 접힘(R1-05): 분석 완료 시 Collapsible을 닫고 헤더에 "입력 다시 열기" + 입력 요약 한 줄. 결과가 최상단.
- 저장: 결과 영역 [고객별 저장] 버튼 + 저장 상태 배지("암호화되어 서버에 저장됨"). 고객 필수(R1-03).
- 사용법 모달: Dialog(max-w-3xl) 내 `<video controls>` 자리(영상 미수령 시 placeholder 이미지 + 안내). 영상 파일은 same-origin 자산(`media-src 'self'` 확인, 9-8).
- 용어: "분석 결과"(R1-06). 주민번호 입력 미리보기는 v0.4 MaskedText 규칙 유지.

### 4-6. 보안
```
보안 설정
┌ 2단계 인증                                  [설정 필요 StatusBadge] ┐
│ 설명 1~2줄                                                           │
│ [설정 시작] -> 인라인 전개:  ┌ QR 160px ┐  1) 앱에서 QR 스캔           │
│                              └──────────┘  2) 6자리 코드 [InputOTP] [확인] │
│ ▸ QR을 스캔할 수 없나요? 직접 입력(Collapsible: 설정 키 + 복사 버튼)   │
└──────────────────────────────────────────────────────────────────────┘
이 기기 암호 키  [● 등록됨]  [기기 관리 →]    <- 카드 아닌 한 줄 행(R1-01)
기기를 모두 잃었을 때(키 분실 선언)  → 링크 (위험 작업은 destructive 텍스트 링크)
```
- QR(R1-02)은 `qrcode`로 canvas/SVG 생성(외부 이미지 금지, CSP img-src 'self'/data는 canvas 사용). 6자리 코드 입력은 `input-otp` 후보인데 스타일 주입 여부는 조사(6장). 대안: Input 6칸 자체 구현.
- 안내 문구의 긴 설명 카드를 없애고 한 줄 행 2개(2단계·기기 키)로 줄인다. 위험 링크는 하단으로 분리.

### 4-7. 실손 계산기 (참조 대시보드 탭 1)
```
실손 계산기 (2~5세대)                              [청구에 반영]
┌ 입력 (좌 5/12) ──────────────┐ ┌ 결과 (우 7/12, 결과 hero 카드) ┐
│ 세대 선택 ToggleGroup 4종(2·3·4·5세대), 세대별 옵션 Collapsible │ │ 예상 지급액 ₩ 0,000,000 │
│ 급여·비급여·특약·처방 입력(숫자, 우측 정렬, mono) │ │ 항목별 표 + 산식 노트 │
└──────────────────────────────┘ └────────────────────────────┘
```
- 입력 변경 즉시 결과 갱신(제출 버튼 없음, 디바운스 150ms). hero 카드는 1-2의 `--hero-*` 그라데이션 사용(화면당 1곳).
- 청구 연결: 고객·청구가 있으면 "이 계산을 청구에 반영" 버튼. 단독 사용 시 고객 선택 없이 동작(저장 안 됨 Notice).
- 금액 입력은 천 단위 자동 쉼표 표시, 값은 정수.

### 4-8. 고지의무 판정
```
고지의무 판정                       [초기화]
┌ 입력(좌) 질환·수술·입원·투약 기간 ┐ ┌ 판정 결과(우) ┐
│ 질병/진단코드 Combobox, 기간 DatePicker 범위 │ │ 알릴 대상 N건   │
│ 가입 예정 보험 종류 ToggleGroup              │ │ 항목 리스트(근거 + 기준 기간) │
└──────────────────────────────────┘ └───────────────┘
```
- 결과 항목 StatusBadge(알릴 것 danger-subtle / 확인 필요 warning-subtle / 해당 없음 neutral). 법적 면책 문구는 결과 하단 Notice(info) 고정.
- 고객 선택은 선택 사항.

### 4-9. 보험사 목록
```
보험사 포털·팩스 (47)           [🔍 검색] [분류 ▾ 손해·생명·공제…]
테이블: 보험사 │ 분류(Badge) │ 팩스 [복사] │ 포털 [↗] │ 비고
```
- 팩스는 복사 버튼(성공 시 Toast "복사했습니다", 번호는 토스트에 넣지 않음), 포털 링크는 `rel="noopener noreferrer" target="_blank"`. 행 높이 40px. 청구 작성에서 "보험사 선택" 시 이 데이터를 Combobox로 재사용.

## 5. 컴포넌트

### 5-1. 쓸 shadcn 컴포넌트(`front/ui/src/shadcn/`)

이미 있음: badge, button, calendar, card, checkbox, collapsible, command, date-picker, dialog, input, label, popover, radio-group, select, separator, sonner(6장), table, textarea, toggle-group, toggle, tooltip.
추가 필요: `sidebar`, `sheet`, `tabs`, `dropdown-menu`, `breadcrumb`, `scroll-area`, `form`(react-hook-form 도입 여부는 9-7), `alert`(Notice 대체), `skeleton`, `pagination`, `progress`, `input-otp`(스타일 주입 조사 후), `avatar`(선택).
제외: sonner·drawer(vaul)·chart·carousel, `animate-pulse` 상시 점멸. `Select`는 v0.4의 네이티브 우선 규칙을 폐기하고 shadcn Select(Radix)를 쓰되 3개 미만 선택지 또는 모바일 긴 목록은 ToggleGroup/네이티브.

### 5-2. `front/ui`에 둘 조합 컴포넌트 (위치는 ARCHITECTURE §0 확인 후 coder. 템플릿 `tooling/templates/`)

| 컴포넌트 | 구성 | 핵심 규칙 |
|---|---|---|
| DatePicker | Popover + Calendar + 직접 입력 Input | **R1-11**: Popover는 트리거 바로 아래 `side="bottom" align="start"`, 공간 부족 시 `collisionPadding`·`avoidCollisions`로 위로 뒤집힘. 입력창에 `YYYY-MM-DD` 마스크(숫자만 입력 시 하이픈 자동), 오늘 버튼, 연·월 Select 드롭다운(`captionLayout="dropdown"`, 생년월일은 1900~올해), 한국어 로케일, 일요일 시작. 네이티브 `<input type=date>`는 전면 금지. 열렸을 때 선택일에 포커스, Esc로 닫고 트리거로 복귀. 값 타입은 `'YYYY-MM-DD' | ''` 문자열(타임존 이슈 회피) |
| RrnInput | Input 2개(앞6/뒤7) 또는 단일 마스크 + 보기 토글 | v0.4 SensitiveField(rrn) 승계. 13자리 숫자 문자열 반환, 체크섬·세기 판정은 `@bozone/shared` 함수 사용(ui는 로직 없음), 파생값(생일·성별)은 부모가 표시 |
| AddressSearch | Dialog + Tabs(도로명/지번) + 결과 리스트(Command) | 선택 시 `{zip, road, jibun}` 콜백. 구현은 api 경유 검색 또는 외부 스크립트(9-5) |
| FileDropzone | 드롭 영역 + 파일 목록 | 클릭·드래그·붙여넣기, 다중, 건별 진행률 `Progress`, 이미지 썸네일(`URL.createObjectURL`, `img-src blob:` 확인 9-8), 드래그로 순서 변경(키보드: 위/아래 버튼), 한도 초과 즉시 거부 메시지, 드래그 중 `bg-accent border-primary border-dashed` |
| CustomerCombobox | Popover + Command | 이름·전화 부분 일치 검색(서버 검색 + 디바운스 200ms, 결과 20건), 행에 이름·전화 끝 4자리·동의 StatusBadge, 하단 "새 고객 빠른 등록" 항목 -> Sheet |
| StatusBadge | Badge + 아이콘 + 텍스트 | `status` 유니언으로 tone·아이콘·라벨 매핑(고객 퍼널, 동의, 청구, 암호키 등). 색 단독 금지 |
| ToggleBadgeGroup | ToggleGroup single 래퍼 | 청구 보험 종류·세대 선택용. 선택 상태 체크 아이콘, `aria-label` 필수, 해제 불가(`onValueChange` 빈 값 무시) |
| AppShell | SidebarProvider + AppSidebar + Topbar + Outlet | 라우터 비의존(링크 렌더러 주입, v0.4 AppHeader 승계). `navItems` 배열 + `visible(role)` |
| PageHeader | 제목 + breadcrumb + actions 슬롯 | 20px 제목, 오른쪽 주 행동 1개 |
| DescriptionList | dl 기반 2열 | 고객 상세·결과 요약 |
| EmptyState | 한 줄 안내 + 버튼 | 일러스트 없음 |
| StepDialog | Dialog + 진행 표시 | 일괄 업로드 3단계 |
| Notice | shadcn Alert 래퍼 | v0.4 Notice 승계(tone 4종 + 아이콘) |
| Toast | **자체 구현 유지**(6장) | 기존 `front/ui/src/Toast.tsx`(Radix toast) |

폐기·교체: 기존 `Button/TextField/Select/Checkbox/RadioGroup/Dialog/Badge/Field/AppHeader`의 CSS Modules 버전은 shadcn 대응물이 화면에 적용되면 제거(전환기에는 공존, `shadcn/`가 우선). `Field`(라벨·도움말·오류 래퍼)는 유지하되 내부를 shadcn Label + Tailwind로 이식.

### 5-3. 컴포넌트 공통 규칙(개정)

- 상태 변형: cva의 `variant`·`size` + `data-slot`(shadcn 기본). v0.4 `data-variant` 규칙은 **신규 shadcn 컴포넌트에는 적용하지 않는다**.
- 색은 shadcn 시맨틱 클래스(`bg-primary` 등)만. `bg-indigo-600`·`text-[#...]`·임의 값(`w-[137px]`) 금지(예외: 1-6의 길이 변수). 린트(eslint tailwind) 도입은 9-7.
- 포커스: `focus-visible:ring-2 ring-ring ring-offset-2 ring-offset-background`. offset 생략 금지.
- hover는 터치 기기에서 고착되지 않도록 Tailwind 4의 `hover:`(기본이 `@media (hover: hover)`)를 그대로 쓴다.
- 모션: `tw-animate-css` 기본 + `motion-reduce:` 에서 제거.
- 입력 계열: 높이 `h-(--control-h)`, `text-sm`, coarse에서 `text-base`.

## 6. CSP 주의 (`style-src 'self'`)

런타임에 `<style>` 태그를 만드는 라이브러리는 차단된다. React `style` 속성과 `element.style.x = …`(CSSOM)은 허용된다. 조사는 researcher 담당, 확인 전까지 다음처럼 취급한다.

| 라이브러리/컴포넌트 | 알려진 위험 | 대응 |
|---|---|---|
| sonner (`shadcn/sonner.tsx`) | 로드 시 `<style>` 주입(알려짐) | **쓰지 않는다. 자체 Toast(Radix toast) 유지가 필요**. 이미 `front/ui/src/Toast.tsx` 존재. `shadcn/sonner.tsx`는 제거 후보 |
| vaul (shadcn drawer) | `<style>` 주입 | 쓰지 않는다. 모바일은 Sheet(Radix Dialog) |
| shadcn chart (recharts) | `ChartStyle`이 `<style dangerouslySetInnerHTML>` 사용 | 쓰지 않는다. 필요하면 CSS 변수를 인라인 style 속성으로 |
| cmdk (Command) | 확인 필요(내부 style 태그 여부) | **조사 필요**. 이미 `shadcn/command.tsx` 있음, 위험하면 Combobox를 Popover + 자체 리스트로 |
| react-day-picker (Calendar) | CSS 파일 import 방식이라 대체로 안전 | 조사 후 확인 |
| input-otp | 확인 필요 | 조사 후, 실패하면 6칸 Input 자체 구현 |
| Radix 전체 | 대부분 style 속성(안전). Radix ScrollArea는 `<style>` 주입 이력 있음 | ScrollArea는 조사 후 사용, 위험하면 `overflow-auto`로 대체 |
| Tailwind 4 빌드 산출 | 정적 CSS 파일(안전) | 해당 없음 |
| 폰트 | `font-src 'self'`, data: 불가 | 2장 참조 |
| QR | 이미지가 `data:`면 `img-src` 필요 | canvas 사용 또는 `img-src data:` 허용 여부 확인 |

검증 방법(coder/web-tester): 스테이징 CSP 헤더로 각 화면을 열어 콘솔 CSP 위반 0건을 `done_when`에 넣는다. `front/web`의 csp-check에 "런타임 style 태그 0개" 단언 추가를 제안한다.

## 7. 용어집 (R1-06, 화면·토스트·버튼 전체에서 통일)

| 사용 | 쓰지 않는 말 | 비고 |
|---|---|---|
| 분석, 분석 결과, 분석하기 | 파싱, 파싱 결과, 해석 | 보장분석 화면. 기술 용어 비노출 |
| 고객 | 피보험자(청구 폼 라벨만 "피보험자"), 고객님, 계약자 | 청구 안에서 선택하는 고객은 "피보험자" 라벨 하나로만 |
| 등록 | 추가, 생성, 가입 | 고객·기기·조직원 등록. "가입"은 보험 가입에만 |
| 일괄 업로드 | 대량 등록, 임포트 | 파일 업로드 후 일괄 등록 |
| 청구, 청구서 | 클레임, 신청 | 작성중·제출됨·완료·반려 |
| 제출 | 전송, 발송 | 보험사로 보내는 행위. 동의 링크는 "보내기" |
| 동의 | 승인, 허락 | 고객 개인정보·고유식별정보 동의. 기기·조직원 쪽은 "승인" |
| 고유식별정보 | 민감정보(화면 문구), 주민번호(열람 버튼 제외) | 주민번호는 항목명으로만 |
| 기기 키 | 암호 키, 키 | 상태 배지·사이드 메뉴 문구. 안내문엔 "이 기기의 암호 키" 허용 |
| 2단계 인증 | 2FA, OTP, MFA | 입력 라벨은 "인증 코드(6자리)" |
| 실손 계산기 | 실손 연산, 실손 엔진 | |
| 고지의무 판정 | 알릴의무 판정기, 심평원 조회 | 참조는 "알릴의무"였으나 화면 표기는 고지의무로 통일(9-9) |
| 보험사 목록 | 전 보험사 팩스/포털, 포털·팩스 | 부제로 "포털·팩스" 허용 |
| 조직, 조직원, 소유자, 관리자, 보조자 | 팀, 멤버, 오너 | 역할 4종 고정 |
| 저장됨 / 저장 안 됨 | 로컬 저장, 서버 저장(사용자 문구에서) | "이 기기에서만"은 쓰지 않음. "등록한 기기에서 열람" |
| 취소 / 닫기 / 삭제 | 확인(제출용 버튼 라벨로 단독 사용 금지), 지우기 | 확인 버튼은 동사형("등록", "제출", "저장") |
| 서비스명 | bozone / inzent | 변경 지시 전까지 코드·화면 `bozone` 유지, 문구는 상수 한 곳(`BRAND_NAME`)에서만 참조해 일괄 교체 가능하게 한다 |

문구 규칙: 존댓말 해요체 한 가지로 통일("저장했어요"가 아니라 UI는 "저장했습니다" 합쇼체 유지, 현행 기준). 오류 문구는 원인 + 해결 한 문장. 금액은 `1,234,567원`.

## 8. 리뷰 항목 대조표 (UI 항목)

| 항목 | 반영 위치 |
|---|---|
| R1-01 기기 키 카드 -> 상태 한 줄 | 4-6 보안(한 줄 행), 3장 상단바 기기 키 배지 |
| R1-02 QR | 4-6 보안(QR + 직접 입력 접기), 6장(QR 이미지) |
| R1-03 보장분석 목록·서버 저장 | 4-5 보장분석(저장된 분석 탭), 4-3 상세 보장분석 탭 |
| R1-04 사용법 모달 | 4-5 보장분석(사용법 보기 Dialog, 영상은 사용자 제공) |
| R1-05 입력 접힘 | 4-5(Collapsible 자동 접힘) |
| R1-06 용어 통일 | 7장 용어집, 4-5 |
| R1-07 조밀한 입력 | 1-6 밀도 토큰, 4-2 2열 폼, 5-3 |
| R1-08 일괄 업로드 | 4-1(StepDialog 3단계), 5-2 StepDialog |
| R1-09 중복 구분 | 4-2 RrnInput의 blind index 인라인 확인 |
| R1-10 주민번호 뒷자리 저장 | 4-2 RrnInput(13자리), 5-2 RrnInput (저장은 coder/architect) |
| R1-11 날짜 선택 | 5-2 DatePicker(위치·마스크·드롭다운), 4-2·4-4·4-8 사용처 |
| R1-12 생년월일 자동 | 4-2(읽기 전용 표시, 입력칸 삭제) |
| R1-13 성별 자동 | 4-2(읽기 전용 표시, 저장값만) |
| R1-14 주소 검색 | 4-2 주소 영역, 5-2 AddressSearch, 9-5 |
| R1-15 진료 메모 문구 | 4-3 메모 탭, 7장 용어집 |
| R1-16 동의 시점 | 4-3 동의 탭, 4-2 등록 후 안내, 4-4 게이트 |
| R1-17 툴바 정리 | 4-1(검색 + 퍼널 아이콘 Popover) |
| R1-18 보험 종류 배지 | 4-4(ToggleBadgeGroup) |
| R1-19 피보험자 Combobox | 4-4, 5-2 CustomerCombobox |
| R1-20 사고 섹션 통합 | 4-4 사고 정보(데이터 모델 확인은 9-6) |
| R1-21 첨부 한도 | 4-4 첨부, 5-2 FileDropzone(한도 표시, 값은 설정) |
| R1-22 드래그 업로드 | 5-2 FileDropzone, 4-4 |
| R1-23 조직 관리 | UI 항목 아님(흐름 점검). 메뉴 위치만 3장(관리 그룹) |
| U-4 참조 기능 4종 | 4-7 실손, 4-8 고지의무, 4-9 보험사 목록, 감사 로그 검증은 관리 화면(미작성, 9-10) |

## 9. 결정 대기·질문

1. 토큰 원천: 현행(tokens.json hex + 빌드 변환)을 추천. 대안은 OKLCH를 원천으로 하고 contrast.mjs에 OKLCH 파서 추가. architect 결정.
2. 사이드바 내비 전환: 추천안으로 제안. 사용자 확인 필요(상단 탭 유지 대안 가능).
3. v0.4 "입력 16px 이상" 강제를 "coarse 포인터에서만"으로 완화(`check-font-input.mjs`·테스트 수정 필요). Master 승인.
4. 아이콘 라이브러리(lucide-react vs 기존 `icons.tsx`), 사이드바 접힘 상태의 localStorage 저장.
5. 주소 검색 방식(행안부 API 경유 vs 카카오 우편번호): 조사 후. 카카오 스크립트는 `script-src`·외부 전송 문제.
6. 사고 정보 두 항목이 저장 모델상 둘인지 coder 확인(R1-20).
7. 폼 라이브러리(react-hook-form + zod) 도입 여부, Tailwind 린트.
8. CSP: 영상 `media-src`, 썸네일 `img-src blob:`, QR `data:` 허용 범위 확인(devops/researcher).
9. 화면 표기를 고지의무로 통일할지(참조는 알릴의무). 서비스명 inzent 전환 시점.
10. 감사 로그 검증 화면(U-4 ④)과 홈 대시보드 상세는 이 문서 범위 밖(후속).
11. 대비 검사: 1-2의 OKLCH 값은 미계산 상태다. 구현 첫 단계에서 `check-contrast`를 새 쌍(1-5)으로 돌려 실패 쌍을 조정한다.

## 10. 변경 이력

| 버전 | 날짜 | 내용 |
|---|---|---|
| v2.0 | 2026-11-26 | shadcn 도입안 최초 작성. indigo/slate OKLCH 토큰(라이트·다크), 데스크톱 조밀 스케일, Pretendard 자체 호스팅, 사이드바 앱 셸, 화면 9종 와이어프레임, 컴포넌트 목록, CSP 위험표, 용어집, R1 대조표. v0.4와 충돌하는 부분은 이 문서가 우선 |
