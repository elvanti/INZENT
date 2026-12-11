# 미청구 보험금 찾기 2·3단계(CODEF 링크 조회 + 화면) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 설계사가 고객에게 조회 링크를 보내면, 고객이 본인 휴대폰에서 심평원·내보험다보여를 CODEF로 조회해 암호화 제출하고, 설계사 화면이 1단계 엔진으로 "실손 · 청구 가능 / 정액 · 확인 필요" 두 목록과 [청구]·[해당 없음] 버튼을 보여 준다.

**Architecture:** 서명 링크(0015 `sigreq_*`, `back/api/src/modules/signing`)와 같은 구조다.
- 토큰 해시 링크 → 생년월일 확인(DB 안) → CODEF 중계(저장 없음) → 고객 브라우저가 엔진 입력 JSON을 설계사 기기 키로 암호화해 제출.
- 설계사 브라우저가 복호화해 `findUnclaimed`를 돌린다.
- 결정(해당 없음·청구)은 설계사 브라우저가 암호화한 파일 하나로 둔다.

**Tech Stack:** TypeScript ESM, Fastify + zod, PostgreSQL(PGlite 테스트), React + RTK Query, CSS Modules, vitest(루트에서 실행).

**Spec:** `docs/superpowers/specs/2026-12-08-unclaimed-codef-screen-design.md`. 판정 규칙은 `docs/superpowers/specs/2026-12-07-unclaimed-finder-engine-design.md`.

## Global Constraints

- **언어**: 문서·주석·오류 문구·커밋 메시지는 한국어로 쓴다. 커밋은 `type(scope): 한국어 요약`, 본문에 이유, 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **명령**: 테스트는 저장소 루트에서 `pnpm exec vitest run <경로>`. PATH에 `C:\Program Files\nodejs`를 앞에 붙인다.
- **의존성**: 새 npm 의존성을 넣지 않는다. QR은 `front/web`의 `qrcode`(1.5.4)를 쓴다.
- **import 경계**: `packages/shared`는 다른 `@inzent/*`를 import 하지 않는다. front↛back, back↛front. 내부 패키지는 `@inzent/<이름>`으로 가져온다.
- **마이그레이션**:
  - 번호는 `back/db/migrations`의 마지막 번호 + 1이다. 시작할 때 `git -C C:/dev/INZENT/INZENT log origin/main -- back/db/migrations`로 main의 마지막 번호를 다시 확인한다. 지금은 0048이다.
  - 병합된 마이그레이션은 고치지 않는다.
- **DB 규칙**:
  - 업무 테이블은 `tenant_id` + RLS `ENABLE` + `FORCE`.
  - `SECURITY DEFINER` 함수에는 `SET search_path = pg_catalog, pg_temp`를 둔다. 소유자는 `bz_owner`이고, `REVOKE EXECUTE … FROM PUBLIC` 뒤 `bz_app`에만 `GRANT`한다.
  - `bz_app` 칼럼 `GRANT`를 같이 넣는다.
- **서버 저장·로그 금지**: CODEF 요청·응답 본문, 주민번호, 아이디, 비밀번호 암호문, SMS·보안문자 값은 DB·저장소·로그·오류 문구·감사 어디에도 싣지 않는다.
- **응답 헤더**: 공개 CODEF 경로와 결정·링크 응답은 `Cache-Control: no-store`.
- **CODEF 설정**:
  - 환경 변수는 `BZ_CODEF_CLIENT_ID`·`BZ_CODEF_CLIENT_SECRET`(둘 다 `_FILE` 주입 지원), `BZ_CODEF_ENV`(`demo`|`prod`, 기본 `demo`), `BZ_CODEF_PUBLIC_KEY`(base64 DER, 비밀 아님).
  - 주소는 데모가 `https://development.codef.io`, 정식이 `https://api.codef.io`. 토큰은 `https://oauth.codef.io/oauth/token`(client credentials, Basic 인증, `grant_type=client_credentials&scope=read`).
  - 키가 없으면 CODEF 경로가 503 `codef_unconfigured`.
- **CODEF 응답 형식**: 본문이 URL 인코딩된 JSON이다. `decodeURIComponent(body.replace(/\+/g, ' '))` 뒤 `JSON.parse`한다. 결과 코드는 `result.code`(`CF-00000` 성공, `CF-03002` 추가 인증)다.
- **링크 값**: 유효기간 72시간, 생년월일 시도 5회, 링크 상태 `pending|opened|submitted|expired|revoked|locked`. CODEF 호출 상한은 링크당 API(`medical`·`insurance`·`register`)마다 1차 3회, 2way 10회다.
- **조회 기간**: `startDate` = 오늘 − 3년, `endDate` = 오늘(`yyyyMMdd`).
- **화면 문구**:
  - 목록 제목은 "실손 · 청구 가능", "정액 · 확인 필요".
  - 버튼은 "청구", "해당 없음".
  - 고객 완료 문구는 "조회가 끝났습니다. 담당 설계사가 확인합니다."
