# 디자인 스펙 v0.3 재검증

- 일자: 2026-11-11 / 검증자: bozone-reviewer
- 대상: `design/DESIGN_SPEC.md` v0.3, `design/tokens.draft.json` v0.3 (커밋 d33c234)
- 이전 판정: `review/2026-11-11_design-spec-review.md` (v0.2, FAIL)
- 방법: `review/scripts/verify_design_tokens.py` 를 v0.3 JSON 구조에 맞게 다시 써서 실행(Python 3.14, exit 0). 이름 생성 규칙은 JSON `$description` 을 스크립트 안에서 따로 구현했고 coder 빌드 코드는 쓰지 않았다. 전체 출력은 `review/scripts/verify_output_v0.3.md`.
- 대상 파일은 수정하지 않았다.

## 판정: PASS (차단 0, 권고 4, 참고 5)

| 영역 | 판정 | 요지 |
|---|---|---|
| 이름 일치 | PASS | JSON 규칙 생성 137개 선언과 문서 CSS 블록의 이름·값 불일치 0건 |
| 대비 | PASS | §2-5 표 62쌍 수치 불일치 0. 미달 6쌍은 모두 문서가 제약으로 표기한 쌍 |
| 지난 지적 해소 | PASS | 높음 1건 해소, 1건은 결정 대기로 등록. 중간 6건 중 5건 해소 |
| 신규 토큰 | PASS | 값은 타당. 브레이크포인트 사용법에 실행 수단이 없는 서술 1건(권고) |

## 실행 결과

### 이름·값 대조 (스크립트 §4)

| 비교 | root | light | dark | 한쪽에만 있는 이름 | 값 불일치 |
|---|---|---|---|---|---|
| JSON 규칙 생성 대 문서 CSS 블록 | 98 | 39 | 39 | 없음 | 없음 |
| JSON 규칙 생성 대 `packages/design-tokens/tokens.css` | 98 | 39 | 39 | 없음 | 없음 |
| 문서 CSS 블록 대 `tokens.css` | 98 | 39 | 39 | 없음 | 없음 |

- JSON 규칙으로 생성한 이름의 중복: 없음.
- 참조: 리프 토큰 176개, 고유 참조 42종, 해소 실패 없음. 참조되지 않는 원시 색 없음. `color.primitive` 밖을 가리키는 참조 없음.
- 의미 토큰 키: light 39, dark 39, 차집합 없음.
- 문서에서 `var()` 로 쓴 변수 중 정의가 없는 것: 없음(`--이름`, `--button-bg` 는 설명 문장의 예시라 제외).
- 버튼 샘플: 하드코딩 색 없음, 원시 색 직접 참조 없음, 길이 리터럴 없음, `@media (hover: hover)` 밖의 `:hover` 없음.

### 대비 표 재계산 (스크립트 §1)

62쌍 전부 문서 수치와 일치한다(문서가 적은 자릿수 기준). v0.2 에서 틀렸던 8칸은 모두 정정됐다.

문서가 미달로 적고 제약을 둔 6쌍은 계산도 미달이다.

| 쌍 | 재계산 | 기준 | 문서의 제약 |
|---|---|---|---|
| L text-muted / surface-muted | 4.34 | 4.5 | 사용 금지 |
| L warning-solid / white | 2.15 | 3.0 | 채움 전용 |
| L warning-solid / slate-100 | 1.96 | 3.0 | 채움 전용 |
| L text-link 대 text-primary | 2.66 | 3.0 | 본문 링크 밑줄 필수 |
| D text-link 대 text-primary | 2.32 | 3.0 | 본문 링크 밑줄 필수 |
| L focus-ring 대 primary | 1.00 | 3.0 | offset 생략 금지 |

신규 토큰과 canvas 위 쌍:

