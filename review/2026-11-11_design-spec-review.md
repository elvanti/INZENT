# 디자인 스펙·토큰 독립 검증

- 일자: 2026-11-11 / 검증자: bozone-reviewer
- 대상: `design/DESIGN_SPEC.md` v0.2, `design/tokens.draft.json`
- 기준 문서: `AGENTS.md`, `plan/decisions.md` D-010a·D-018·D-023, `plan/stack-proposal.md` §2-1
- 방법: `review/scripts/verify_design_tokens.py` 실행(Python 3.14, 외부 의존 없음). 전체 출력은 `review/scripts/verify_output.md`. 아래 수치는 모두 그 출력에서 옮긴 것이다.
- 대상 파일과 `packages/` 는 수정하지 않았다.

## 판정: FAIL (소규모 재작업 후 재검증)

| 영역 | 판정 | 요지 |
|---|---|---|
| 1. 대비 재계산 | PASS | 문서 표 41쌍 중 기준 미달은 문서가 이미 금지로 표기한 1쌍뿐. 수치 오차는 최대 0.01로 판정에 영향 없음 |
| 2. 일관성 | **FAIL** | 값은 전부 일치하지만, JSON의 빌드 이름 규칙대로 생성하면 문서·버튼 샘플이 쓰는 변수 이름 14개가 만들어지지 않는다 |
| 3. 결정 준수 | 조건부 PASS | 확정 3건과 D-023은 모순 없음. D-018("문서에 값을 두지 않는다")과는 충돌 |
| 4. 실용성 | 보완 필요 | 경고색 비텍스트 대비, 본문 링크 구분, 터치 hover, 폼 상태 토큰 등 누락 |

FAIL의 직접 사유는 H1 하나다. coder가 같은 JSON으로 빌드 중이라 지금 고치지 않으면 `packages/ui` 가 존재하지 않는 변수를 참조하게 된다.

## 수정 필요 항목 (심각도 순)

### 높음

**H1. 변수 이름이 JSON 빌드 규칙과 문서 사이에서 어긋난다**

`tokens.draft.json` 의 `$description` 규칙(의미색 = `--color-{경로-kebab}`, 그 외 = `--{그룹}-{키}`)을 그대로 적용한 결과와 문서 CSS 블록의 이름이 다르다. 값은 같다.

| JSON 경로 | 규칙대로 생성되는 이름 | 문서·버튼 샘플이 쓰는 이름 |
|---|---|---|
| `color.semantic.*.primary.on-primary` | `--color-primary-on-primary` | `--color-on-primary` |
| `color.semantic.*.primary.on-subtle` | `--color-primary-on-subtle` | `--color-on-primary-subtle` |
| `font.style.*` (8개) | `--font-style-caption` 등 | `--font-caption` 등 |
| `motion.duration.*` (3개) | `--motion-duration-fast` 등 | `--duration-fast` 등 |
| `motion.easing.standard` | `--motion-easing-standard` | `--easing-standard` |

- `DEFAULT` 키를 이름에서 생략한다는 규칙도 `$description` 에 없다(`--color-primary`, `--color-surface` 가 나오려면 필요). 스크립트는 생략한다고 가정했다.
- 고칠 방법은 둘 중 하나다. (a) JSON 구조를 문서 이름에 맞춘다(예: `on-primary` 를 `primary` 밖으로, `font.style` → `font`, `motion` 그룹 해체). (b) 문서 이름을 규칙 생성 이름으로 바꾼다. 빌드에 예외 매핑을 넣는 것은 권하지 않는다.
- coder의 현재 빌드가 이 차이를 어떻게 처리하는지는 **미검증**이다(검증 시점에 `packages/` 가 없었다).

**H2. D-018 과 충돌: 문서가 값을 중복 보유한다**

D-018 은 "`DESIGN_SPEC.md` 는 토큰 이름과 사용 규칙만 서술하고 값을 두지 않는다"고 정했다. 문서는 제목에 "단일 원천"을 달고 §2-3, §2-4, §3 에 값 전체를 담고 있다. 현재는 원시 42개, 의미 72개(라이트·다크 각 36), 기본 36개가 JSON 과 모두 일치하지만, 한쪽만 고치면 바로 어긋난다. 사용자 또는 architect 결정이 필요하다: 문서에서 값을 빼고 이름·규칙만 남길지, D-018 을 "문서 코드블록은 생성물 사본"으로 개정할지.

### 중간

**M1. 경고색 `warning-solid` 는 표면 위 비텍스트 기준 미달(라이트)**

