# 미청구 보험금 찾기 — 판정 엔진 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 진료 기록 × 계약·특약 × 지급·청구 이력에서 "청구 가능 / 확인 필요" 미청구 후보를 내는 순수 판정 핵심(`domain/findUnclaimed`), 포트와 유스케이스(`application/`), 심평원 PDF 어댑터(`adapters/hira-pdf`)를 `packages/shared/src/unclaimed` 모듈로 만든다(모듈러 모놀리스 + 헥사고날).

**Architecture:** 진료 기록을 먼저 "사건"(실손 진료, 진단, 골절 사고, 수술, 입원)으로 만들고, 계약의 특약마다 규칙표(`rules.ts`)로 사건을 평가해 후보를 만든 뒤, 이미 받은 건 대조와 실손 중복 정리를 거쳐 정렬한다. 기준값은 모두 `rules.ts`의 `{ value, verified }`로 두고, 미확인 값이 쓰인 후보는 "청구 가능"이 될 수 없다.

**Tech Stack:** TypeScript(ESM, `.js` 확장자 import), vitest. 기존 `silson`, `hira-disclosure`(dates·kcd·classifySurgery) 재사용.

**Spec:** `docs/superpowers/specs/2026-12-07-unclaimed-finder-engine-design.md` (구현자는 이 문서를 같이 읽는다. 특히 §5.3 청구 가능 조건, §5.4 규칙표, §5.5 상병 확신, §5.6 대조)

## Global Constraints

- `packages/shared`는 다른 `@inzent/*`를 import 하지 않는다. 오늘 날짜는 `input.today`로만 받는다(`new Date()` 금지).
- 기준값(KCD 범위, 면책 90일, 감액 1년 50%, 소멸시효 3년, 임박 90일, 골절 묶음 30일, 외래 묶음 간격, 지급 대조 180일, 실손 ±10%)은 `unclaimed/rules.ts`에만 둔다. 표준약관·분류표로 확인하지 않은 값은 `verified: false`.
- 주석·오류·문구는 한국어. 테스트 데이터는 가짜 값(가짜 기관명 "가나정형외과" 등).
- 금액은 원 단위 정수, 모두 예상치. `formula`에 계산식을 적는다.
- 펫·배상책임(`ETC_*`)은 판정하지 않는다(`notEvaluated`, reason `'보류 항목'`).
- 테스트 실행은 저장소 루트에서: `pnpm exec vitest run packages/shared/test/unclaimed*.test.ts`. 타입: `pnpm --filter @inzent/shared typecheck`.
- 커밋: `feat(shared): 한국어 요약` + 본문 + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **실손 2·3세대 기준값은 대부분 `verified: false`** → 그 세대 실손 후보는 금액이 있어도 확인 필요가 된다(§5.3-6). 의도된 동작임을 테스트로 고정(Task 3).
2. **기관 등급(`providerGrade`)이 null** → 공제를 의원 기준으로 계산하되 확인 필요 "기관 등급 추정"(과소 공제로 과대 안내 방지). Task 3 테스트.
3. **계약 `endDate` null + 상태 모름** → 유지로 보되, 사건일이 오늘 이후(자료 오류)인 진료는 사건으로 만들지 않는다. Task 2 테스트.
4. **같은 날 같은 기관에 외래 줄이 여러 개(상병만 다름)** → 실손 사건은 1건, 정액 진단 판정에는 상병 각각을 쓴다. Task 2 테스트.
5. **입력 순서가 뒤섞이거나 같은 진료가 두 번 들어옴(PDF 두 장 중복)** → key·결과가 같아야 한다. 같은 `id`의 진료는 하나로 친다. Task 5 테스트.

---

## File Structure