- **프론트 스타일**: CSS Modules만 쓴다. 토큰 변수만 쓰고 Tailwind·shadcn은 금지다. 공용 모양은 `@inzent/ui`(`PageHeader`·`Panel`·`page.module.css`)를 쓴다. feature 폴더 틀은 `<화면>Page.tsx`·`api.ts`·`flows.ts`·`model/`·`components/`·`index.ts`.
- **테스트 데이터**: 가짜 값만 쓴다(주민번호 `900101-1******` 모양의 가짜, 이름 "홍길동").
- **AGENTS.md §5**: CODEF 중계를 두 번째 예외로 적는다(Task 7).

## Review Focus

1. **CODEF가 2way 없이 바로 성공(`CF-00000`)을 줄 때**(내보험다보여 보안문자 자동 인식 성공 등). 고객 화면이 추가 인증 단계를 건너뛰고 다음으로 가야 한다. Task 8 상태 기계 테스트로 확인한다.
2. **내보험다보여 응답의 목록이 비었거나 키가 빠진 경우**(가입 계약 0건, `resActualLossPaymentList` 없음). 어댑터는 빈 배열을 돌려주고, 지급 목록 키가 아예 없을 때만 `payments: null`이다. Task 3 테스트로 확인한다.
3. **같은 링크로 제출을 두 번 하거나, 제출 뒤 CODEF 경로를 부르는 경우.** 둘 다 `link_unusable`이어야 한다. Task 4 DB 테스트와 Task 6 API 테스트로 확인한다.
4. **설계사가 두 탭에서 결정을 동시에 바꾸는 경우.** 늦은 쪽은 409를 받고 다시 읽은 뒤 덮어써야 한다. Task 4(version 검사)와 Task 9(409 재시도)로 확인한다.
5. **CODEF 오류 응답에 고객 입력값이 섞여 돌아오는 경우.** 서버 로그·오류 응답에 실리지 않아야 한다. Task 6 로그 누출 테스트로 확인한다(기존 `back/api/test/log-leak.test.ts` 방식).

---

### Task 1: CODEF용 RSA 암호화(PKCS#1 v1.5)

**Files:**
- Create: `packages/crypto-core/src/rsa-pkcs1.ts`
- Modify: `packages/crypto-core/src/index.ts` (export 추가)
- Test: `packages/crypto-core/test/rsa-pkcs1.test.ts`

**Interfaces:**
- Produces: `encryptRsaPkcs1(publicKeyDerB64: string, plaintext: string): Promise<string>`. 표준 base64 암호문을 돌려준다(CODEF 입력 그대로).

- [ ] **Step 1: 실패하는 테스트 작성**
  - Node `crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })`으로 키를 만든다. 공개키를 `spki` DER base64로 내보내 `encryptRsaPkcs1`에 넣는다.
  - `crypto.privateDecrypt({ key, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(out, 'base64')).toString()`가 원문(`'Test!pass_123'`, 한글 `'홍길동'`)과 같아야 한다.
  - 같은 입력을 두 번 암호화하면 결과가 달라야 한다(무작위 패딩).
  - 길이가 `k - 11`바이트를 넘으면 `CryptoCoreError`를 던져야 한다.
- [ ] **Step 2: 테스트 실행해 실패 확인.** `pnpm exec vitest run packages/crypto-core/test/rsa-pkcs1.test.ts`
- [ ] **Step 3: 구현**
  - SPKI DER을 최소 ASN.1 파서로 읽어 n·e를 꺼낸다.
  - EM은 `0x00 0x02 PS(0이 아닌 무작위, crypto.getRandomValues로 0을 다시 뽑음) 0x00 M`(UTF-8)이다.
  - BigInt 모듈러 거듭제곱 결과를 k바이트 big-endian으로 바꾼다.
  - 웹 암호화 API는 PKCS#1 v1.5 암호화를 지원하지 않아 직접 구현한다는 주석을 단다.
- [ ] **Step 4: 테스트 통과 확인**
- [ ] **Step 5: 커밋** `feat(crypto-core): CODEF 입력용 RSA PKCS#1 v1.5 암호화`

### Task 2: 심평원 CODEF 응답 → 엔진 입력

**Files:**
- Create: `packages/shared/src/unclaimed/adapters/codef-hira.ts`
- Modify: `packages/shared/src/unclaimed/index.ts` (export)
- Test: `packages/shared/test/unclaimed-codef.test.ts`