| 전경 / 배경 | 대비 | 기준 |
|---|---|---|
| amber-500 / white (`surface`) | 2.15 | 3.0 |
| amber-500 / slate-100 (`surface-muted`) | 1.96 | 3.0 |

채움 배경으로 쓰고 그 위에 `on-solid` 를 올리는 조합(8.31)은 통과한다. 그러나 경고 아이콘, 외곽선 배지, 입력 경계처럼 표면 위에 직접 그리면 미달이다. 문서에 사용 제약이 없다. 규칙 추가 제안: "상태 `solid` 는 채움 전용. 표면 위 아이콘·문구·경계는 `on-subtle`"(amber-900 / white = 9.07). 다른 세 상태색의 `solid` 는 표면 위 4.58~6.47로 통과한다.

**M2. 본문 속 링크가 색만으로는 구분되지 않는다**

`text-link` 대 `text-primary`: 라이트 2.66, 다크 2.32(색만으로 구분할 때 필요한 3.0 미만). 문단 안 링크는 밑줄 필수라는 규칙이 필요하다. ghost 버튼처럼 독립된 컨트롤은 해당 없다.

**M3. 폼 상태에 쓸 토큰·규칙이 없다**

- 오류 문구 색: 전용 토큰이 없다. `danger-on-subtle` 을 표면 위에 쓰면 8.31(white), 7.59(slate-100)로 통과하므로 그렇게 쓰라는 규칙이나 `text-danger` 별칭이 필요하다.
- 입력 오류 경계, placeholder 색 규칙이 없다. placeholder 에 `text-muted` 를 쓰면 `surface-muted` 배경 입력에서 4.34로 미달이다.
- `text-inverse` 는 정의만 있고 올릴 반전 표면 토큰과 용도 서술이 없다.

**M4. 터치 기기의 hover 고착**

버튼 샘플의 `:hover` 가 미디어 조건 없이 쓰였다. 모바일 웹뷰에서는 탭 후 hover 색이 남는다. `@media (hover: hover)` 로 감싸는 규칙이 필요하다.

**M5. "토큰만" 규칙과 샘플의 불일치, 빠진 토큰 그룹**

- §4 규칙 2는 간격·반경·글꼴도 토큰만 쓰라고 하지만 샘플의 포커스 링은 `2px` 리터럴 두 개를 쓴다. 보더·포커스 두께 토큰이 없다.
- z-index(시트·다이얼로그·토스트 층), 브레이크포인트, 금액 표기용 숫자 폭(`tabular-nums`) 규칙이 없다.
- "입력 16px 이상"은 문장 규칙뿐이다. 입력 전용 글꼴 토큰이나 lint 가 없어 `label-md`(14px)가 입력에 쓰여도 막지 못한다.

**M6. 글꼴 크기가 전부 px**

사용자의 시스템 글자 크기 설정을 따르지 않는다. 고객 앞에서 쓰는 업무 앱이고 설계사 연령대가 넓다면 rem 전환을 검토할 만하다. 사용자 결정 사항이다.

### 낮음

- **L1. 대비 표 수치**: 8칸이 0.01 차이(아래 표). 표 머리말은 "소수 둘째 자리"인데 다크 행 일부는 첫째 자리까지만 적혀 있다. coder의 자동 테스트 출력으로 교체하면 된다.
- **L2. 낡은 표기**: 문서 머리말 "N23 추천안", §4 제목 "초안, N23 전제"는 D-023 확정으로 바꿔야 한다. JSON `$description` 은 "draft v0.1"로 남아 있다.
- **L3. 문서에 없는 JSON 토큰**: `font.family.mono`, `font.weight.*` 4개, `motion.easing.decelerate`. 쓸 것이면 문서에 올리고 아니면 뺀다.
- **L4. 라이트 셀렉터**: 문서는 `:root, [data-theme='light']`, JSON 설명은 `light=:root` 만 적혀 있다.
- **L5. 포커스 링은 offset 에 의존한다**: `focus-ring` 대 `primary` 는 라이트 1.00, 다크 1.41이다. `outline-offset: 2px` 를 빼거나 안쪽 링으로 바꾸면 주 버튼·위험 버튼에서 보이지 않는다. 규칙에 "offset 생략 금지"를 명시할 것.
- **L6. 다크 전용(MVP 미노출이라 급하지 않음)**: 그림자 색이 테마와 무관하게 slate 고정, `text-disabled` 1.99~2.24, `primary-subtle` 대 표면 1.15.
- **L7. 범위 밖 참고**: `stack-proposal.md` §2-1 예시가 `--color-danger`, `--color-on-danger`, `--blue-600` 을 쓰는데 스펙에는 없는 이름이다. 제목도 "variant 방식은 N23"으로 남아 있다. architect 영역이다.