| 파일 | 책임 |
|---|---|
| `packages/shared/src/unclaimed/domain/types.ts` | 입력·사건·출력 타입(설계 §5.2·5.3 그대로 + 내부 `UnclaimedEvent`) |
| `packages/shared/src/unclaimed/domain/rules.ts` | 기준표: 공통 기간값, KCD 군, 표준 코드별 규칙, 실손 세대 추정 |
| `packages/shared/src/unclaimed/domain/events.ts` | 진료·수술 → 사건 |
| `packages/shared/src/unclaimed/domain/evaluate.ts` | 특약 × 사건 → 후보 초안(계약 기간·시효·면책·확신·금액) |
| `packages/shared/src/unclaimed/domain/match-paid.ts` | 이미 받은 건·dismiss 대조, 보험사 이름 정규화 |
| `packages/shared/src/unclaimed/domain/find.ts` | `findUnclaimed` 조립: 실손 중복 정리, 정렬, 합계, notEvaluated |
| `packages/shared/src/unclaimed/adapters/hira-pdf.ts` | `HiraHistory` → `{ visits, procedures, dataRange }`, Task 7에서 `MedicalRecordSource` 구현 추가 |
| `packages/shared/src/unclaimed/application/ports.ts` | 들어오는 자료의 포트 |
| `packages/shared/src/unclaimed/application/find-unclaimed-for-customer.ts` | 유스케이스 |
| `packages/shared/src/unclaimed/index.ts` | 모듈의 유일한 공개 면 |
| `packages/shared/src/index.ts` | `export * from './unclaimed/index.js';` 추가 |
| `packages/shared/test/unclaimed.test.ts` | Task 1~5 테스트 |
| `packages/shared/test/unclaimed-hira.test.ts` | Task 6 테스트 |
| `packages/shared/test/unclaimed-usecase.test.ts` | Task 7 테스트 |

**구조(설계 §5.1, 모듈러 모놀리스 + 헥사고날):** `domain/`은 순수 판정(입출력·시간·외부 API 모름), `application/`은 포트와 유스케이스, `adapters/`는 포트 구현. `domain/`은 `application/`·`adapters/`를 import 하지 않고, `application/`은 `adapters/`를 import 하지 않는다. 바깥은 `index.ts`로만 들어온다. Task 1·2는 처음에 `unclaimed/` 바로 아래에 만들어졌으므로 Task 3 Step 0에서 `domain/`으로 옮긴다.

---

### Task 1: 타입과 기준표

**Files:**
- Create: `packages/shared/src/unclaimed/domain/types.ts`, `packages/shared/src/unclaimed/domain/rules.ts`, `packages/shared/src/unclaimed/index.ts`
- Modify: `packages/shared/src/index.ts` (끝에 export 한 줄)
- Test: `packages/shared/test/unclaimed.test.ts`

**Interfaces:**
- Produces (types.ts): 설계 §5.2의 `UnclaimedInput`, `MedicalVisit`, `MedicalProcedure`, `UnclaimedPolicy`, `PaidRecord`, `PriorClaim`과 §5.3의 `UnclaimedResult`, `UnclaimedCandidate`, `ExcludedCandidate` 그대로. 추가:
  ```ts
  type ExcludeReason = 'expired' | 'outside_contract' | 'waiting_period' | 'diagnosed_before_contract'
    | 'below_deductible' | 'already_claimed' | 'already_paid' | 'dismissed' | 'no_amount';
  interface ExcludedCandidate { key: string; policyId: string; standardCode: string; label: string;
    eventDate: string; provider: string; reason: ExcludeReason; detail: string }
  type EventKind = 'silson_visit' | 'diagnosis' | 'fracture' | 'burn' | 'surgery' | 'inpatient';
  interface UnclaimedEvent { kind: EventKind; date: string; endDate: string; provider: string;
    providerGrade: SilsonGrade | null; careType: 'inpatient' | 'outpatient';
    injury: boolean; kcd: string | null; diseaseName: string; days: number;
    visitIds: string[]; coveredSelfPay: number | null; pharmacySelfPay: number | null;
    totalCost: number | null; visitCount: number; ruleGroup: string | null; // 진단 군 id
    confident: boolean; surgeryLevel: 'surgery' | 'check' | null; surgeryName: string | null }
  ```
