# 고객 상세 탭(가입내역·미청구·고지의무·자동차보험) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 고객이 링크에서 한 번 조회하면 설계사의 고객 상세 탭에서 가진 보험 카드·미청구·고지의무를 보고, 같은 자료로 보장분석을 돌린다.

**Architecture:** 고객 브라우저가 만드는 제출본을 v3로 올려 내보험다보여 계약 전체 칸과 연령대 통계를 더 담는다(서버·DB 변경 없음, 설계사 기기 키 암호화 그대로). 설계사 화면은 최신 제출본을 한 번 열어 세 탭이 나눠 쓴다. 고지의무는 PDF 경로를 없애고 제출본으로만 판정한다.

**Tech Stack:** TypeScript, React + RTK Query, CSS Modules + 토큰, vitest(루트에서 실행).

**Spec:** `docs/superpowers/specs/2026-12-09-customer-insurance-cards-design.md`

## Global Constraints

- 서버·DB·API는 바꾸지 않는다. 계약 내용은 제출본(`unclaimed_input`, 설계사 기기 키 암호화) 안에만 있다.
- 해지·만기·소멸·청약철회 계약은 "현재 보장"·보장분석 합계·월 보험료 합계에 넣지 않는다. 계약부활은 정상으로 본다.
- 월 보험료: 월납 그대로, 연납 ÷12(반올림), 일시납·그 밖 0. 실손 계약은 보험료 칸이 없어 "보험료 정보 없음", 합계에서 뺀다.
- 갱신형: 상품명·특약명에 '갱신'이 있으면 갱신형.
- 카드에 처음 보이는 특약 줄 수: 5.
- feature 간에는 `index.ts`로만 가져온다. `customers`는 `unclaimed`·`disclosure`를 import 하지 않는다(그 둘이 이미 `customers`를 가져와 순환이 된다) — 탭 내용은 `app/routes.tsx`가 넘긴다.
- 스타일은 CSS Modules + 토큰 변수, `Panel`·`Badge` 재사용. Tailwind·shadcn 추가 금지.
- 문구·주석·커밋은 한국어. 테스트 값은 가짜만.

## Review Focus

- 응답에 `resPremium`·`resPaymentCycle`이 빠지거나 숫자가 아닌 정액 계약 → 카드는 "보험료 정보 없음", 합계는 그 계약만 뺀다(Task 1 테스트).
- 피보험자가 본인이 아닌 계약(계약자만 본인) → 카드에 "피보험자 다름", 보장분석 합산에는 넣지 않는다(Task 1·4 테스트).
- 옛 제출본(v1·v2)만 있는 고객 → 가입내역 탭은 "다시 조회하면 가진 보험이 보입니다", 미청구·고지의무 탭(v2)은 지금처럼 동작(Task 3·4 테스트).
- 제출본 키가 `mfa_required` → 본인 확인 한 번 뒤 다시 열고, 세 탭이 한 번만 연다(Task 3 테스트).
- 옛 주소 `/customers/:id/unclaimed`(청구 작성에서 돌아오는 길) → `?tab=unclaimed`로 이동(Task 5 테스트).

---

### Task 1: 내보험다보여 응답 → 가진 보험 계약·통계·보장분석 입력 (shared)

**Files:**
- Create: `packages/shared/src/unclaimed/adapters/codef-contracts.ts`
- Modify: `packages/shared/src/unclaimed/adapters/codef-credit4u.ts` (CodefCredit4uData에 칸 추가), `packages/shared/src/unclaimed/index.ts`(내보내기)
- Test: `packages/shared/test/unclaimed-contracts.test.ts`, 기존 내보내기 목록 테스트(`tidyPolicies`가 들어 있는 그 테스트)