## 재계산 결과

### 문서 대비 표 (41쌍)

기준 미달 1쌍, 문서 수치 불일치 8쌍. 미달 1쌍은 문서가 "미달 → 금지"로 이미 표기한 `text-muted` / `surface-muted`(4.34)다.

| 용도 | 전경 / 배경 | 문서 | 재계산 | 기준 | 판정 | 수치 |
|---|---|---|---|---|---|---|
| L 본문 | slate-900 / white | 17.85 | 17.85 | 4.5 | 통과 | 일치 |
| L 본문 on canvas | slate-900 / slate-50 | 17.06 | 17.06 | 4.5 | 통과 | 일치 |
| L 보조 | slate-600 / white | 7.58 | 7.58 | 4.5 | 통과 | 일치 |
| L 보조 on canvas | slate-600 / slate-50 | 7.25 | 7.243 | 4.5 | 통과 | 불일치 |
| L 흐린 | slate-500 / white | 4.76 | 4.76 | 4.5 | 통과 | 일치 |
| L 흐린 on canvas | slate-500 / slate-50 | 4.55 | 4.55 | 4.5 | 통과 | 일치 |
| L 흐린 on surface-muted | slate-500 / slate-100 | 4.34 | 4.34 | 4.5 | **미달**(문서도 금지) | 일치 |
| L 주 버튼·링크 | white / blue-700 | 6.70 | 6.70 | 4.5 | 통과 | 일치 |
| L 주 버튼 hover | white / blue-800 | 8.72 | 8.72 | 4.5 | 통과 | 일치 |
| L primary-subtle | blue-800 / blue-50 | 8.02 | 8.015 | 4.5 | 통과 | 불일치 |
| L success solid | white / green-700 | 5.01 | 5.016 | 4.5 | 통과 | 불일치 |
| L success subtle | green-800 / green-50 | 6.81 | 6.81 | 4.5 | 통과 | 일치 |
| L warning solid | slate-900 / amber-500 | 8.31 | 8.31 | 4.5 | 통과 | 일치 |
| L warning subtle | amber-900 / amber-50 | 8.75 | 8.75 | 4.5 | 통과 | 일치 |
| L danger solid | white / red-700 | 6.47 | 6.47 | 4.5 | 통과 | 일치 |
| L danger subtle | red-800 / red-50 | 7.60 | 7.60 | 4.5 | 통과 | 일치 |
| L info solid | white / sky-700 | 5.93 | 5.93 | 4.5 | 통과 | 일치 |
| L info subtle | sky-800 / sky-50 | 7.10 | 7.095 | 4.5 | 통과 | 불일치 |
| L 입력 보더 | slate-500 / white | 4.76 | 4.76 | 3.0 | 통과 | 일치 |
| L 포커스 링 | blue-700 / white | 6.70 | 6.70 | 3.0 | 통과 | 일치 |
| D 본문 | slate-100 / night-950 | 17.09 | 17.09 | 4.5 | 통과 | 일치 |
| D 본문 | slate-100 / night-900 | 15.5 | 15.48 | 4.5 | 통과 | 일치 |
| D 본문 | slate-100 / night-800 | 13.78 | 13.78 | 4.5 | 통과 | 일치 |
| D 보조 | slate-300 / night-800 | 10.2 | 10.17 | 4.5 | 통과 | 일치 |
| D 흐린 | slate-400 / night-900 | 6.62 | 6.615 | 4.5 | 통과 | 불일치 |
| D 흐린 | slate-400 / night-800 | 5.89 | 5.89 | 4.5 | 통과 | 일치 |
| D 주 버튼 | night-950 / blue-400 | 7.37 | 7.364 | 4.5 | 통과 | 불일치 |
| D 링크 on surface-muted | blue-400 / night-800 | 5.94 | 5.94 | 4.5 | 통과 | 일치 |
| D primary-subtle | blue-200 / blue-950 | 10.3 | 10.34 | 4.5 | 통과 | 일치 |
| D success subtle | green-400 / green-950 | 8.81 | 8.802 | 4.5 | 통과 | 불일치 |
| D warning subtle | amber-400 / amber-950 | 9.50 | 9.50 | 4.5 | 통과 | 일치 |
| D danger subtle | red-400 / red-950 | 6.09 | 6.096 | 4.5 | 통과 | 불일치 |
| D info subtle | sky-400 / sky-950 | 7.40 | 7.40 | 4.5 | 통과 | 일치 |
| D success on-solid | night-950 / green-400 | 10.7 | 10.74 | 4.5 | 통과 | 일치 |
| D warning on-solid | night-950 / amber-400 | 11.2 | 11.22 | 4.5 | 통과 | 일치 |
| D danger on-solid | night-950 / red-400 | 6.77 | 6.77 | 4.5 | 통과 | 일치 |
| D info on-solid | night-950 / sky-400 | 8.74 | 8.74 | 4.5 | 통과 | 일치 |
| D 입력 보더 | slate-500 / night-950 | 3.93 | 3.93 | 3.0 | 통과 | 일치 |
| D 입력 보더 | slate-500 / night-900 | 3.56 | 3.56 | 3.0 | 통과 | 일치 |
| D 입력 보더 | slate-500 / night-800 | 3.17 | 3.17 | 3.0 | 통과 | 일치 |
| D 포커스 링 | blue-300 / night-950 | 10.4 | 10.38 | 3.0 | 통과 | 일치 |