- Produces (rules.ts):
  ```ts
  interface RuleValue<T> { value: T; verified: boolean; note?: string }
  const UNCLAIMED_COMMON: { claimYears: RuleValue<number>;            // 3, verified(상법 662조)
    urgentDays: RuleValue<number>;            // 90, verified(내부 기준)
    fractureEpisodeDays: RuleValue<number>;   // 30, verified:false
    outpatientChainGapDays: RuleValue<number>;// 30, verified:false
    paidLookaheadDays: RuleValue<number>;     // 180
    silsonPaidTolerance: RuleValue<number>;   // 0.1
  };
  interface DiagnosisGroup { id: string; label: string; ranges: RuleValue<readonly (readonly [string, string])[]>;
    exclude?: readonly (readonly [string, string])[] }
  const DIAGNOSIS_GROUPS: Record<'cancer'|'minor_cancer'|'cerebrovascular'|'stroke'|'cerebral_hemorrhage'
    |'ischemic_heart'|'acute_mi'|'fracture'|'fracture_no_tooth'|'burn', DiagnosisGroup>;
  type RiderRule =
    | { kind: 'silson_covered' }
    | { kind: 'diagnosis'; group: keyof typeof DIAGNOSIS_GROUPS; alwaysCheck: string | null;
        waitingDays: RuleValue<number> | null; reduction: { days: RuleValue<number>; rate: RuleValue<number> } | null }
    | { kind: 'surgery'; cause: 'disease' | 'injury'; excludeNames: readonly string[]; alwaysCheck: string | null }
    | { kind: 'inpatient_daily'; cause: 'disease' | 'injury' };
  const RIDER_RULES: Readonly<Record<string, RiderRule>>;   // 설계 §5.4 표의 코드만
  function ruleFor(standardCode: string): RiderRule | null; // ETC_* 와 표에 없는 코드는 null
  function inferSilsonGeneration(contractDate: string): SilsonGeneration | null; // 2009-10-01 이전 null
  function isInjuryKcd(kcd: string | null): boolean;       // S·T·V~Y
  function kcdInGroup(kcd: string, group: DiagnosisGroup): boolean;
  ```
  KCD 범위(설계 §5.4): cancer C00–C97 제외 C44·C73(verified:false), minor_cancer C44·C73·D00–D09·D37–D48(verified:false), cerebrovascular I60–I69, stroke I60–I63·I65–I66, cerebral_hemorrhage I60–I62, ischemic_heart I20–I25, acute_mi I21–I23, fracture S02·S12·S22·S32·S42·S52·S62·S72·S82·S92·T02·T08·T10·T12(verified:false), fracture_no_tooth = fracture 제외 S02.5, burn T20–T32. 암 규칙: cancer `waitingDays` 90·`reduction` 365일 50%(둘 다 verified:false), minor_cancer 면책·감액 null. `alwaysCheck`: 암 '조직검사 등 확정 진단 서류 필요', 뇌·심장 '영상·검사 결과로 확정 진단 필요', 화상 '심재성 2도 이상 여부 확인', 종수술·병원 등급 수술 '수술 분류표·병원 종별 확인 필요'. SRG_01 `excludeNames: ['백내장', '대장용종', '용종절제']`.

- [ ] **Step 1: 실패하는 테스트 작성** (`describe('unclaimed 기준표')`)
  - `ruleFor('ETC_01')`, `ruleFor('SIL_02')`, `ruleFor('HSP_08')` → `null`; `ruleFor('SIL_01')?.kind` → `'silson_covered'`; `ruleFor('SRG_05')` → `{ kind:'surgery', alwaysCheck: 문자열 }`.
  - `inferSilsonGeneration('2009-09-30')` → `null`; `'2009-10-01'` → `'gen2'`; `'2017-04-01'` → `'gen3'`; `'2021-07-01'` → `'gen4'`; `'2026-05-01'` → `'gen5'`.
  - `isInjuryKcd('S82.0')`·`('T21.1')`·`('V01')` → true, `('I10')`·`(null)` → false.
  - `kcdInGroup('C44.9', cancer)` false, `('C44.9', minor_cancer)` true, `('S02.5', fracture_no_tooth)` false, `('S02.5', fracture)` true, `('I63.9', stroke)` true, `('I64', stroke)` false.
  - `UNCLAIMED_COMMON.claimYears` → `{ value: 3, verified: true }`.