**Interfaces:**
- Consumes: `fromHira`(`adapters/hira-pdf.ts`)의 id 규칙과 시술 합치기 규칙. 같은 `HiraHistory` 모양으로 바꿔 재사용해도 되고 같은 규칙을 공유해도 된다.
- Produces:

```ts
export interface CodefHiraData {
  resBasicTreatList?: { resTreatStartDate: string; resHospitalName: string; resDepartment?: string; resTreatType: string;
    resDiseaseCode?: string; resDiseaseName?: string; resVisitDays: string; resTotalAmount: string;
    resPublicCharge: string; resDeductibleAmt: string }[];
  resDetailTreatList?: { resTreatStartDate: string; resHospitalName: string; resTreatType?: string; resCodeName?: string }[];
  resPrescribeDrugList?: unknown[];
}
export function fromCodefHira(data: CodefHiraData | CodefHiraData[], range: { from: string; to: string }):
  { visits: MedicalVisit[]; procedures: MedicalProcedure[]; dataRange: { from: string; to: string } };
```

- [ ] **Step 1: 실패하는 테스트 작성**(CODEF 문서 예시 모양)
  - 기본진료 줄 `{resTreatStartDate:'20250310', resHospitalName:'가나병원', resTreatType:'입원', resDiseaseCode:'K80.2', resDiseaseName:'담석', resVisitDays:'5', resTotalAmount:'3,000,000', resPublicCharge:'2400000', resDeductibleAmt:'600000'}`은 다음이 되어야 한다.
    - `{date:'2025-03-10', careType:'inpatient', days:5, kcd:'K80.2', totalCost:3000000, coveredSelfPay:600000, nonCoveredSelfPay:null, source:'hira', providerGrade:null}`
  - 약국 이름(`isPharmacy`)은 `careType:'pharmacy'`, '외래'는 `'outpatient'`.
  - `resDiseaseCode`가 비었거나 `'AA****'`처럼 가려졌으면 `kcd:null`.
  - 금액 문자열 `''`는 `null`.
  - 세부진료 `resCodeName`은 `classifySurgery`로 `level`을 매기고, 같은 날·기관·이름은 하나로 합친다. `classifySurgery`가 대상 아님이면 버린다.
  - 배열 입력(다건 응답)은 합친다.
  - `dataRange`는 넘긴 `range`(`YYYY-MM-DD`) 그대로.
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인.** `pnpm exec vitest run packages/shared`
- [ ] **Step 5: 커밋** `feat(shared): 심평원 CODEF 응답을 미청구 판정 입력으로`

### Task 3: 내보험다보여 CODEF 응답 → 계약·실손 지급

**Files:**
- Create: `packages/shared/src/unclaimed/adapters/codef-credit4u.ts`
- Modify: `packages/shared/src/unclaimed/index.ts`
- Test: `packages/shared/test/unclaimed-codef.test.ts`

**Interfaces:**
- Consumes: `CoverageMatcher`(`packages/shared/src/coverage-analysis/match.ts`의 `createCoverageMatcher` 반환형)와 `normalizeInsurerName`.
- Produces:

```ts
export function fromCodefCredit4u(data: CodefCredit4uData, matcher: CoverageMatcher, insuredName: string): {
  policies: UnclaimedPolicy[];
  payments: PaidRecord[] | null;          // resActualLossPaymentList 키가 없으면 null, 있으면 배열(빈 배열 포함)
  skipped: { notInsured: number; unmatchedRiders: number };
};
```

`CodefCredit4uData`는 스펙 §3 출력부의 `resFlatRateContractList`·`resActualLossContractList`·`resActualLossPaymentList` 필드를 담는다. 나머지 목록은 쓰지 않는다.

