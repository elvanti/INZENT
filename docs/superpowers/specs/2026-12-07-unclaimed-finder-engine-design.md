# 미청구 보험금 찾기 — 1단계: 판정 엔진 설계

작성 2026-12-07. 상태: 초안(승인 전).

## 1. 무엇을 왜

설계사가 고객의 **지난 진료 중 청구하지 않은 보험금**을 찾아 청구로 이어 가게 한다. 실손24의 "숨은 보험금 찾기"와 같은 경험이지만 범위는 **실손 + 정액 특약(진단비·수술비·입원일당)** 이다. 영업·고객 관리 도구로서 "INZENT 설계사에게 맡기면 놓친 돈을 찾아 준다"가 목적이다.

전체 기능은 다섯 단계로 나눈다. 이 문서는 **1단계(판정 엔진)** 만 설계한다.

| 단계 | 내용 | 비고 |
|---|---|---|
| **1. 판정 엔진** | 진료 기록 × 계약·특약 × 지급·청구 이력 → 미청구 후보 | 이 문서 |
| 2. CODEF 연동 | 간편인증(대면: 설계사 화면에서 요청 / 비대면: 고객에게 링크), 건보공단·심평원 진료 내역, 내보험다보여 계약·특약, 보험사 지급 내역 | 지급 내역 API 제공 여부 **미확인** |
| 3. 결과 저장·화면 | 서버는 CODEF 응답을 메모리에서 중계만(팩스와 같은 종류의 예외), 판정은 브라우저, 결과는 기기 키로 암호화 저장 | AGENTS.md §5 예외 추가 필요 |
| 4. 청구 초안 연결 | 후보를 골라 기존 청구 화면에 보험사·진료일·기관·상병이 채워진 초안 | |
| 5. 고객용 리포트 | "찾은 보험금" 요약(PDF/링크) | "청구 가능" 단계만 싣는다 |

엔진부터 만드는 이유(사용자 선택): 이 기능의 성패는 판정 정확도에 달려 있고, 엔진은 CODEF 계약·키 없이도 기존 심평원 PDF와 가짜 데이터로 만들고 다듬을 수 있다. CODEF는 나중에 입력을 채우는 어댑터만 붙인다.

## 2. 목표 · 비목표 · 반목표

**목표**
- 진료 기록과 계약 특약을 맞춰 "청구 가능" 후보와 "확인 필요" 후보를 낸다. 각 후보에 근거(어느 특약, 어느 상병코드·수술·입원), 예상 금액, 청구 기한(소멸시효)을 붙인다.
- 지급 내역·INZENT 청구 이력·설계사 "받음" 표시로 이미 받은 건을 뺀다.
- 입력 출처와 무관한 모양을 쓴다. 1단계에서는 심평원 PDF 어댑터를 함께 만든다.

**비목표(이 단계에서 안 함)**
- CODEF 호출, 서버 API, DB, 화면, 암호화 저장, 청구 초안, 리포트(2~5단계).
- 보장분석 113개 항목 전부의 판정. v1 규칙에 없는 특약은 "판정하지 않음"으로 돌려준다.
- 펫·배상책임(`ETC_*`) 관련 판정(AGENTS.md: 보류).

**반목표(동작해도 실패로 보는 것)** — 사용자가 명시함
1. **후보가 너무 많아 쓸모없는 것.**
2. **받을 수 없는 건을 받을 수 있다고 안내해 고객과 문제가 생기는 것.**

그래서 판정은 **좁게** 한다. 조건이 모두 확인된 것만 "청구 가능", 자료가 모자란 것은 "확인 필요"로 따로 두고, 나머지는 결과 목록에 넣지 않되 뺀 이유는 `excluded`에 남긴다.

## 3. 제약

- `packages/shared`의 순수 로직. 다른 `@inzent/*` import 금지. 오늘 날짜는 인자로 받는다(`coverage-analysis/dates.ts` 관례).
- 기준값(KCD 범위, 면책·감액 기간, 소멸시효 등)은 **표 하나(`rules.ts`)에만** 두고, 출처로 확인하지 않은 값은 `verified: false`로 표시한다(`silson/rules.ts` 관례). 미확인 값이 판정에 쓰인 후보는 "청구 가능"이 될 수 없다(§5.3).
- 실손 금액은 기존 `silson/calculate.ts`를 쓴다. 날짜·KCD 도우미는 `hira-disclosure`의 `dates.ts`·`kcd.ts`를, 수술 판정은 `classifySurgery`를 다시 쓴다.
- 테스트 데이터는 가짜 값만.
- 금액은 모두 **예상치**다. 실제 지급은 약관·보험사 심사로 정해진다(silson 주석과 같은 문구).