- [ ] **Step 2:** `pnpm exec vitest run packages/shared/test/unclaimed.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3:** types.ts·rules.ts·index.ts 작성, shared index에 export 추가. `kcdInGroup`은 `hira-disclosure/kcd.ts`의 `kcdInRange` 사용.
- [ ] **Step 4:** 같은 명령 PASS, `pnpm --filter @inzent/shared typecheck` 통과
- [ ] **Step 5:** 커밋 `feat(shared): 미청구 보험금 판정 기준표와 타입`

### Task 2: 사건 만들기

**Files:**
- Create: `packages/shared/src/unclaimed/domain/events.ts`
- Test: `packages/shared/test/unclaimed.test.ts` (`describe('사건')`)

**Interfaces:**
- Consumes: Task 1 타입·`DIAGNOSIS_GROUPS`·`UNCLAIMED_COMMON`·`isInjuryKcd`·`kcdInGroup`; `hira-disclosure`의 `chainIntervals`, `addDays`, `kcdGroupKey`, `isPharmacy`.
- Produces:
  ```ts
  function dedupeVisits(visits: readonly MedicalVisit[]): MedicalVisit[];  // 같은 id 하나로, 날짜·기관·id 순 정렬
  function buildSilsonEvents(visits: readonly MedicalVisit[], today: string): UnclaimedEvent[];
  function buildFixedEvents(visits: readonly MedicalVisit[], procedures: readonly MedicalProcedure[], today: string): UnclaimedEvent[];
  function firstDiagnosisDate(visits: readonly MedicalVisit[], group: DiagnosisGroup): string | null;
  ```

규칙(설계 §5.4·5.5):
- `date > today`인 진료는 모든 사건에서 뺀다.
- 실손: 입원 줄 1개 = 사건 1개(`endDate = date + days - 1`). 외래는 같은 날·같은 기관 줄을 1개로(상병은 첫 줄, `visitIds` 모두). 약국 줄은 같은 날 외래 사건의 `pharmacySelfPay`에 더한다(같은 날 외래가 없으면 약국 단독 사건). 금액(`coveredSelfPay`)이 null인 외래 사건은 같은 기관·같은 `kcdGroupKey`끼리 `chainIntervals(gap = outpatientChainGapDays)`로 묶어 1개로(`visitCount`, `totalCost` 합, `date`=첫날, `endDate`=끝날).
- 진단(`diagnosis`): 그룹마다, 계약과 무관하게 그 군 코드가 나온 날들을 모아 사건 1개(`date`= 첫날). `confident` = 서로 다른 날 2일 이상 || 그 군 코드 입원 줄 있음 || 그 날 같은 기관 수술(`level:'surgery'`) 있음.
- 골절(`fracture`): 골절 군 코드 진료를 `kcdGroupKey`별로 `fractureEpisodeDays` 이내 묶어 사고 1건. `confident` 규칙은 진단과 같음. 화상(`burn`)은 진단과 같은 방식.
- 수술(`surgery`): 수술 1건 = 사건 1개. 같은 날·같은 기관 진료 KCD로 `injury` 결정(진료 없으면 `kcd:null, injury:false`), `surgeryLevel`·`surgeryName` 채움.
- 입원(`inpatient`): 입원 줄 1개 = 사건 1개, `injury`는 KCD로.

- [ ] **Step 1: 실패하는 테스트**
  - 같은 날 "가나의원" 외래 2줄(J00, J06.9, 금액 있음) + 같은 날 "다라약국" → 실손 사건 1개, `visitIds` 3개, `pharmacySelfPay` = 약국 금액.
  - 금액 null 외래: 가나정형외과 M54.5가 1/3, 1/10, 1/20(간격 ≤30) + 3/30 → 사건 2개, 첫 사건 `visitCount` 3.
  - 내일 날짜 진료 1줄 → 어떤 사건에도 없음.
  - 진단: C50.9가 1회만 → `confident:false`; 서로 다른 날 2회 → true; 1회지만 입원 → true.
  - 골절: S82.0이 2/1·2/20(묶음) + 6/1 → fracture 사건 2개.
  - 수술: 같은 날 진료 S62.3 + 수술 `level:'surgery'` → `injury:true`.
  - `firstDiagnosisDate`: C50 이 2023-01-05·2024-03-01 → `'2023-01-05'`.
- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3:** `events.ts` 구현
- [ ] **Step 4:** PASS
- [ ] **Step 5:** 커밋 `feat(shared): 미청구 판정용 진료 사건 만들기`

### Task 3: 특약 × 사건 평가

**Files:**
- Create: `packages/shared/src/unclaimed/domain/evaluate.ts`
- Test: `packages/shared/test/unclaimed.test.ts` (`describe('평가')`)

**Interfaces:**
- Consumes: Task 1·2; `silson`의 `calculateSilson`, `SILSON_RULES`.
- Produces:
  ```ts
  interface DraftCandidate extends Omit<UnclaimedCandidate, 'tier'> { tier: 'claimable' | 'needs_check' }
  type Evaluated = { candidate: DraftCandidate } | { excluded: ExcludedCandidate };
  function candidateKey(policyId: string, code: string, date: string, provider: string): string; // `${policyId}|${code}|${date}|${provider}`
  function evaluatePolicy(policy: UnclaimedPolicy, silsonEvents: readonly UnclaimedEvent[],
    fixedEvents: readonly UnclaimedEvent[], visits: readonly MedicalVisit[], dataFrom: string | null, today: string): Evaluated[];
  ```

규칙(설계 §5.3 1~6, §5.4):
- 실손: 계약에 SIL_01 또는 SIL_03이 있으면 사건마다 후보 1개, key code `'SILSON'`, 상해 사건엔 SIL_01, 질병엔 SIL_03 특약이 있어야 함(없으면 후보 없음). 세대 = `policy.silsonGeneration ?? inferSilsonGeneration(startDate)`; null이면 needs_check '1세대 등 계산 기준 없음', 추정이면 checks '세대 추정'. 금액: `coveredSelfPay` null이면 amount null·needs_check '영수증 확인'; 금액 null 묶음은 `totalCost` 합 < 그 등급(null이면 clinic) `outpatientMinDeductible` → excluded `below_deductible`. 금액 있으면 `calculateSilson`(`grade = providerGrade ?? 'clinic'`, grade null이면 checks '기관 등급 추정'); `unverified.length > 0`이면 needs_check(사유에 unverified 문구). payout 0 → excluded `no_amount`.
- 정액 진단(`diagnosis`·`fracture`·`burn`): 사건 날짜가 계약 기간 밖 → excluded `outside_contract`. 진단 군은 `firstDiagnosisDate < startDate` → excluded `diagnosed_before_contract`; `dataFrom === null || dataFrom > startDate`면 needs_check '가입 전 진단 여부 모름'. 면책: `date < startDate + waitingDays` → excluded `waiting_period`. 감액 기간 안 → amount × rate, needs_check. `confident:false` → needs_check '의증일 수 있음'. `alwaysCheck` → needs_check.
- 수술: 사건 cause와 규칙 cause가 같을 때만. `excludeNames` 포함 이름 → 후보 없음. `level:'check'` → needs_check '수술인지 확인'. amount = 가입금액.
- 입원일당: cause 같은 입원 사건마다 amount = 가입금액 × days.
- 모든 후보: `deadline = addMonths(date, claimYears*12)`(입원은 `endDate` 기준), `today >= deadline` → excluded `expired`; `daysLeft = daysBetween(today, deadline)`, `urgent = daysLeft <= urgentDays`. 사용한 `RuleValue` 중 `verified:false`가 있으면 needs_check(사유: note).

- [ ] **Step 0: 구조 옮기기(동작 변경 없음)** — `git mv`로 `unclaimed/types.ts`·`rules.ts`·`events.ts`를 `unclaimed/domain/`으로 옮기고 import 경로(`../silson/...` → `../../silson/...` 등)와 `unclaimed/index.ts`의 export를 고친다. 기존 테스트 21개 PASS, typecheck 통과 확인 후 커밋 `refactor(shared): 미청구 판정 핵심을 domain 으로 옮김`.
- [ ] **Step 1: 실패하는 테스트**
  - gen4 실손(계약 2022-01-01), 의원 외래 급여 본인부담 30,000 → claimable, amount = `calculateSilson` totalPayout(20,000), key `p1|SILSON|…`.
  - 같은 조건 gen3 계약(2018-01-01) → needs_check(Review Focus 1).
  - `providerGrade: null` → needs_check, checks에 '기관 등급 추정'(Review Focus 2).
  - 금액 null 외래 묶음 totalCost 합 8,000 → excluded `below_deductible`.
  - 암 진단비 3천만, 계약 2024-01-01, C50.9 2024-02-01 1회 → excluded `waiting_period`; 2024-06-01·07-01 2회 → needs_check(alwaysCheck + 감액), amount 15,000,000.
  - C50 이 2023-05-01에 있고 계약 2024-01-01 → excluded `diagnosed_before_contract`.
  - 골절진단비 30만, S82.0 서로 다른 날 2회, 계약 기간 안 → needs_check, amount 300,000, 사유에 골절 범위 note(범위가 `verified:false`라서, 설계 §5.3-6). claimable 경로는 수술비·입원일당 테스트가 맡는다.
  - 질병수술비 50만, 진료 K35.8 + 같은 날 수술 surgery → claimable 500,000. 같은 수술에 상해수술비 특약만 있으면 후보 없음.
  - 질병입원일당 3만, 입원 5일 → claimable 150,000.
  - 진료일 2023-12-01, today 2026-12-07 → excluded `expired`; 진료일 2024-01-10 → urgent false, 2024-01-01 → daysLeft 25, urgent true.
- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3:** `evaluate.ts` 구현
- [ ] **Step 4:** PASS
- [ ] **Step 5:** 커밋 `feat(shared): 미청구 특약별 판정`

### Task 4: 이미 받은 건 대조

**Files:**
- Create: `packages/shared/src/unclaimed/domain/match-paid.ts`
- Test: `packages/shared/test/unclaimed.test.ts` (`describe('받은 건 대조')`)

**Interfaces:**
- Consumes: Task 3 `DraftCandidate`, `ExcludedCandidate`; Task 1 `UNCLAIMED_COMMON`.
- Produces:
  ```ts
  function normalizeInsurerName(name: string): string; // 공백·(주)·주식회사·'보험' 접미 제거, '화재해상'→'해상' 등 표기 통일
  function applyPaidAndClaims(c: DraftCandidate, policy: UnclaimedPolicy, input: Pick<UnclaimedInput,
    'payments' | 'priorClaims' | 'dismissedKeys'>, riderAmount: number): { candidate: DraftCandidate } | { excluded: ExcludedCandidate };
  ```

규칙(설계 §5.6): dismissedKeys → `dismissed`. priorClaims(policyId 같거나, policyId null이면 보험사 같음) 기간이 사건 [date, endDate]와 겹침 → `already_claimed`. payments: 같은 보험사이고 accidentDate가 사건 기간 안 → 빼지 않고 needs_check `같은 날 ${amount}원 지급 있음 — 포함 여부 확인`; 지급액이 예상액 ±10%(실손) 또는 가입금액과 같으면 checks에 '이 특약으로 받은 것으로 보임' 추가. accidentDate null이고 paidDate가 date~date+180 → needs_check '지급 내역과 대조 불확실'.

- [ ] **Step 1: 실패하는 테스트**
  - `normalizeInsurerName('현대해상화재보험(주)') === normalizeInsurerName('현대해상')`.
  - dismissedKeys에 key → excluded `dismissed`.
  - INZENT 청구(같은 보험사, 3/1~3/31), 수술 3/12 → excluded `already_claimed`.
  - 지급 기록(같은 보험사, accidentDate 3/12, 150,000), 수술비 후보 3/12 가입 500,000 → needs_check, excluded 아님, checks에 '150,000원'. 가입금액 150,000이면 '이 특약으로 받은 것으로 보임'.
  - 다른 보험사 지급 → 변화 없음(claimable 유지).
  - accidentDate null, paidDate 사건 뒤 100일 → needs_check '대조 불확실'; 200일 → 변화 없음.
- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3:** 구현
- [ ] **Step 4:** PASS
- [ ] **Step 5:** 커밋 `feat(shared): 미청구 후보와 지급·청구 이력 대조`

### Task 5: `findUnclaimed` 조립

**Files:**
- Create: `packages/shared/src/unclaimed/domain/find.ts`
- Test: `packages/shared/test/unclaimed.test.ts` (`describe('findUnclaimed')`)

**Interfaces:**
- Consumes: Task 1~4 전부.
- Produces: `function findUnclaimed(input: UnclaimedInput): UnclaimedResult;`

순서: `dedupeVisits` → 사건 만들기 → 계약마다 `evaluatePolicy` → `applyPaidAndClaims` → 실손 중복 정리(같은 사건에 실손 후보가 여러 계약이면 금액이 가장 작은 하나만 남기고 needs_check '중복 가입: 비례 보상', 나머지 계약 후보는 결과에서 뺌) → 정렬(urgent 먼저, 그다음 daysLeft 오름차순, 그다음 amount 내림차순(null 마지막), 그다음 key) → totals(tier별 amount 합, null 제외) → notEvaluated(`ruleFor` null인 특약; ETC_*는 reason '보류 항목', 나머지 '판정 규칙 없음') → `paymentCheck = payments === null ? 'unavailable' : 'checked'` → `dataRange`(진료 최소·최대 날짜).

- [ ] **Step 1: 실패하는 테스트**
  - 반목표 1: 같은 의원 J06.9 외래 50회(금액 null, 주 1회) + gen4 실손 → claimable 0건, needs_check ≤ 2건.
  - 반목표 2: C50.9 1회 + 암진단비 → claimable 에 없음.
  - 실손 2계약 겹침, 같은 외래 1회 → 실손 후보 1건, checks '중복 가입', totals.claimable 두 배 아님.
  - 지급 null → `paymentCheck: 'unavailable'`.
  - ETC_01 특약 → notEvaluated reason '보류 항목'; HSP_08 → '판정 규칙 없음'.
  - Review Focus 5: visits 배열을 뒤집고 한 줄을 같은 id로 중복해 넣어도 `findUnclaimed` 결과가 `toEqual` 같음.
  - 정렬: urgent 후보가 금액 큰 비긴급 후보보다 앞.
- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3:** 구현, `index.ts`에서 `findUnclaimed`·타입·`ruleFor`·`UNCLAIMED_COMMON`·`DIAGNOSIS_GROUPS`·`normalizeInsurerName` 공개
- [ ] **Step 4:** PASS + typecheck
- [ ] **Step 5:** 커밋 `feat(shared): 미청구 보험금 찾기 엔진(findUnclaimed)`

### Task 6: 심평원 PDF 어댑터

**Files:**
- Create: `packages/shared/src/unclaimed/adapters/hira-pdf.ts`
- Modify: `packages/shared/src/unclaimed/index.ts` (export 추가)
- Test: `packages/shared/test/unclaimed-hira.test.ts`

**Interfaces:**
- Consumes: `hira-disclosure`의 `HiraHistory`, `BasicVisit`, `DetailItem`, `classifySurgery`, `isPharmacy`; Task 1 타입.
- Produces: `function fromHira(history: HiraHistory): { visits: MedicalVisit[]; procedures: MedicalProcedure[]; dataRange: { from: string | null; to: string | null } };`

변환: `BasicVisit` → `MedicalVisit`(`id = \`hira:${seq}:${date}:${provider}\``, `careType` = 약국이면 'pharmacy', '입원'이면 'inpatient', 아니면 'outpatient', `providerGrade:null`, `coveredSelfPay:null`, `nonCoveredSelfPay:null`, `source:'hira_pdf'`). `DetailItem` 중 `classifySurgery`가 null 아닌 것 → `MedicalProcedure`(같은 날·기관·이름 중복 제거).