- [ ] **Step 1: 실패하는 테스트 작성**
  - 정액 계약 하나 `{resCompanyNm:'가나손해보험', resPolicyNumber:'12****', resInsuranceName:'테스트건강', commStartDate:'20230301', commEndDate:'20991231', resContractStatus:'정상', resCoverageLists:[{resInsuredPerson:'홍*동', resCoverageName:'질병수술비', resCoverageAmount:'1,000,000', resAgreementType:'특약', resCoverageStatus:'정상'}]}`는 다음이 되어야 한다.
    - `policies[0]`이 `{insurerName: normalizeInsurerName('가나손해보험'), startDate:'2023-03-01', endDate:'2099-12-31', silsonGeneration:null}`.
    - 특약 `{standardCode:<matcher 결과>, amount:1000000}`.
  - `commEndDate:'종신'`이면 `endDate:null`.
  - 해지 계약도 포함하고, 해지 계약은 `commEndDate`를 종료일로 쓴다.
  - matcher가 못 맞춘 특약은 빼고 `skipped.unmatchedRiders`로 센다.
  - 피보험자 판정: 마스킹 이름의 첫 글자·끝 글자가 `insuredName`과 같고 길이가 같아야 피보험자다. 아니면 그 보장은 빼고, 남은 특약이 없는 계약은 `skipped.notInsured`로 센다.
  - 실손 계약 `resActualLossContractList`의 보장은 `resType`·보장명에 '상해'가 있으면 `SIL_01`, 아니면 `SIL_03`. `amount`는 보장금액 숫자.
  - 실손 지급 `resActualLossPaymentList[].resDetailList[]`는 `{insurerName, accidentDate:<resOccurDateTime 앞 8자리 → YYYY-MM-DD>, paidDate, amount, description: resReasonForPayment}`. `resJudgeResult`에 '부지급'이 있으면 뺀다.
  - `resActualLossPaymentList` 키가 없으면 `payments:null`, `[]`이면 `[]`.
  - `policyId`는 `credit4u:<회사>|<증권번호>|<시작일>`로 안정적이어야 한다(같은 입력 → 같은 id).
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: 커밋** `feat(shared): 내보험다보여 CODEF 응답을 계약·실손 지급으로`

### Task 4: DB — 조회 링크와 결정 묶음

**Files:**
- Create: `back/db/migrations/00NN_m9_unclaimed_link.sql` (NN = main 마지막 + 1)
- Test: `back/db/test/m9-unclaimed-link.test.ts` (기존 `fixtures-m9.ts`·`harness.ts` 방식)

**Interfaces:**
- Produces(테이블·함수, API가 이 이름을 쓴다):
  - `app.file_purpose`에 `'unclaimed_input'`, `'unclaimed_decisions'` 추가(`ALTER TYPE … ADD VALUE`, 0020 방식).
  - `app.unclaimed_status` enum `('pending','opened','submitted','expired','revoked','locked')`.
  - `app.unclaimed_request`: `id, tenant_id, customer_id, token_hash bytea UNIQUE (32바이트), attempts, max_attempts DEFAULT 5, verified_at, status, expires_at, opened_at, submitted_at, input_file_id, codef_calls jsonb DEFAULT '{}', created_by, created_at`.
    - `FK (tenant_id, customer_id) → app.customer`, `FK (tenant_id, input_file_id) → app.file_object`.
    - 열린 링크는 고객당 하나: `UNIQUE INDEX … (customer_id) WHERE status IN ('pending','opened')`.
    - `CHECK (status <> 'submitted' OR (verified_at IS NOT NULL AND input_file_id IS NOT NULL))`.
  - `app.unclaimed_decision_set`: `tenant_id, customer_id PK, file_id, version int, updated_by, updated_at`.
  - 공개 함수(SECURITY DEFINER, `sigreq_*`와 같은 모양):
    - `app.unclaimed_open(bytea) → (status, customer_name_masked, expires_at, remaining_attempts, verified)`
    - `app.unclaimed_verify(bytea, date) → (ok, status, remaining_attempts)`. 고객 `birth_date`와 비교한다.
    - `app.unclaimed_recipient_keys(bytea) → (tenant_id, generation, device_key_id, alg, public_key)`. 링크 발급자(`created_by`)의 현재 세대 active 기기 키.
    - `app.unclaimed_count_call(bytea, p_api text, p_two_way boolean) → void`. 확인된 열린 링크가 아니거나 상한(1차 3·2way 10)을 넘으면 예외. 지나면 `codef_calls`를 1 올린다.
    - `app.unclaimed_submit(bytea, p_data_key_id uuid, p_generation int, p_wraps jsonb, p_file jsonb) → void`. data_key(created_by `customer_link`, 소유자 = `created_by`) + wraps + `file_object`(purpose `unclaimed_input`, 소유자 = `created_by`) 등록 → 링크 `submitted`.
  - 감사는 `unclaimed_open`·`unclaimed_verify`(실패 포함)·`unclaimed_submit`만 남긴다(`audit.append`, 액터 `customer_link`).
- [ ] **Step 1: 실패하는 테스트 작성**
  - 링크 생성(bz_app, 설계사 컨텍스트) → open → verify 틀림 4회 + 맞음 → verified.
  - 5회 틀리면 `locked`, 이후 모든 함수가 예외.
  - `expires_at` 지난 링크의 open은 `expired`.
  - verify 전 `count_call`은 예외.
  - `count_call('medical', false)`는 3회까지 되고 4회째 예외.
  - submit 뒤 open·count_call·submit은 예외.
  - 다른 테넌트 설계사는 `unclaimed_request`를 보지 못한다(RLS).
  - `unclaimed_decision_set`을 `UPDATE … WHERE version = $v`로 바꾸면 version이 1 오른다. 어긋난 version은 0행이다.
  - 같은 고객에 열린 링크 두 개는 23505.