## 4. 접근

| 안 | 내용 | 결정 |
|---|---|---|
| A. 엔진부터 | shared에 순수 엔진 + 심평원 어댑터 → 화면·초안 → CODEF 어댑터 | **선택** |
| B. CODEF부터 | 실제 응답을 먼저 받고 엔진을 맞춤 | 계약·지급 내역 API 확인 전까지 전부 멈춤. 정확도 작업이 가장 늦어짐 |
| C. 한 번에 | 전 단계 동시 | 리뷰 불가 규모, 지급 내역이 막히면 전체가 막힘 |

## 5. 설계

### 5.1 위치와 구조(모듈러 모놀리스 + 헥사고날, 2026-12-07 사용자 요청)

`packages/shared/src/unclaimed/`는 한 모듈이고, 바깥은 `index.ts`로만 들어온다.

- `domain/`(헥사곤 안쪽, 순수): `types.ts` 입력·출력 모양, `rules.ts` 판정 기준표, `events.ts` 사건, `evaluate.ts` 특약별 판정, `match-paid.ts` 이미 받은 건 대조, `find.ts` `findUnclaimed(input)`. 입출력·시간·외부 API를 모른다.
- `application/`: `ports.ts`(들어오는 자료의 포트: `MedicalRecordSource`, `PolicySource`, `PaymentSource`, `ClaimHistorySource`), `find-unclaimed-for-customer.ts`(유스케이스: 포트에서 모아 `findUnclaimed` 호출).
- `adapters/`: `hira-pdf.ts`(`MedicalRecordSource` 구현, 심평원 PDF). 이후 단계의 어댑터는 그 단계의 모듈에 둔다. CODEF 클라이언트는 `back/api/src/adapters/codef/`, 서버 중계는 `back/api/src/modules/unclaimed/`, 웹 쪽 포트 구현(우리 API 호출, 암호화 저장)은 `front/web/src/features/unclaimed/`.
- 판정은 브라우저에서 하므로(§1 3단계) 유스케이스는 shared에 두고 웹이 어댑터를 끼워 실행한다.
- `index.ts`가 `packages/shared/src/index.ts`에 export 된다. 다른 코드는 `domain/` 내부 파일을 직접 import 하지 않는다.

### 5.2 입력

```ts
interface UnclaimedInput {
  today: string;                    // YYYY-MM-DD
  visits: MedicalVisit[];
  procedures: MedicalProcedure[];
  policies: UnclaimedPolicy[];      // 피보험자가 이 고객인 계약만 넣는다(호출자 책임)
  payments: PaidRecord[] | null;    // null = 지급 내역을 받지 못함
  priorClaims: PriorClaim[];        // INZENT 청구 + 설계사 '받음' 표시
  dismissedKeys: readonly string[]; // 설계사가 '대상 아님'으로 뺀 후보 key
}

interface MedicalVisit {
  id: string;
  date: string;                     // 진료(입원 시작)일
  provider: string;
  providerGrade: SilsonGrade | null; // 모르면 null
  careType: 'inpatient' | 'outpatient' | 'pharmacy';
  days: number;                     // 입원이면 입원일수
  kcd: string | null;
  diseaseName: string;
  medicine: '양방' | '한방' | '';
  totalCost: number | null;
  coveredSelfPay: number | null;    // 급여 본인부담. 심평원 PDF엔 없음 → null
  nonCoveredSelfPay: number | null; // 비급여. 건보·심평원 자료엔 없음 → null
  source: 'hira_pdf' | 'nhis' | 'hira' | 'manual';
}

interface MedicalProcedure {
  date: string; provider: string; name: string;
  level: 'surgery' | 'check';       // classifySurgery 결과
}

interface UnclaimedPolicy {
  policyId: string;
  insurerName: string;              // 대조용. 정규화 이름
  productName: string;
  startDate: string;
  endDate: string | null;           // 해지·만기일. 모르면 null
  silsonGeneration: SilsonGeneration | null; // null이면 계약일로 추정(§5.4)
  riders: { riderId: string; standardCode: string; riderName: string; amount: number }[];
}

interface PaidRecord {              // 2단계 응답 모양이 정해지면 어댑터가 맞춘다
  insurerName: string;
  accidentDate: string | null;      // 사고·진료일
  paidDate: string | null;
  amount: number | null;
  description: string;
}

interface PriorClaim {
  insurerName: string;
  policyId: string | null;
  from: string; to: string;         // 청구가 다룬 진료 기간
  source: 'inzent' | 'agent_marked';
}
```