- [ ] **Step 1: 실패하는 테스트** — `test/hira-disclosure.test.ts`가 쓰는 가짜 `HiraHistory` 모양을 따라 직접 만든 기록(외래 2줄, 입원 1줄, 약국 1줄, 세부 수술 1줄·처치 1줄):
  - visits 4개, careType 각각 outpatient/inpatient/pharmacy, coveredSelfPay 모두 null.
  - procedures 수(수술·확인 대상 개수와 같음), level 값.
  - dataRange = 최소·최대 날짜.
  - 통합: `findUnclaimed({ ...fromHira(h), policies:[질병수술비·질병입원일당·gen4 실손 계약], payments:null, priorClaims:[], dismissedKeys:[], today })` → 수술비·입원일당 claimable, 실손 외래는 needs_check(영수증 확인) 또는 below_deductible.
- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3:** 구현
- [ ] **Step 4:** `pnpm exec vitest run packages/shared/test/unclaimed.test.ts packages/shared/test/unclaimed-hira.test.ts` PASS, `pnpm --filter @inzent/shared typecheck`, `pnpm exec prettier --check packages/shared/src/unclaimed packages/shared/test/unclaimed*.test.ts`
- [ ] **Step 5:** 커밋 `feat(shared): 심평원 진료 내역을 미청구 판정 입력으로 변환`