- [ ] **Step 2: 실패 확인.** `pnpm exec vitest run back/db/test/m9-unclaimed-link.test.ts`
- [ ] **Step 3: 마이그레이션 작성.** 0015의 정책(`internal_customer_link`)·`sigreq_public_ctx`·소유자 변경 DO 블록을 따른다. 새 테이블 RLS(설계사는 같은 조직 + 가시성은 고객 가시성 함수와 같은 규칙)와 `bz_app` 칼럼 GRANT를 넣는다.
- [ ] **Step 4: 통과 확인.** `back/db/test/invariants.test.ts`도 같이 돌린다.
- [ ] **Step 5: 커밋** `feat(db): 미청구 조회 링크·결정 묶음(00NN)`

### Task 5: CODEF 클라이언트와 설정

**Files:**
- Create: `back/api/src/adapters/codef/client.ts`
- Modify: `back/api/src/config.ts` (환경 변수 4개, `_FILE` 목록), `back/api/src/auth/config.ts` (`codef?: CodefClient`), `back/api/src/server.ts` (조립), `infra/compose/.env.example` (이름만, 값 없음)
- Test: `back/api/test/adapters/codef.test.ts`, `back/api/test/config.test.ts`(기존에 추가)

**Interfaces:**
- Produces:

```ts
export type CodefApi = 'medical' | 'insurance' | 'register';
export interface CodefResult { code: string; message: string; extraMessage: string; data: unknown; }
export interface CodefClient {
  readonly publicKey: string;                       // base64 DER
  call(api: CodefApi, body: Record<string, unknown>): Promise<CodefResult>;
}
export class CodefError extends Error { constructor(readonly reason: 'auth' | 'http' | 'format' | 'timeout') }
export class HttpCodefClient implements CodefClient {
  constructor(opts: { clientId: string; clientSecret: string; env: 'demo' | 'prod'; publicKey: string;
    fetchImpl?: typeof fetch; now?: () => number; timeoutMs?: number /* 기본 300_000 */ });
}
```

- 경로 표:
  - `medical` → `/v1/kr/public/hw/hira-list/my-medical-information`
  - `insurance` → `/v1/kr/insurance/0001/credit4u/contract-info`
  - `register` → `/v1/kr/insurance/0001/credit4u/register`
- 토큰은 만료(`expires_in`) 1분 전까지 메모리에 둔다.
- `CodefError` 메시지에는 이유만 둔다(본문·입력값 금지).

- [ ] **Step 1: 실패하는 테스트 작성**(가짜 `fetchImpl`)
  - 첫 호출이 토큰을 받고(Basic 헤더 = base64(`id:secret`)), 두 번째 호출은 토큰을 다시 받지 않는다.
  - 만료가 지나면 다시 받는다.
  - 응답 본문 `encodeURIComponent(JSON.stringify({result:{code:'CF-00000',message:'성공'},data:{a:1}}))`가 `{code:'CF-00000', data:{a:1}}`로 풀린다.
  - `prod`는 `api.codef.io`, `demo`는 `development.codef.io`.
  - HTTP 500은 `CodefError('http')`. 그 메시지에 요청 본문의 `identity` 값이 들어 있지 않아야 한다.
  - config 테스트: 네 값이 없으면 `codef` undefined, 두 개만 있으면 시작 거부(짝 검사).
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: 커밋** `feat(api): CODEF 클라이언트와 설정`

### Task 6: API — 링크·중계·제출·결정 경로

**Files:**
- Create: `back/api/src/modules/unclaimed/routes.ts`, `back/api/src/modules/unclaimed/index.ts`
- Modify: `back/api/src/app.ts`(또는 모듈 등록 위치, signing 등록 옆), `back/api/src/modules/files/routes.ts`(`PURPOSES`에 `'unclaimed_decisions'`), 권한 표(`permit` 키 `unclaimed.read`·`unclaimed.write`를 rbac 시드에 추가하는 곳 — `rbac-seed.test.ts`가 보는 파일)
- Regenerate: `node tooling/verify/generated.mjs openapi` → `node tooling/verify/generated.mjs codegen`
- Test: `back/api/test/unclaimed.test.ts`