### 5.3 출력

```ts
interface UnclaimedResult {
  candidates: UnclaimedCandidate[];  // 정렬: 기한 임박 → 예상 금액 큰 순
  excluded: ExcludedCandidate[];     // 뺀 이유. 설계사가 펼쳐 봄
  notEvaluated: { policyId: string; riderId: string; riderName: string; reason: string }[];
  paymentCheck: 'checked' | 'unavailable'; // unavailable 이면 화면에 "지급 내역 미확인" 표시
  dataRange: { from: string | null; to: string | null };
  totals: { claimable: number; needsCheck: number };    // 예상 금액 합(금액 있는 것만)
}

interface UnclaimedCandidate {
  key: string;            // 안정 키. 정액: policyId|standardCode|사건일|기관|riderId, 실손: policyId|SILSON|사건일|기관. dismiss·저장에 쓴다
  tier: 'claimable' | 'needs_check';  // 실손은 claimable 만, 정액은 needs_check 만(아래 참고)
  policyId: string; riderId: string; standardCode: string; label: string;
  event: { date: string; provider: string; kcd: string | null; diseaseName: string; careType: string; days: number; visitIds: string[] };
  estimate: { amount: number | null; formula: string };
  deadline: string;       // 기한 기준일 + 3년(입원은 퇴원일, 진단·골절·화상은 진단일, 수술은 수술일, 금액 없는 외래 묶음은 시효 안 첫 진료일)
  daysLeft: number;
  urgent: boolean;        // daysLeft ≤ 90
  reasons: string[];      // 근거
  checks: string[];       // 확인할 것(needs_check 이유, 필요한 서류)
}
```

**"청구 가능" 조건(모두 만족)** — 하나라도 어긋나면 `needs_check`로 내리고 그 이유를 `checks`에 적는다.
1. 사건일이 계약 기간 안(`startDate ≤ 사건일 ≤ endDate`, endDate null이면 유지로 봄).
2. 소멸시효 안(`today < 사건일 + 3년`). 지났으면 `excluded: expired`.
3. 면책 기간 밖. 감액 기간 안이면 감액 반영 + `needs_check`.
4. 상병 확신(§5.5)을 통과.
5. 예상 금액이 있고 0보다 큼.
6. 판정에 쓴 기준값이 모두 `verified: true`.
7. 이미 받은 건이 아님(§5.6). 이것은 지급 내역으로만 대조할 수 있다.

**보여 주는 것은 둘뿐(2026-12-08 사용자 결정)**: CODEF는 정액 특약 지급 내역을 주지 않는다(내보험다보여는 실손 지급 내역만, 보험사 계약정보 API는 지급 내역 없음).
- **실손 = 청구 가능만**: 지급 내역으로 청구 여부가 보이므로 `claimable`(1~6 만족, 같은 사고 실손 지급 없음)만 `candidates`에 낸다. 같은 사고 지급이 있거나 확인할 것이 있거나 지급 내역을 받지 못한(`payments: null`) 실손은 `excluded: silson_not_claimable`(이유는 `detail`)로 돌린다.
- **정액 = 확인 필요만**: 모두 `needs_check`(계약 기간 중 특약으로 받을 수 있는 사고가 있었음 — 이미 받았는지 설계사가 확인 후 청구). 확인할 것(의증, 약관상 제외 가능, 가입 전 같은 병 등)은 `checks`에 적는다.
- `totals`는 `claimable`(실손)과 `needsCheck`(정액) 둘.

### 5.4 v1 규칙

표준 보장 코드(`coverage-analysis/master-sample.ts`)별로 규칙을 둔다. 여기 없는 코드는 `notEvaluated`.