### Task 7: 포트와 유스케이스

**Files:**
- Create: `packages/shared/src/unclaimed/application/ports.ts`, `packages/shared/src/unclaimed/application/find-unclaimed-for-customer.ts`
- Modify: `packages/shared/src/unclaimed/adapters/hira-pdf.ts` (포트 구현 추가), `packages/shared/src/unclaimed/index.ts`
- Test: `packages/shared/test/unclaimed-usecase.test.ts`

**Interfaces:**
- Consumes: Task 5 `findUnclaimed`, `UnclaimedInput`; Task 6 `fromHira`.
- Produces:
  ```ts
  // application/ports.ts — 모두 비동기(이후 CODEF·암호화 저장 어댑터가 네트워크를 탄다)
  interface MedicalRecordSource { load(): Promise<{ visits: MedicalVisit[]; procedures: MedicalProcedure[] }> }
  interface PolicySource { load(): Promise<UnclaimedPolicy[]> }
  /** 지급 내역을 받지 못하면 null 을 돌려준다(오류를 던지지 않는다). */
  interface PaymentSource { load(): Promise<PaidRecord[] | null> }
  interface ClaimHistorySource { load(): Promise<{ priorClaims: PriorClaim[]; dismissedKeys: string[] }> }
  interface UnclaimedSources { medical: readonly MedicalRecordSource[]; policies: PolicySource;
    payments: PaymentSource | null; history: ClaimHistorySource }

  // application/find-unclaimed-for-customer.ts
  function findUnclaimedForCustomer(sources: UnclaimedSources, today: string): Promise<UnclaimedResult>;

  // adapters/hira-pdf.ts
  function hiraPdfSource(history: HiraHistory): MedicalRecordSource;
  ```