**Interfaces:**
- Produces:
  ```ts
  // CodefCredit4uData 정액 계약에 추가: resContractor?, resPremium?, resPaymentCycle?, resPaymentPeriod?
  // 최상위에 추가: resFlatRateStatisticsList?: { resCoverageName; resSelfCoverageAmt; resAvgGroupCoverageAmt; resCoverageCode? }[]
  export interface InsuranceContract {
    kind: 'flat' | 'silson';
    insurerName: string; productName: string; policyNumber: string; contractor: string | null;
    status: string;            // 원문
    active: boolean;           // 정상·유지·계약부활
    startDate: string | null;  // YYYY-MM-DD
    endDate: string | null;    // 종신·모름 null
    premium: number | null;    // 1회 보험료(원), 없으면 null
    paymentCycle: string | null; paymentPeriod: string | null;
    monthlyPremium: number | null; // 규칙대로 환산, 실손·없음은 null
    renewal: boolean;
    insuredIsSelf: boolean;    // 특약 중 하나라도 본인
    riders: { name: string; amount: number; type: string; status: string; insured: string; isSelf: boolean }[];
  }
  export interface CoverageStatistic { name: string; selfAmount: string; groupAverage: string; code: string | null }
  export function fromCodefContracts(input: CodefCredit4uData | null | undefined, insuredName: string):
    { contracts: InsuranceContract[]; statistics: CoverageStatistic[] };
  export function contractsToCoveragePolicies(contracts: readonly InsuranceContract[],
    opts: { customerId: string; master: readonly CoverageMasterItem[]; today: Date }): InsurancePolicy[];
  ```
- 본인 판정은 `codef-credit4u.ts`의 `isInsured`를 내보내 같이 쓴다(복사 금지). 빈 칸 채우기는 같은 파일의 `clean` 규칙을 따른다.
- `contractsToCoveragePolicies`: `active && insuredIsSelf`인 계약만, 특약도 `isSelf`만. 특약 이름은 마스터 대조(`createCoverageMatcher`)로 `InsuranceRider`를 만든다. `status: PolicyStatus.ACTIVE`, `endDate ?? DEFAULT_END_DATE`, `paymentYears`는 `paymentPeriod`의 `(\d+)년`, 없으면 `DEFAULT_PAYMENT_YEARS`, `monthlyPremium ?? 0`. 납입액 계산은 `calculatePolicyPayments`.

- [ ] **Step 1: 실패하는 테스트 작성** — `unclaimed-contracts.test.ts`
  - `정액 계약의 보험료·주기·기간·계약자를 담는다`: resPremium '52300', 주기 '월납', 기간 '20년' → `premium 52300, monthlyPremium 52300, paymentPeriod '20년'`.
  - `연납은 12로 나눠 월 보험료로 본다`: '1200000','연납' → `monthlyPremium 100000`. `일시납 → 0`.
  - `보험료 칸이 없거나 숫자가 아니면 null`: resPremium 빠짐 → `premium null, monthlyPremium null`.
  - `실손 계약은 보험료가 null 이고 기간은 가장 이른 시작~가장 늦은 종료`.
  - `상태: 정상·계약부활은 active, 해지·만기·소멸·청약철회는 아님`.
  - `종신 종료일은 null`, `상품명에 갱신이 있으면 renewal true`.
  - `피보험자가 다른 계약은 insuredIsSelf false`(가린 이름 '홍*동' vs '김우천').
  - `연령대 통계를 그대로 담는다`: `{ name:'골절진단', selfAmount:'300', groupAverage:'380', code:'A4301' }`.
  - `contractsToCoveragePolicies 는 해지·남의 계약을 빼고 본인 특약만 합산한다` → 정상 본인 1건만, rider 수 확인.