| 종류 | 표준 코드 | 사건 | 금액 | 단계 |
|---|---|---|---|---|
| 실손 급여 | SIL_01(상해), SIL_03(질병) | 외래: 같은 날·같은 기관 1건(약국은 그날 외래에 붙임) / 입원: 입원 1건. 상해·질병은 KCD로 가름(S·T·V~Y 상해). 금액이 없을 때의 외래 묶음은 아래 | `calculateSilson`. 급여 본인부담 없으면 금액 null | 금액 있으면 청구 가능, 없으면 확인 필요 "영수증 확인" |
| 실손 비급여 | SIL_02·04·05~07 | — | 비급여 금액이 오기 전까진 판정 안 함 | notEvaluated |
| 암 | CAN_01·03(유사암 제외), CAN_02(유사암) | 계약 후 첫 진단 | 가입금액, 감액 기간이면 감액 | **항상 확인 필요**: 조직검사 등 확정 진단 서류 필요 |
| 뇌·심장 | CVA_01·02·03, HRT_01·02 | 계약 후 첫 진단 | 가입금액 | **항상 확인 필요**: 영상·검사 결과로 확정 필요 |
| 골절 | INJ_02(치아파절 제외), INJ_03 | 골절 KCD 사건(사고 1건 = 같은 부위 군 30일 이내 묶음) | 가입금액 | 상병 확신 통과 시 청구 가능. **지금은 골절 KCD 범위가 `verified: false`라 항상 확인 필요로 나온다** |
| 화상 | INJ_06 | 화상 KCD(심재성 2도 이상 기준은 자료로 모름) | 가입금액 | 확인 필요 |
| 수술비 | SRG_04(질병), SRG_12(상해), SRG_01(질병, 백내장·대장용종 제외 → `excluded: rider_excluded_name`) | 같은 날·같은 기관(띄어쓰기 무시) 수술은 특약마다 1건 | 가입금액 × 1회 | surgery면 청구 가능, check면 확인 필요 |
| 종수술·병원 등급 수술 | SRG_02·03·05~11·13~17 | 수술 1건 | — | 분류표·종별이 없어 확인 필요(금액 null) |
| 입원일당 | HSP_03(상해), HSP_05(질병) (1일 이상) | 입원 1건 | 가입금액 × 입원일수 | 청구 가능 |
| 그 밖의 입원일당 | HSP_01·02·04·06~15 | — | — | notEvaluated(간병인·간호간병·중환자실 여부를 자료로 모름) |
| 배상책임 등 | ETC_* | — | — | 판정하지 않음(보류) |

**실손 후보 단위(빌더 점검 후 정함)**
- 한 진료에 실손 후보는 **1건**이다. 한 계약의 급여 담보(SIL_01·03)는 한 후보로 합치고 key의 standardCode 자리는 `SILSON`으로 쓴다. *(제안, 빌더 판단)*
- 실손 계약이 둘 이상이고 진료일에 기간이 겹치면(중복 가입, 비례 보상) 계약마다 따로 내지 않는다. 후보 1건으로 내고 금액은 한 계약 기준 계산값을 넘지 않게 한 뒤 확인 필요 "중복 가입: 비례 보상"으로 둔다. 합계가 두 배가 되면 반목표 2에 걸리기 때문이다. *(제안)*
- 금액이 없는 외래는 **사용자 결정**에 따라 묶는다. 같은 기관·같은 상병 군(`kcdGroupKey`)의 외래가 이어지면(`chainIntervals`, 간격 기준은 `rules.ts`) 한 후보로 묶는다(예: "○○정형외과 요통 외래 12회"). 묶음의 총진료비 합이 그 기관 등급 최소 공제(등급을 모르면 의원 기준)를 넘지 못하면 `excluded: below_deductible`로 뺀다(최소 공제가 미확인 값이면 사유에 "(미확인 기준)"). 시효가 지난 진료도 묶음에 넣어 key의 사건일은 처음 진료로 고정하고(뒤에 '대상 아님'으로 뺀 묶음이 key가 바뀌어 다시 나오지 않게), 기한·횟수·금액은 시효 안 진료로만 센다. 입원은 묶지 않고 항상 남긴다. 금액이 있는 외래는 묶지 않는다.