규칙: 의료 자료 출처가 여럿이면(심평원 PDF + 이후 건보) visits·procedures를 이어 붙여 넘긴다(중복은 domain의 `dedupeVisits`가 같은 id로 처리). `payments`가 null이거나 그 `load()`가 null이면 `input.payments = null`. 출처의 `load()`가 던진 오류는 감싸지 않고 그대로 올린다(호출자가 화면에서 처리). `application/`은 `adapters/`를 import 하지 않는다.

- [ ] **Step 1: 실패하는 테스트** — 메모리 가짜 포트로:
  - 의료 출처 2개(같은 id 진료 1줄 겹침) + 질병수술비 계약 → 후보가 한 번만 나옴.
  - `payments: null` → 결과 `paymentCheck: 'unavailable'`; `load()`가 null → 같음; `[]` → `'checked'`.
  - 정책 출처 `load()`가 `new Error('조회 실패')`로 reject → `findUnclaimedForCustomer`도 같은 오류로 reject.
  - `hiraPdfSource(h).load()` 결과가 `fromHira(h)`의 visits·procedures와 같음.
  - 구조 검사: `application/*.ts`와 `domain/*.ts` 원문에 `adapters/` import가 없고, `domain/*.ts`에 `application/` import가 없음(`node:fs`로 파일을 읽어 정규식 검사).
- [ ] **Step 2:** `pnpm exec vitest run packages/shared/test/unclaimed-usecase.test.ts` → FAIL
- [ ] **Step 3:** 구현, `index.ts`에서 포트 타입·`findUnclaimedForCustomer`·`hiraPdfSource` 공개
- [ ] **Step 4:** `pnpm exec vitest run packages/shared/test/unclaimed*.test.ts` PASS, typecheck, prettier
- [ ] **Step 5:** 커밋 `feat(shared): 미청구 찾기 포트와 유스케이스`