| 토큰 | 배경 | 라이트 | 다크 | 기준 | 문서 표 |
|---|---|---|---|---|---|
| text-danger | surface | 8.31 | 6.13 | 4.5 | 있음, 일치 |
| text-danger | surface-muted | 7.59 | 5.46 | 4.5 | 있음, 일치 |
| text-danger | surface-overlay | 8.31 | 5.46 | 4.5 | 문장으로만 언급 |
| text-danger | **bg-canvas** | 7.94 | 6.77 | 4.5 | **"미검증"으로 표기** |
| text-placeholder | surface | 7.58 | 6.61 | 4.5 | 있음, 일치 |
| text-placeholder | surface-muted | 6.92 | 5.89 | 4.5 | 있음, 일치 |
| text-placeholder | bg-canvas | 7.24 | 7.30 | 4.5 | 있음, 일치 |
| border-error | surface | 6.47 | 6.13 | 3.0 | 있음, 일치 |
| border-error | surface-muted | 5.91 | 5.46 | 3.0 | 있음, 일치 |
| border-error | **bg-canvas** | 6.18 | 6.77 | 3.0 | **"미검증"으로 표기** |

문서 표에 없는 조합 중 실사용 범위에서 새로 드러난 미달은 없다. 전수 표는 출력 파일 §2 에 있다. 추가로 확인한 통과 값: 주 버튼 active 라이트 10.36, 다크 hover 10.38·active 13.18, `warning-on-subtle` / canvas 라이트 8.67.

## 지난 리뷰 항목별 해소 여부

| 항목 | 상태 | 확인한 것 |
|---|---|---|
| H1 변수 이름 불일치 | 해소 | JSON 키 구조 변경(`on-primary` 분리, `font.style` 해체, `motion` 해체), `DEFAULT` 생략 규칙 명문화. 불일치 0건 |
| H2 D-018 과 값 중복 | 미해소(결정 대기) | §8 (b)에 추천안과 함께 등록. 문서 제목은 여전히 "단일 원천" |
| M1 warning-solid 비텍스트 미달 | 해소 | 채움 전용 규칙과 근거 행 추가 |
| M2 본문 링크 구분 | 해소 | 밑줄 필수 규칙과 근거 행 추가 |
| M3 폼 상태 토큰·규칙 | 해소 | `text-danger`, `border-error`, `text-placeholder` 추가. `text-inverse` 는 사용 보류로 명시 |
| M4 터치 hover 고착 | 해소 | 규칙 추가, 샘플도 `@media (hover: hover)` 안으로 이동 |
| M5 두께·z-index·브레이크포인트·입력 글꼴 | 부분 | 토큰은 모두 추가됨. 입력 16px 은 빌드 단언만 구현, stylelint·web-tester 점검은 제안 상태. 브레이크포인트는 아래 R2 |
| M6 글꼴 px 대 rem | 미해소(결정 대기) | §8 (a)에 등록 |
| L1 대비 표 수치 | 해소 | 8칸 정정, 자릿수 통일 |
| L2 낡은 표기 | 해소 | 본문의 N23 표기 0회, JSON 설명 v0.3 |
| L3 문서에 없는 JSON 토큰 | 해소 | mono, weight, decelerate 가 §3 에 반영됨 |
| L4 라이트 셀렉터 | 해소 | JSON 설명과 문서가 같은 셀렉터 |
| L5 포커스 링 offset 의존 | 해소 | "offset 생략 금지" 규칙과 `--focus-ring-offset` 토큰 |
| L6 다크 전용 항목 | 미해소(보류 타당) | MVP 미노출이라 급하지 않음 |
| L7 stack-proposal 예시 이름 | 대부분 해소 | §2-1 예시는 v0.3 이름으로 정정됨. 64행 표와 345행 미결 목록에 "N23" 표기가 남음(architect 영역) |

## 신규 토큰 값의 타당성

- **placeholder 색**: 라이트 slate-600, 다크 slate-400. 모든 배경에서 4.5 이상이라 접근성은 충족한다. 대신 라이트에서 `text-secondary` 와 같은 색이고 입력값(`text-primary`)과의 차이가 2.36이라, 미리 채워진 값으로 오인될 여지가 있다(R3).
- **breakpoint 480 / 768 / 1024**: `size-content-max` 720px 가 md 768 보다 작아 서로 맞는다. 일반 폰 세로 폭(360~430px)은 sm 미만이므로 기본 스타일이 폰 전체를 맡는 구조다. 값은 타당하다.
- **z-index 6단계**: sticky 100 < overlay 200 < dialog 300 < popover 400 < toast 500. Dialog 안의 Select·Tooltip 이 Dialog 위에 오도록 popover 를 위에 둔 순서가 맞다. 100 단위 간격이라 사이에 끼워 넣을 여유도 있다.
- **font-input**: 400 16px/24px 로 `body-md` 와 같은 값을 따로 보유한다. `body-md` 를 줄여도 입력이 따라 줄지 않게 한 의도와 맞다.
- **border-width, focus-ring-width/offset**: 값과 이름 모두 문제없다.