**Interfaces:**
- 설계사(로그인·조직):
  - `POST /v1/customers/:id/unclaimed-links` → 201 `{ requestId, link: \`${webBaseUrl}/unclaimed#t=<토큰>\`, expiresAt }`. 고객 생년월일이 없으면 400 `customer_birth_date_required`, 기기 키가 없으면 409 `planner_keys_missing`, 열린 링크가 있으면 409 `link_open`.
  - `GET /v1/customers/:id/unclaimed-links` → `{ items: [{ id, status, expiresAt, openedAt, submittedAt, inputFileId }] }` (최신순)
  - `POST /v1/unclaimed-links/:id/revoke` → 204
  - `GET /v1/customers/:id/unclaimed-decisions` → `{ fileId: string | null, version: number }`
  - `PUT /v1/customers/:id/unclaimed-decisions` body `{ fileId, version }` → `{ version }`. version이 어긋나면 409 `version_conflict`. 파일은 purpose `unclaimed_decisions`이고 호출자 소유여야 한다.
- 고객(`/v1/public/unclaimed/*`, 로그인 없음, 토큰은 본문):
  - `open {token}` → `{ status, customerName, expiresAt, remainingAttempts, verified, codefPublicKey }`
  - `verify {token, birthDate}` → `{ ok, status, remainingAttempts }`
  - `medical`·`insurance`·`register` `{token, input: Record<string, unknown>}`와 각 `…/2way` `{token, input}` → `{ code, message, extraMessage, data }`. 서버는 `organization`을 고정값으로 덮어쓴다(`0020`/`0001`/`0001`). `medical`은 `startDate`·`endDate`도 서버가 정한다.
  - `keys {token}` → `{ tenantId, generation, keys: [{ deviceKeyId, alg, publicKey }] }`
  - `submit {token, dataKey, file: { cipher: B64, sizeBytes, sha256Cipher }}` → `{ status: 'submitted' }`. 저장소 먼저, 실패 처리는 signing submit과 같다.
- 중계 경로 순서: `publicLimit` → `unclaimed_count_call` → `codef.call`. codef가 없으면 503 `codef_unconfigured`. `CodefError`는 502 `codef_failed`(이유만).

- [ ] **Step 1: 실패하는 테스트 작성**(`startTestApp`에 가짜 `CodefClient` 주입, signing.test.ts 방식)
  - 설계사가 링크 발급 → 공개 open → verify(틀림/맞음).
  - verify 전 medical은 400 `link_unusable`.
  - verify 뒤 medical은 가짜가 받은 body의 `organization === '0020'`, 응답 그대로.
  - medical 4회째는 `link_unusable`.
  - keys → `encryptBytesForRecipients`와 같은 방식(crypto-core `createDataKey`·`wrapDek`·`encryptField`)으로 봉투를 만들어 submit → 200. 설계사 `GET unclaimed-links`의 `inputFileId`로 `downloadFileContent`가 암호문을 준다.
  - submit 뒤 medical·submit은 `link_unusable`.
  - 다른 설계사 고객에 링크 발급은 404/403.
  - codef 미주입 앱에서 medical은 503 `codef_unconfigured`.
  - 결정: 파일 등록(purpose `unclaimed_decisions`) → PUT version 0 → 1. 같은 version 0으로 다시 PUT하면 409.
  - 누출: 테스트 로거로 모은 로그 전체에 입력 `identity`('9001011234567' 가짜)·`password` 문자열이 없다. 중계 응답 헤더 `cache-control`이 `no-store`다.
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현.** signing routes의 `Token`·`publicLimit`·`settle`·`callDb`·submit 정리 로직을 같은 모양으로 쓴다. 공통으로 뺄 수 있으면 `back/api/src/modules/signing`과 공유 도우미로 뽑지 말고 그대로 둔다(범위 밖 리팩터링 금지).
- [ ] **Step 4: 생성물 갱신 후 통과 확인.** openapi·codegen 재생성, `pnpm exec vitest run back/api/test/unclaimed.test.ts back/api/test/openapi.test.ts back/api/test/rbac-seed.test.ts`
- [ ] **Step 5: 커밋** `feat(api): 미청구 조회 링크·CODEF 중계·암호화 제출·결정 묶음`

### Task 7: AGENTS.md §5 예외

**Files:**
- Modify: `AGENTS.md` §5 (팩스 예외 아래)

- [ ] **Step 1: 문단 추가.** 내용은 다음과 같다.
  - "예외 둘: 미청구 조회 CODEF 중계(`/v1/public/unclaimed/{medical,insurance,register}`, 2026-12-08 결정)."
  - 고객이 링크로 입력한 값을 CODEF로 넘기고 응답을 돌려줄 뿐 저장하지 않는다.
  - 비밀번호·주민번호 뒷자리는 고객 브라우저가 CODEF 공개키로 RSA 암호화한다. 단 심평원 `identity`(주민번호 13자리)는 평문으로 서버 메모리를 지난다.
  - 요청·응답·입력값을 디스크·로그·오류·감사에 싣지 않는다.
  - 저장하는 것은 고객 브라우저가 설계사 기기 키로 암호화한 엔진 입력뿐이다.
  - 이 경로를 다른 용도로 넓히지 않는다.
