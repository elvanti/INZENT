# PR #22 feat/policies (F05 보험내역 수동 등록) — code-reviewer

판정: **PASS** (차단 0 / 비차단 4 / 사용자 결정 1). 기준 커밋 bb3a104, 검수일 2026-11-18.

## 검증
- worktree에서 `packages/shared` vitest 136 passed, `tsc --noEmit` exit 0, 루트 `eslint .` 오류 없음. (`pnpm typecheck`는 심볼릭 node_modules 때문에 pnpm 자체가 거부 → tsc 직접 실행)
- 변이: `payDate > endDate` → `>=` (1건 실패), 증권번호 정규화 제거(1건 실패), 요약에서 `status==='paying'` 조건 제거(2건 실패). 테스트가 실제 실패를 잡는다.
- PoC smoke·브라우저 점검은 미검증.

## 스펙 대조 (schema app.policy, §6 policy_end_term/payment_term)
- 기간 코드 y1~30, a50~100, whole/lump/full/custom: terms.ts:2-15, 파싱 terms.ts:26-33. schema와 일치.
- 금액: 정수·0 이상(schema CHECK >= 0 일치). 음수·소수 원·숫자 사이 공백·`1,2345` 거부(terms.ts:58-72). 0원 허용은 schema와 일치.
- 납입>만기: validate.ts:147-171. 날짜로 비교, 생년월일이 없으면 같은 단위끼리만 비교.
- 중복: 같은 고객·보험사·증권번호(공백·하이픈·대소문자 무시, 삭제 제외, 수정 자기 제외) validate.ts:173-186.
- 테넌트: 고객은 `tenantId` 일치·미삭제만 허용(validate.ts:68). R2 위반 없음(DOM 의존 없음, shared 내부 import만), 공개 API는 index 1줄 추가.

## 이슈
비차단
1. validate.ts:177-183 중복 판정이 `insurerId === null`끼리도 같은 번호면 중복으로 본다. 보험사 미상 증권 2건이 우연히 같은 번호를 쓰면 오탐. 개선: 보험사 null이면 중복 검사에서 제외하거나 경고 수준으로.
2. validate.ts `existing`에 tenantId가 없어 중복 후보의 테넌트 필터를 호출자에게 맡긴다. 다른 테넌트 행을 넘기면 customerId가 다르므로 사실상 무해하나, 계약에 명시 필요(README 한 줄).
3. summary.ts:60-62 합계에서 `premiumKrw`가 null인 납입 중 증권이 말없이 빠진다. `unknownCount`와 별도로 `missingPremiumCount`가 필요. 또 계약일이 미래인 행이 납입 중으로 집계(summary.ts:49-52).
4. 만기 N세 계산이 생일 기준(dates.ts:33-35). 보험사별로 보험나이·계약해당일 기준이 다를 수 있어 표시용 추정값임을 UI 라벨로 드러내야 함. 현재 코드·PoC에는 표시 없음.

## 사용자 결정 (제목 [월 보험료 가정])
- 문제: schema의 `premium_krw`에 납입 주기가 없다. 코드는 월 보험료로 가정하고(summary.ts 주석, README:14) 합계 필드명을 `monthlyPremiumKrw`로 노출한다. 연납·일시납·반기납 증권을 그대로 입력하면 합계가 부정확. 가정은 PoC(main.ts:36,50)에서는 UI에 드러나지만 shared API 자체는 이름·주석뿐이다.
- 선택지: (A) 가정 유지, 입력 라벨 "월 보험료"를 제품 UI 필수 문구로 못박음. (B) `premium_cycle`(monthly·yearly·lump 등) 칸 추가, 합계는 월 환산. (C) 합계 기능 제외, 증권별 금액만 표시.
- 추천: B를 스키마 변경 대기 항목으로 등록하되 당장은 A로 병합. 이유: 보장분석 입력으로 보험료 합계를 쓰게 되면 오차가 눈에 띄고, 컬럼 추가가 나중에 싸다. 단 N세 만기 기준(보험나이 vs 만 나이)은 별도 확인 필요.
- 병합 시 사실: index.ts 한 줄 추가(다른 PR과 병합 충돌 가능, 판정 제외). `time/kst.ts`는 #24·#25와 해시 동일.