- [ ] **Step 2: 실패 확인** — `pnpm exec vitest run packages/shared/test/unclaimed-contracts.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3: 구현** — 위 시그니처대로 `codef-contracts.ts`, 타입 칸 추가, index 내보내기(`fromCodefContracts`, `contractsToCoveragePolicies`, 타입 둘), 내보내기 목록 테스트에 두 이름 추가.
- [ ] **Step 4: 통과 확인** — 같은 명령 + `pnpm exec vitest run packages/shared` → PASS, `pnpm --filter @inzent/shared typecheck` 오류 없음.
- [ ] **Step 5: 커밋** — `feat(unclaimed): 내보험다보여 응답에서 가진 보험 계약·연령대 통계를 꺼낸다`

### Task 2: 제출본 v3

**Files:**
- Modify: `front/web/src/features/unclaimed/model/customerFlow.ts` (SubmissionV3, buildSubmission, medicalOf, hiraHistoryOf), `front/web/src/features/unclaimed/flows.ts` (loadLinkHira가 v3도 'ok')
- Test: `front/web/test/features/unclaimed/customer-flow.test.ts`

**Interfaces:**
- Consumes: Task 1 `fromCodefContracts`.
- Produces: `SubmissionV3 { version: 3; fetchedAt; medical: SubmissionV2['medical']; insurance: InsurancePart & { contracts: InsuranceContract[]; statistics: CoverageStatistic[] } }`, `UnclaimedSubmission = V1 | V2 | V3`, `buildSubmission(...)`: `SubmissionV3`. 도우미 `contractsOf(sub): InsuranceContract[] | null`(v3가 아니면 null)를 `customerFlow.ts`에 둔다.

- [ ] **Step 1: 테스트** — `buildSubmission 은 v3 로 계약·통계를 담는다`(version 3, contracts 길이, statistics[0].name), `v3 도 미청구 진료 입력·고지의무 이력을 낸다`(medicalOf·hiraHistoryOf가 v2와 같은 결과), `contractsOf 는 v2 에 null`.
- [ ] **Step 2: 실패 확인** — `pnpm exec vitest run front/web/test/features/unclaimed/customer-flow.test.ts` → FAIL
- [ ] **Step 3: 구현** — v2 분기(`version === 2`)를 쓰는 곳을 `version >= 2`로(`flows.ts` loadLinkHira 포함, `grep -rn "version === 2" front/web/src`로 모두 찾는다).
- [ ] **Step 4: 통과 확인** — 같은 명령 + `pnpm exec vitest run front/web/test/features/unclaimed` → PASS
- [ ] **Step 5: 커밋** — `feat(unclaimed): 제출본 v3 에 가진 보험 계약·연령대 통계를 담는다`

### Task 3: 고객 제출본을 한 번 여는 훅 + 미청구 탭

**Files:**
- Create: `front/web/src/features/unclaimed/useCustomerSubmission.ts`, `front/web/src/features/unclaimed/UnclaimedTab.tsx`
- Modify: `front/web/src/features/unclaimed/UnclaimedPage.tsx` → 삭제(내용은 UnclaimedTab으로), `front/web/src/features/unclaimed/index.ts`
- Test: `front/web/test/features/unclaimed/planner-page.test.tsx` → 탭 기준으로 고친다(이름 유지 가능)

**Interfaces:**
- Produces:
  ```ts
  export type CustomerSubmission =
    | { kind: 'loading' } | { kind: 'none' } | { kind: 'error'; message: string }
    | { kind: 'ok'; fileId: string; submission: UnclaimedSubmission };
  export function useCustomerSubmission(customerId: string): CustomerSubmission;
  export function UnclaimedTab(props: { customerId: string; data: CustomerSubmission }): JSX.Element;
  ```
- 훅은 지금 `UnclaimedPage`의 링크 목록 → `loadSubmission` → `mfa_required`면 `useStepUp()({force:true})` 후 한 번 재시도 흐름을 옮긴다. 결정 묶음(`loadDecisions`)은 미청구 탭 안에서 연다.
- `UnclaimedTab`은 지금 페이지의 결과·결정·청구 이동을 그대로(PageHeader·LinkPanel·고지의무 링크는 빼고) 둔다.
- index 내보내기: `UnclaimedTab`, `useCustomerSubmission`, `type CustomerSubmission`, `LinkPanel`, `contractsOf`, `hiraHistoryOf`. `UnclaimedPage` 내보내기는 지운다. 그래서 이 Task에서 `app/routes.tsx`의 `customers/:id/unclaimed`를 `/customers/:id?tab=unclaimed`로 보내는 작은 컴포넌트(`useParams`로 id를 읽어 `<Navigate replace>`)로 바꾼다. 탭이 생기기 전(Task 6)까지는 고객 상세로만 간다.

- [ ] **Step 1: 테스트** — 기존 planner-page 테스트들을 `<UnclaimedTab customerId data={...}>` 또는 훅을 쓰는 감싼 컴포넌트로 렌더하게 고치고, 추가: `mfa_required 면 본인 확인 뒤 한 번만 다시 연다`(openEncryptedFile 호출 2회, stepUp 1회), `제출본이 없으면 안내`.
- [ ] **Step 2: 실패 확인** — `pnpm exec vitest run front/web/test/features/unclaimed/planner-page.test.tsx` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 + `pnpm --filter @inzent/web typecheck`
- [ ] **Step 5: 커밋** — `refactor(unclaimed): 미청구 결과를 고객 상세 탭용으로 나누고 제출본 열기를 훅으로`

### Task 4: 가입내역 탭 — 가진 보험 카드

**Files:**
- Create: `front/web/src/features/unclaimed/components/ContractCards.tsx` + `ContractCards.module.css`
- Modify: `front/web/src/features/unclaimed/index.ts`(`ContractCards` 내보내기)
- Test: `front/web/test/features/unclaimed/contract-cards.test.tsx`

**Interfaces:**
- Consumes: Task 2 `contractsOf`, Task 3 `CustomerSubmission`.
- Produces: `export function ContractCards(props: { customerId: string; data: CustomerSubmission }): JSX.Element`

문구(정확히):
- 머리말: `가진 보험 · 내보험다보여 {YYYY-MM-DD} 조회 · 정상 {N}건 · 월 보험료 합계 {금액}원`
- 접힌 묶음: `해지·만기 계약 {N}건`(`<details>`)
- 특약 더 보기 버튼: `특약 {N}개 더 보기`
- 보험료 없음: `보험료 정보 없음`, 본인 아님 배지: `피보험자 다름`
- 제출본 없음: `고객 링크로 조회하면 가진 보험이 여기에 나옵니다.` / 옛 제출본: `다시 조회하면 가진 보험이 보입니다.`
- 링크: `이 조회 결과로 보장분석 →` → `/coverage?customer={id}`

카드 `<li aria-label="{보험사} {상품명}">`: 상태 배지(정상 success, 그 밖 neutral), 보장 `시작 ~ 종료`(null은 `종신`), `월 52,300원 · 월납 · 20년납`, 특약 줄 `이름 · 금액`.

- [ ] **Step 1: 테스트** — `정상 계약은 카드로, 해지는 접힌 묶음에`, `월 보험료 합계는 정상·본인·보험료 있는 계약만`, `특약이 6개 이상이면 5줄과 더 보기`, `피보험자 다름 배지`, `실손은 보험료 정보 없음`, `v2 제출본이면 다시 조회 안내`, `제출본 없음 안내`, `보장분석 링크 주소`.
- [ ] **Step 2: 실패 확인** — `pnpm exec vitest run front/web/test/features/unclaimed/contract-cards.test.tsx` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `feat(unclaimed): 고객이 가진 보험을 카드로 보인다`

### Task 5: 고지의무 — PDF 없애고 탭으로

**Files:**
- Create: `front/web/src/features/disclosure/DisclosureTab.tsx`, `front/web/src/features/disclosure/components/DisclosureReportView.tsx`(결과 패널 + `Question`·`FindingItem` 옮김)
- Modify: `front/web/src/features/disclosure/DisclosurePage.tsx`(PDF 상태·업로드·잠금 처리 삭제, 결과는 ReportView), `front/web/src/features/disclosure/index.ts`
- Delete: `front/web/src/features/disclosure/pdf.ts`, `front/web/test/disclosure-pdf.test.ts` — 다른 사용처가 없을 때만(`grep -rn "disclosure/pdf\|from './pdf'" front`로 확인)
- Test: `front/web/test/disclosure-page.test.tsx`(PDF 테스트 삭제·고침), `front/web/test/disclosure-tab.test.tsx`

**Interfaces:**
- Consumes: Task 3 `CustomerSubmission`, 기존 `hiraHistoryOf`(unclaimed index로 내보낸다).
- Produces: `export function DisclosureTab(props: { data: CustomerSubmission }): JSX.Element` — 기준일 입력(비우면 제출본 `medical.range.to`), 결과 보기. 직접 입력은 도구 화면에만 남긴다.

- [ ] **Step 1: 테스트** — `고지의무 탭은 제출본 심평원 자료로 바로 판정한다`, `v1 제출본·제출본 없음 안내(고객 링크로 조회해 주세요)`, `도구 화면에 PDF 올리기가 없다`(`queryByText('PDF 올리기')` null), 기존 링크 조회·mfa 재시도·직접 입력 테스트 유지.
- [ ] **Step 2: 실패 확인** — `pnpm exec vitest run front/web/test/disclosure-page.test.tsx front/web/test/disclosure-tab.test.tsx` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS, `pnpm --filter @inzent/web typecheck`
- [ ] **Step 5: 커밋** — `feat(disclosure): 심평원 PDF 올리기를 없애고 고객 링크 조회로만 판정한다`

### Task 6: 고객 상세 탭

**Files:**
- Modify: `front/web/src/features/customers/CustomerDetailPage.tsx`, `front/web/src/features/customers/components/CustomerDetail.tsx`(미청구 버튼 → 탭), `front/web/src/features/customers/index.ts`(`type CustomerTab`), `front/web/src/app/routes.tsx`
- Create: `front/web/src/app/customerTabs.tsx`(탭 조합: 훅 한 번 + 네 탭), CSS가 필요하면 `customers/components/CustomerTabs.module.css`
- Test: `front/web/test/customers.test.tsx`(탭), `front/web/test/routes-customer-tabs.test.tsx`

**Interfaces:**
- Consumes: Task 3 `useCustomerSubmission`, `UnclaimedTab`, `LinkPanel`; Task 4 `ContractCards`; Task 5 `DisclosureTab`.
- Produces: `export type CustomerTabsRender = (customerId: string) => ReactNode` — `CustomerDetailPage({ renderTabs }: { renderTabs?: CustomerTabsRender })`. customers는 탭 내용을 모른다.
- 탭: `?tab=policies|unclaimed|disclosure|car`, 기본 `policies`. Radix Tabs(스타일 없이) 또는 `role="tablist"` 버튼. 탭 위에 `LinkPanel`. `policies` 탭 = `ContractCards` + 기존 `PoliciesPanel`(손 입력 목록, 그대로 아래). `car` = `자동차보험 조회는 준비 중입니다.`
- 기존 "미청구 보험금 찾기" 버튼은 `?tab=unclaimed`로.

- [ ] **Step 1: 테스트** — `탭 네 개가 보이고 기본은 가입내역`, `?tab=disclosure 면 고지의무 탭`, `탭을 누르면 주소가 바뀐다`, `옛 미청구 주소는 미청구 탭으로 간다`, `제출본은 탭을 바꿔도 한 번만 연다`, `자동차보험 탭은 준비 중`.
- [ ] **Step 2: 실패 확인** — `pnpm exec vitest run front/web/test/customers.test.tsx front/web/test/routes-customer-tabs.test.tsx` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 + `pnpm exec vitest run front/web` → PASS, `pnpm --filter @inzent/web lint`(계층·순환 규칙)
- [ ] **Step 5: 커밋** — `feat(customers): 고객 상세를 가입내역·미청구·고지의무·자동차보험 탭으로`

### Task 7: 보장분석 `?customer=`

**Files:**
- Modify: `front/web/src/features/coverage-analysis/CoveragePage.tsx`, `components/CoveragePanel.tsx`, `model/analysis.ts`
- Test: `front/web/test/coverage.test.tsx`

**Interfaces:**
- Consumes: Task 1 `contractsToCoveragePolicies`, Task 3 `useCustomerSubmission`, Task 2 `contractsOf`(unclaimed index).
- Produces: `runAnalysisFromPolicies(policies: InsurancePolicy[]): CoverageResult`(analysis.ts; 여러 계약은 `analyzeCoverage(policies, SAMPLE_COVERAGE_MASTER)`). `CoverageResult.policy`는 여러 건을 담게 `policies: InsurancePolicy[]`로 바꾸고 쓰는 곳을 고친다.
- `?customer=<id>`면 그 고객 제출본으로 결과를 바로 보이고 붙여 넣기 칸은 접는다. 머리글 `{고객명} · 내보험다보여 {날짜} 조회 결과`. 계약이 없으면 `고객 링크로 조회하면 붙여 넣기 없이 분석합니다.`

- [ ] **Step 1: 테스트** — `?customer= 면 조회 결과 정상 계약으로 분석한다`(해지 계약 특약 금액이 합계에 없음), `조회 없으면 안내와 붙여 넣기`, 기존 붙여 넣기 테스트 유지.
- [ ] **Step 2: 실패 확인** — `pnpm exec vitest run front/web/test/coverage.test.tsx` → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `feat(coverage): 고객 조회 결과로 붙여 넣기 없이 보장분석`

### Task 8: 문서·전체 검사

**Files:**
- Modify: `AGENTS.md` §5 예외 둘 — "저장하는 것은 … 엔진 입력(`unclaimed_input`)뿐이다" → "엔진 입력과 가진 보험 계약 내용(`unclaimed_input`)뿐이다". `SPEC.md`에 고객 상세 탭·고지의무 PDF 제거가 적혀 있으면 맞춘다.

- [ ] **Step 1: 고치기**
- [ ] **Step 2: 전체 검사** — `pnpm verify` → 통과(lint·format·typecheck·test·생성물)
- [ ] **Step 3: 커밋** — `docs: 제출본에 가진 보험 계약을 담는다(AGENTS §5)`