## 수정 필요 항목

### 차단
없음.

### 권고

- **R1. canvas 위 "미검증" 서술을 계산값으로 교체.** `text-danger` / bg-canvas 는 7.94(L)·6.77(D), `border-error` / bg-canvas 는 6.18(L)·6.77(D)로 모두 통과한다. §2-5 아래 문단과 "오류 표시" 규칙의 "canvas 위 직접 사용은 미검증"을 표의 4행으로 바꾸면 된다. canvas 위 사용을 디자인상 막고 싶다면 이유를 "미검증"이 아닌 다른 것으로 적어야 한다. coder 의 대비 검사에 있는 `unverified` 쌍 4개도 이때 일반 쌍으로 바꿀 수 있다.
- **R2. 브레이크포인트 사용법에 실행 수단이 없다.** 문서와 JSON 설명은 "media 조건은 TS 토큰 값 또는 빌드가 생성하는 `@custom-media`"라고 하지만, 빌드는 `@custom-media` 를 만들지 않고 스택에 이를 처리할 PostCSS 플러그인도 없다. CSS Modules 파일에서는 TS 값을 쓸 수도 없다. §4 규칙 2의 "길이 리터럴 금지"와도 부딪힌다. 둘 중 하나로 정리해야 한다: (a) `@media (min-width: 768px)` 리터럴을 규칙 2의 명시적 예외로 두고 허용 값을 3개로 고정, (b) `postcss-custom-media` 도입과 빌드 생성을 TASK 로 등록. 지금 규모에서는 (a)가 단순하다.
- **R3. placeholder 가 입력값처럼 보일 수 있다.** 색을 옅게 하면 `surface-muted` 위 4.5 를 못 채우므로 색은 유지하는 편이 맞다. 대신 규칙 한 줄을 권한다: placeholder 는 "예) 010-1234-5678"처럼 예시임이 드러나는 문구만 쓰고, 미리 채운 값은 placeholder 로 표현하지 않는다.
- **R4. 입력 16px 강제의 나머지 두 수단.** 빌드 단언은 토큰 값만 지킨다. 컴포넌트가 입력에 `--font-input` 이 아닌 글꼴을 쓰는 것은 못 막는다. stylelint 규칙은 `packages/ui` 첫 입력 컴포넌트 TASK 의 done_when 에 넣을 것을 권한다.

### 참고

- N1. H2(D-018)와 M6(rem)는 사용자·architect 결정 대기다. rem 으로 가면 빌드의 단위 변환과 입력 글꼴 단언이 `px` 만 받으므로 coder 수정이 따라온다(TASK-001b 리뷰 참고 항목).
- N2. 오류 입력에 포커스가 가면 `focus-ring`(blue-700)과 `border-error`(red-700)의 대비가 1.04다. offset 2px 가 있어 문제는 아니지만, 오류 상태에서도 offset 을 유지해야 하는 이유가 하나 더 생긴 셈이다.
- N3. `border-error` 대 `border-control` 은 1.36이라 색만으로는 구분되지 않는다. 문서가 이미 두께(`border-width-thick`)와 아이콘 병행을 요구하므로 규칙으로 충족된다.
- N4. §2-2 분류 문장의 "텍스트 추가(`text-danger`, `text-placeholder`)"는 텍스트(`text-*`) 항목에 합치는 편이 읽기 쉽다.
- N5. `text-inverse` 는 사용 보류지만 토큰은 생성된다. 반전 표면 토큰을 추가하거나 토큰을 빼는 결정을 컴포넌트 스펙 작성 때 같이 하면 된다.

## 검증하지 못한 것

- 실제 렌더링(폰트 로딩, 44px 타깃, 포커스 링, placeholder 가독성). 컴포넌트 구현 후 web-tester 영역이다.
- `scrim` 과 그림자는 반투명이라 대비 계산에서 제외했다.