**실손 세대 추정**: `silsonGeneration`이 null이면 계약일로 추정(2009.10~2017.3 gen2, 2017.4~2021.6 gen3, 2021.7~2026.4 gen4, 2026.5~ gen5). 2009.10 이전(1세대)은 계산 기준이 없어 확인 필요. 추정한 경우 `checks`에 "세대 추정"을 적는다.

**진단비 공통**: 정액 진단비는 계약당 1회. 같은 규칙 군의 상병이 계약일 **전**에 자료에 있어도 빼지 않는다(특약이 있으면 보험사가 인수한 것 — 2026-12-08 사용자 결정). 사건을 계약 뒤 첫 진단으로 다시 잡고 확인 "가입 전(날짜) ○○ 진단 기록 — 고지 여부·최초 진단 조건 확인"을 붙인다. 계약 뒤 진료가 없으면 낼 것이 없다. 자료 시작일이 계약일보다 늦어 이전 진단 여부를 알 수 없으면 `needs_check`.

**면책·감액(암)**: 면책 90일, 감액 1년 50%를 기본값으로 두고 `verified: false`(상품마다 다름) → 이 기준이 걸리는 암 후보는 확인 필요. 유사암은 면책 없음을 기본값으로.

**수술 원인(질병·상해)**: 수술일을 덮는 같은 기관(띄어쓰기 무시) 진료의 KCD로 정한다. 입원은 입원 기간(`진료일 ≤ 수술일 ≤ 진료일 + max(일수,1) − 1`)을 덮고, 외래는 그 날 하나만 덮는다(심평원 외래 줄의 일수는 명세서의 내원 일수라 이어진 날이 아니다). 심평원 기본 진료는 입원 시작일만 있어 입원 둘째 날 이후 수술은 같은 날 진료가 없기 때문이다. KCD가 없으면 질병·상해 수술비 모두에 확인 필요 "질병·상해 구분 확인(상병 없음)", 덮는 진료들의 KCD가 질병·상해로 엇갈리면 "질병·상해 구분 확인(상병 엇갈림)"으로 낸다(청구 가능으로 내지 않음).

**보장 제외일 수 있는 상병(R14)**: 임신·출산(O00–O99), 선천 기형(Q00–Q99), 정신·행동(F04–F99)은 `rules.ts`의 `verified: false` 목록이다. 질병수술비(원인 질병)·질병입원일당 사건의 KCD가 여기 들면 확인 필요 "약관상 보장 제외일 수 있음".

**가입 전 같은 병(R15)**: 수술비·입원일당 사건의 KCD와 같은 `kcdGroupKey`(앞 3자리) 진료가 계약일 전에 있으면 확인 필요 "가입 전 같은 병 진료 기록".

**실손 담보 없음**: 계약에 실손(SIL_01·03)이 있으나 그 사건 원인(상해/질병) 담보가 없으면 `excluded: no_rider`로 남긴다. 실손이 아예 없는 계약은 남기지 않는다.

**진단 사건 기간**: 진단·골절·화상 사건의 기한은 진단일부터 세고, 지급·청구 대조 기간은 진단 진료 자기 기간(입원이면 그 입원)으로 둔다. 추적 진료까지 늘리면 시효 지난 진단금이 남는다.

**같은 날·같은 기관 사건(R19)**: 후보 key 가 사건일·기관이라 같은 날·같은 기관(띄어쓰기 무시) 사건은 특약마다 한 후보로 합친다. 수술은 이름을 모두 근거에 적고 1회, 골절 부위가 여럿이어도 한 사고로 1회, 같은 날 시작한 입원 줄이 여럿이면 일수를 더하지 않고 가장 긴 줄로 세며 확인 필요 "같은 날 시작한 입원 기록 여러 줄(입원일수 확인)".

KCD 범위(일반암 C00–C97 중 유사암 제외, 유사암 C44·C73·D00–D09 등, 뇌혈관 I60–I69, 뇌졸중 I60–I63·I65–I66, 뇌출혈 I60–I62, 허혈성 I20–I25, 급성심근경색 I21–I23, 골절, 화상 T20–T32)는 `rules.ts`에 두고, 표준약관·질병분류표로 확인하지 않은 범위는 `verified: false`.

### 5.5 상병 확신