"불일치"는 문서가 적은 자릿수로 반올림했을 때 값이 다른 경우다. 8칸 모두 차이가 0.01 이하이고, 0.005 경계에 걸린 값이 대부분이다.

### 문서 표에 없던 쌍 (의미 토큰 조합 전수 계산)

텍스트 4종 × 배경 4종, on-색 조합, 보더·포커스 × 배경 4종을 라이트·다크 모두 계산했다. 전체 표는 `review/scripts/verify_output.md` §2.

- 실사용 조합 중 추가로 드러난 미달: `warning-solid` 의 표면 위 비텍스트 사용(M1), 링크 대 본문 구분(M2).
- 문서 표에 없지만 통과: `text-primary`·`text-secondary`·`text-link` × 모든 배경(라이트 최저 6.12, `text-link` / `surface-muted`), 주 버튼 active(white / blue-900 = 10.36), 포커스 링 × 모든 배경(라이트 최저 6.12 이상, 다크 최저 8.37), `border-control` × 모든 배경(다크 최저 3.17).
- 면제 대상이라 판정에서 뺀 미달: `border-subtle`(장식, 1.13~1.81), `text-disabled`(비활성, 1.99~2.56).

### 일관성 (스크립트 §3, §4 출력)

| 점검 | 결과 |
|---|---|
| JSON 내부 참조 해소 | 고유 참조 42종, 실패 없음 |
| 고아 원시 토큰 | 42개 모두 의미 토큰이 참조 |
| 라이트·다크 의미 토큰 키 | 각 36개, 차집합 없음 |
| 원시 팔레트 문서 대 JSON | 42 대 42, 값 불일치 없음 |
| 의미 토큰 값(이름 매핑 후) | 라이트·다크 모두 불일치 없음 |
| 의미 토큰 이름 | 테마당 2개 불일치(H1) |
| 기본 토큰 값(접두사 매핑 후) | 불일치 없음(`--space-0` 의 `0` 대 `0px` 는 표기 차이) |
| 기본 토큰 이름 | 12개 불일치(H1), JSON 에만 6개(L3) |
| 문서 `var()` 사용 변수의 정의 여부 | 미정의 없음 |
| 버튼 샘플 | 하드코딩 색 없음, 원시 토큰 직접 참조 없음, 길이 리터럴 `2px`(M5) |

## 결정 준수 확인 (직접 읽어 확인)

| 결정 | 결과 |
|---|---|
| 의미 토큰만 참조, 하드코딩 색 금지 (D-023) | §2-2, §4 규칙 2, 버튼 샘플이 일치 |
| `data-variant` / `data-size` 방식 (D-023) | §4 규칙 1과 샘플이 일치. 표기만 N23 으로 남음(L2) |
| 다크는 토큰만, MVP UI 미노출 | 머리말, §1, §2-4, §7, §8, JSON 설명이 일치. `prefers-color-scheme` 은 주석 처리 |
| 브랜드 블루 확정 | 머리말, §2-1, §7, §8, JSON 설명이 일치. 2안은 기각으로 표기 |
| Pretendard 임시 확정 | 머리말, §3, §7, §8, JSON 설명이 일치 |
| 토큰 단일 원천 (D-018) | 위치는 준수, "문서에 값을 두지 않는다"는 미준수(H2) |

## 검증하지 못한 것

- coder 빌드 산출물(`packages/design-tokens`)의 실제 변수 이름. 검증 시점에 디렉토리가 없었다.
- 실제 렌더링(Pretendard 로딩, 44px 타깃, 포커스 링 표시). 빌드 후 web-tester 영역이다.
- `scrim`(반투명)과 그림자는 합성 배경에 따라 달라져 대비 계산에서 제외했다.