- [ ] **Step 2: 커밋** `docs(agents): CODEF 중계 보안 예외(미청구 조회 링크)`

### Task 8: 고객 화면 `/unclaimed#t=…`

**Files:**
- Create: `front/web/src/features/unclaimed/UnclaimedPublicPage.tsx`, `front/web/src/features/unclaimed/publicApi.ts`(sign/api.ts처럼 fetch), `front/web/src/features/unclaimed/model/customerFlow.ts`(순수 상태 기계), `front/web/src/features/unclaimed/components/CustomerSteps.tsx` + `.module.css`, `front/web/src/features/unclaimed/index.ts`
- Modify: `front/web/src/app/routes.tsx` (`/sign` 옆에 `/unclaimed`)
- Test: `front/web/test/unclaimed-customer-flow.test.ts`(상태 기계), `front/web/test/unclaimed-public-page.test.tsx`(렌더)

**Interfaces:**
- Consumes: Task 1 `encryptRsaPkcs1`, Task 2·3 어댑터, Task 6 공개 경로, `@inzent/shared`의 `createCoverageMatcher`·보장 마스터(보장분석 기능이 쓰는 것과 같은 것), `front/web/src/platform/keystore`의 `encryptBytesForRecipients`·`envelopeBytes`·`sha256Hex`.
- Produces: 제출 JSON 모양(설계사 화면이 읽는다). `customerFlow.ts`가 export한다.

```ts
export interface UnclaimedSubmission {
  version: 1;
  fetchedAt: string;                     // ISO
  medical: { visits: MedicalVisit[]; procedures: MedicalProcedure[]; dataRange: { from: string; to: string } };
  insurance: { policies: UnclaimedPolicy[]; payments: PaidRecord[] | null; skipped: { notInsured: number; unmatchedRiders: number } };
}
```

- 상태 기계: `verify → medical(입력 → 승인 대기) → insurance(로그인 | 가입) → secure(보안문자) → sms|pass → ready → submitted`, 그리고 오류 상태.
  - 각 CODEF 응답의 `code`·`data.continue2Way`·`data.extraInfo`로 다음 단계를 고른다.
  - `CF-00000`이면 바로 다음 API로 간다.
- 입력값 처리:
  - 비밀번호와 주민번호 뒷자리(내보험다보여 `identityEncYn:'Y'`)는 `encryptRsaPkcs1(codefPublicKey, …)`로 보낸다.
  - 심평원 `identity`는 13자리 그대로 보낸다(스펙 §4.2).
  - 아이디·비밀번호 규칙은 Global Constraints 값으로 먼저 검사한다.
- CODEF 오류 코드 안내 표는 `model/codefMessages.ts`에 둔다. `CF-12827`·`CF-12831`·`CF-12100`·`CF-13000`·`CF-12837`과 시간 초과·취소, 나머지는 "잠시 뒤 다시 시도해 주세요".

- [ ] **Step 1: 상태 기계 테스트 작성**
  - 1차 `CF-03002` + `extraInfo.commSimpleAuth`이면 '승인 대기'로 간다. [승인했어요]를 누르면 2way 입력이 `{simpleAuth:'1', is2Way:true, twoWayInfo:{jobIndex,threadIndex,jti,twoWayTimestamp}}`가 된다.
  - 내보험다보여 1차 `extraInfo.reqSecureNo`이면 '보안문자'로, 다음 `reqSMSAuthNo`이면 'SMS'로 간다.
  - 첫 응답이 `CF-00000`이면 바로 'ready'로 간다.
  - `CF-12827`이면 로그인 단계로 돌아가고 안내 문구를 띄운다.
  - 실패 확인 → 구현 → 통과.
- [ ] **Step 2: 페이지 렌더 테스트**
  - `#t=` 없으면 "링크가 올바르지 않습니다".
  - open이 verified=false면 생년월일 입력이 보인다.
  - 제출 완료 문구가 Global Constraints 그대로 보인다.
- [ ] **Step 3: 구현**
  - 보안문자 이미지는 `data:image/png;base64,…`로 보여 준다(CSP `img-src data:` 허용 확인함).
  - 휴대폰 화면 폭을 기준으로 한다.
- [ ] **Step 4: 통과 확인.** `pnpm exec vitest run front/web/test/features/unclaimed/`, `pnpm --filter @inzent/web typecheck`
- [ ] **Step 5: 커밋** `feat(web): 미청구 조회 고객 링크 화면`

### Task 9: 설계사 화면 `/customers/:id/unclaimed`