심평원·건보 자료의 상병코드는 청구용이라 의증(R/O)이 섞인다. 반목표 2를 막기 위해 정액 진단비는 같은 규칙 군의 코드가 **서로 다른 2일 이상** 나오거나 **입원·수술과 함께** 나와야 통과한다. 통과 못 하면 확인 필요 "의증일 수 있음". 실손은 진료 사실 자체가 사건이라 이 검사를 하지 않는다.

### 5.6 이미 받은 건 대조

- `dismissedKeys`에 있으면 `excluded: dismissed`.
- `priorClaims`: 보험사가 같고(policyId가 있으면 그것으로) 사건일이 `[from, to]` 안이면 `excluded: already_claimed`.
- `PriorClaim`에는 담보 구분이 없다. INZENT 청구는 그 보험사로 서류를 낸 것이므로 같은 기간의 그 보험사 후보를 모두 뺀다. 한 번 청구할 때 보험사가 모든 담보를 심사한다고 본다. *(제안)*
- `payments`(null 아님)는 **실손 지급 내역뿐**이므로 실손 후보에만 대조한다. 같은 보험사·같은 사건일(입원은 입원 기간 안)의 지급이 있으면 빼지 않고 `needs_check` "사건 기간 중 ○○원 실손 지급 있음 — 포함 여부 확인", 예상액 ±10%면 "이 실손으로 받은 것으로 보임"을 덧붙인다. 정액 후보는 실손만 청구하고 정액은 안 했을 수 있어(반대도 마찬가지) 낮추지 않고, 근거(`reasons`)에 "같은 사고로 실손 지급 있음(지급일) — 정액 청구 여부는 따로 확인"을 참고로만 남긴다(2026-12-08 사용자 지적).
- `accidentDate`가 없고 `paidDate`가 사건일 뒤 180일 안이면 위와 같이 `needs_check` "지급 내역과 대조 불확실"로 둔다.
- 보험사 이름 대조는 정규화 함수 하나로(공백·(주)·생명/화재 표기 등). 2단계에서 보험사 ID로 바꿀 수 있게 함수로 분리.

### 5.7 심평원 PDF 어댑터

`fromHira(history: HiraHistory)` → `{ visits, procedures, dataRange }`. 기본진료정보 → `MedicalVisit`(본인부담 null, 등급 null), 세부진료정보 → `classifySurgery`로 `MedicalProcedure`. 처방조제는 v1에서 실손 약국 건으로만 쓴다(금액 없어 확인 필요). 진료 id는 PDF 줄 번호가 아니라 내용(날짜·기관(띄어쓰기 제외)·입원외래·상병·일수·총진료비, 한 PDF 안 같은 줄은 순번)으로 만들어 기간이 겹치는 PDF 둘을 넣어도 한 번만 센다. 이 어댑터로 실제 PDF를 넣으면 실손은 금액이 없어 목록에 나오지 않고 정액은 모두 확인 필요로 나오는 것이 정상이다. 골절은 KCD 범위가 `verified: false`라 확인할 것("미확인 기준")이 붙는다.

## 6. 테스트

- 규칙별: 계약 전·후, 면책·감액, 시효 경계(3년 당일), 의증(1회만), 이미 청구·지급·dismiss, 지급 내역 null.
- 반목표 회귀:
  - "1회 의증 암 코드" → 청구 가능에 안 나옴.
  - "연 50회 외래 감기" + 실손 금액 없음 → 청구 가능 0건이고, 확인 필요는 기관·상병 묶음 수만큼만 나오며, 공제 미만 묶음은 빠짐.
  - 실손 2건 중복 가입 → 후보 1건, 합계가 두 배가 되지 않음.
  - 같은 날 같은 보험사 지급이 있는 수술비 → 빠지지 않고 확인 필요.
- 키 안정성: 같은 입력이면 같은 key, 입력 순서가 바뀌어도 같은 key.
- 심평원 어댑터: 기존 `hira-disclosure` 테스트의 가짜 PDF 표 데이터를 재사용.

## 7. 빌더에게 남긴 것

- KCD 범위의 정확한 목록과 출처 표기, 보험사 이름 정규화 표.
- 골절 "사고 1건" 묶음 기준(30일)은 제안값 — 바꿔도 됨, `rules.ts`에.
- 정렬 세부, `formula`·`checks` 문구.
- 수술이 질병인지 상해인지는 수술일을 덮는 같은 기관 진료의 KCD로 정한다(§5.4).
- 외래 묶음 간격 기준.