**Files:**
- Create: `front/web/src/features/unclaimed/UnclaimedPage.tsx`, `api.ts`(RTK Query 주입: 링크 발급·목록·회수, 결정 GET/PUT), `flows.ts`, `model/decisions.ts`(순수: 결정 묶음 ↔ `dismissedKeys`, 토글), `components/LinkPanel.tsx`·`ResultLists.tsx`·`CandidateCard.tsx` + 모듈 CSS
- Modify: `front/web/src/app/routes.tsx`(`customers/:id/unclaimed`), `front/web/src/features/customers/components/RecordPanels.tsx` 또는 고객 상세 화면 동작 버튼 자리([미청구 보험금 찾기] 링크), `front/web/src/features/claims/components/ClaimEdit.tsx`(쿼리 `insurer`·`accidentDate` 프리필 — 아는 값만, 없으면 무시)
- Test: `front/web/test/unclaimed-decisions.test.ts`, `front/web/test/unclaimed-page.test.tsx`, ClaimEdit 프리필 테스트(기존 청구 편집 테스트 파일에 추가)

**Interfaces:**
- Consumes:
  - Task 6 설계사 경로와 `downloadFileContent`·`GET /files/:id/key`(`decryptWithDevice`).
  - claims `uploadEncryptedFile` 흐름의 모양. purpose `'unclaimed_decisions'`를 받도록 `FilePurpose`를 넓히거나 같은 순서의 함수를 unclaimed `flows.ts`에 둔다. 다른 feature 내부를 import 하지 않는다. claims `index.ts`가 내보내지 않으면 복사가 아니라 `platform`의 도우미를 쓴다.
  - `findUnclaimed`, Task 8 `UnclaimedSubmission`.
- 결정 모양: 스펙 §4.3 그대로.
- 동작:
  - [해당 없음]은 결정을 `not_applicable`로 저장하고, 목록을 `dismissedKeys`로 다시 판정한다. "해당 없음 K건"을 펼쳐 [되돌리기]할 수 있다.
  - [청구]는 결정을 `claim`으로 저장하고 `/claims/new?customerId=&insurer=<insurerName>&accidentDate=<event.date>`로 간다. 다시 열면 카드에 "청구 작성함" 배지가 붙는다.
  - 결정 저장 순서: 파일 등록·업로드 → PUT. 409면 다시 읽어 합친 뒤(키 단위, 내 변경 우선) 한 번 더 PUT한다.
- 화면 구성:
  - 링크 패널: 상태별 문구, [링크 만들기]·[복사]·QR(`qrcode` `toDataURL`)·[회수].
  - 결과: 최신 `submitted` 링크의 `inputFileId`를 복호화해 판정한다. 기준일은 오늘이다.
  - `paymentCheck === 'unavailable'`이면 "지급 내역을 받지 못해 실손은 판정하지 않았습니다"를 표시한다.
  - 접힌 영역 셋: "해당 없음", "판정하지 못한 특약", "제외된 건".
- [ ] **Step 1: `model/decisions.ts` 테스트**
  - 빈 묶음 + `not_applicable` 토글 → `dismissedKeys`에 그 key.
  - 되돌리기 → 빠진다.
  - 합치기(409): 서버 묶음 {a:claim} + 내 변경 {b:not_applicable} → 둘 다.
  - 실패 확인 → 구현 → 통과.
- [ ] **Step 2: 페이지 테스트**(RTK Query 가짜 응답, 복호화 도우미는 모듈 mock)
  - 제출본이 있으면 두 목록 제목과 버튼 이름이 Global Constraints 그대로다.
  - [해당 없음]을 누르면 그 카드가 목록에서 빠지고 PUT이 한 번 불린다.
  - [청구]는 위 URL로 이동한다.
  - ClaimEdit 프리필: `?insurer=가나손해보험&accidentDate=2024-05-15`가 사고일·보험사 칸에 들어간다.
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인.** `pnpm exec vitest run front/web/test/features/unclaimed/`, 청구 편집 테스트, `pnpm --filter @inzent/web typecheck`, `pnpm exec eslint front/web/src/features/unclaimed`
- [ ] **Step 5: 커밋** `feat(web): 미청구 보험금 찾기 설계사 화면(링크·두 목록·청구/해당 없음)`

### Task 10: 전체 검증

- [ ] **Step 1:** `pnpm verify`. lint·format·typecheck·test·생성물 일치·웹 빌드 CSP가 모두 통과해야 한다.
- [ ] **Step 2:** 실패한 것만 고쳐 커밋한다. 통과하지 않은 것을 통과했다고 적지 않는다.
- [ ] **Step 3:** 데모 키로 실제 호출하는 점검은 사람에게 넘긴다(주민번호·비밀번호 입력). 남은 확인 항목(스펙 §9)을 보고에 적는다.
