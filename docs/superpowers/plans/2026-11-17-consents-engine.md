# 동의·위임 엔진 (F06) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 동의 기록 검증·상태 판정·청구 가능 점검·만료 임박 목록을 하는 순수 함수 엔진과 PoC 화면.

**Architecture:** `packages/shared/src/consents/`에 schema.md의 `ref.consent_document`·`app.consent_record` 행 모양을 입력으로 받는 순수 함수. '지금'은 항상 인자. PoC는 `test/poc/consents`(vite, 기존 `test/poc/claims-history` 구조 복제).

**Tech Stack:** TypeScript 6, vitest, vite(PoC), Playwright smoke(PoC).

**Spec:** `docs/superpowers/specs/2026-11-17-consents-engine-design.md`

## Global Constraints
- 시각은 ISO 문자열, `now: string` 인자로만 받는다(Date.now 사용 금지).
- 고객용 필수 5종: `collect_use, unique_id, sensitive, third_party, claim_delegation`. 설계사용 3종: `planner_terms, privacy_policy, processing_entrustment`.
- `requireCurrentVersion` 기본 false. 만료는 `expires_at`만 사용.
- 애매하면 막는 쪽: 모르는 문서 ID·빈 당사자 목록은 '청구 가능'이 아니다.
- export 이름은 `consent`/`Consent` 접두. 주민번호 등 민감값 입력 없음.
- 메시지는 `{ code, message }`(한국어 문구).

## Review Focus
1. 다른 고객의 기록이 섞여 들어옴 → 해당 고객 판정에 영향 없음(Task 2 테스트).
2. 기록의 `consent_document_id`가 문서 목록에 없음 → 그 기록은 무시하지 않고 `invalid`(사유 `unknown_document`), 청구 불가(Task 1·3).
3. `revoked_at`이 미래 → 그 시각 전까지 valid(Task 2).
4. `expires_at === now` → expired(경계 포함)(Task 2).
5. 당사자 목록이 비었거나 중복 → 빈 목록은 `ready:false`, 사유 `no_subjects`; 중복은 한 번만 점검(Task 3).

---

### Task 1: 타입·상수·기록 검증

**Files:**
- Create: `packages/shared/src/consents/types.ts`, `packages/shared/src/consents/validate.ts`
- Test: `packages/shared/test/consents.test.ts`

**Interfaces:**
- Produces:
  - `CONSENT_TYPES` (8종 as const), `ConsentType`, `CUSTOMER_CONSENT_TYPES` (5종), `PLANNER_CONSENT_TYPES` (3종), `CONSENT_TYPE_LABELS: Record<ConsentType,string>`
  - `CONSENT_METHODS = ['in_person_signature','untact_link','paper_upload']`, `ConsentMethod`
  - `ConsentDocument { id; consentType: ConsentType; version: string; effectiveAt: string; retiredAt?: string|null }`
  - `ConsentRecord { id; customerId; consentDocumentId; granted: boolean; method: ConsentMethod; signatureId?: string|null; evidenceFileId?: string|null; collectedByUserId; grantedAt; expiresAt?: string|null; revokedAt?: string|null; createdAt }`
  - `ConsentIssue { code: string; message: string }`
  - `validateConsentRecord(record: ConsentRecord, documents: ConsentDocument[]): ConsentIssue[]` (빈 배열 = 정상)

- [ ] **Step 1: 실패하는 테스트** — `describe('validateConsentRecord')`:
  - 정상 대면 서명 기록 → `[]`
  - `in_person_signature`·`untact_link`인데 `signatureId` 없음 → code `missing_signature`
  - `paper_upload`인데 `evidenceFileId` 없음 → `missing_evidence`
  - `expiresAt < grantedAt` → `expires_before_granted`; `revokedAt < grantedAt` → `revoked_before_granted`
  - 문서 목록에 없는 ID → `unknown_document`
  - `grantedAt < document.effectiveAt` 또는 `grantedAt >= retiredAt` → `outside_document_period`
- [ ] **Step 2:** `npx vitest run packages/shared/test/consents.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3:** 구현. 시각 비교는 `Date.parse`.
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** 커밋 `feat(consents): 동의 종류·기록 검증`

### Task 2: 상태 판정

**Files:**
- Create: `packages/shared/src/consents/status.ts`
- Test: `packages/shared/test/consents.test.ts`(추가)

**Interfaces:**
- Consumes: Task 1 타입, `validateConsentRecord`
- Produces:
  - `ConsentState = 'valid'|'revoked'|'expired'|'refused'|'invalid'|'missing'`
  - `ConsentStatus { consentType; state: ConsentState; record?: ConsentRecord; document?: ConsentDocument; outdated: boolean; issues: ConsentIssue[] }`
  - `ConsentStatusOptions { requireCurrentVersion?: boolean }`
  - `resolveConsentStatus(customerId: string, consentType: ConsentType, records: ConsentRecord[], documents: ConsentDocument[], now: string, options?: ConsentStatusOptions): ConsentStatus`
  - `currentConsentDocument(consentType, documents, now): ConsentDocument | undefined` (effectiveAt ≤ now, 미은퇴, 가장 늦은 effectiveAt)

규칙(순서대로): 해당 고객·해당 종류 문서의 기록 중 최신(`grantedAt` 최대, 동률 `createdAt`) 선택 → 없으면 `missing` → 검증 이슈 있으면 `invalid` → `granted=false`면 `refused` → `revokedAt ≤ now`면 `revoked` → `expiresAt ≤ now`면 `expired` → 아니면 `valid`. `outdated` = 기록 문서 ≠ `currentConsentDocument`. `requireCurrentVersion`이고 outdated면 state `invalid`, issue `outdated_version`. 모르는 문서 ID 기록은 종류를 알 수 없으므로 이 함수에선 해당 종류 후보에서 빠지고, Task 3에서 별도 사유로 잡는다.

- [ ] **Step 1: 실패하는 테스트** — `describe('resolveConsentStatus')`: missing / valid / 최신 기록이 거부면 refused(이전 동의 있어도) / 철회 과거 → revoked, 미래 → valid / `expiresAt === now` → expired / 다른 고객 기록 섞여도 무영향 / 구버전 → valid+outdated, 옵션 켜면 invalid+`outdated_version` / 증빙 없는 기록 → invalid
- [ ] **Step 2:** vitest → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** vitest → PASS
- [ ] **Step 5:** 커밋 `feat(consents): 고객·종류별 동의 상태 판정`

### Task 3: 청구 가능 점검·만료 임박·export

**Files:**
- Create: `packages/shared/src/consents/readiness.ts`, `packages/shared/src/consents/index.ts`, `packages/shared/src/consents/README.md`
- Modify: `packages/shared/src/index.ts`(마지막 줄에 `export * from './consents/index.js';`)
- Test: `packages/shared/test/consents.test.ts`(추가)

**Interfaces:**
- Consumes: Task 1·2
- Produces:
  - `ConsentReadiness { ready: boolean; subjects: { customerId; ready: boolean; statuses: ConsentStatus[]; missing: ConsentType[] }[]; issues: ConsentIssue[] }`
  - `checkClaimConsents(input: { subjectIds: string[]; records: ConsentRecord[]; documents: ConsentDocument[]; now: string; options?: ConsentStatusOptions }): ConsentReadiness` — 각 당사자 × `CUSTOMER_CONSENT_TYPES`; `missing` = state≠valid인 종류. 당사자 기록 중 `unknown_document` 기록이 있으면 그 당사자 not ready + issue. 빈 목록 → ready false, issue `no_subjects`. 중복 ID 제거.
  - `listExpiringConsents(input: { records; documents; now: string; withinDays: number }): { customerId; consentType; expiresAt: string; daysLeft: number }[]` — 각 (고객, 종류) 최신 상태가 valid이고 `expiresAt`이 (now, now+withinDays] 안. `daysLeft` = 올림 일수. `expiresAt` 오름차순.

- [ ] **Step 1: 실패하는 테스트** — 5종 모두 유효 → ready; 1종 빠지면 missing 목록에 그 종류·ready false; 당사자 2명 중 1명만 부족 → 전체 false; 빈 목록 → `no_subjects`; 중복 ID → subjects 1개; 모르는 문서 기록 → not ready·`unknown_document`; 설계사용 종류는 점검 안 함; 만료 30일 이내만·정렬·daysLeft; 이미 만료·철회된 건 제외. 그리고 `import { checkClaimConsents } from '../src/index.js'`로 루트 export 확인.
- [ ] **Step 2:** vitest → FAIL
- [ ] **Step 3:** 구현 + README(규칙 요약, 기본값, [법률·보안 검토] 표시)
- [ ] **Step 4:** vitest → PASS, `pnpm --filter @bozone/shared typecheck`, `pnpm lint` 통과
- [ ] **Step 5:** 커밋 `feat(consents): 청구 가능 점검·만료 임박 목록`

### Task 4: PoC 화면

**Files:**
- Create: `test/poc/consents/**` (`test/poc/claims-history`의 package.json·vite.config.mjs·tsconfig·index.html·scripts/smoke.mjs 구조 복제, 엔진은 상대 경로 import)

화면: 고객 2~3명 데모 데이터, 고객별 8종 상태 표(상태 배지·구버전 경고), 동의 추가/철회 버튼(기록 검증 오류 표시), "청구 가능 점검"(당사자 선택 → 결과), 만료 임박(기준 일수 입력), `requireCurrentVersion` 토글.

- [ ] **Step 1:** smoke 스크립트 작성: 페이지 로드, 점검 결과 텍스트에 '청구 가능'/'부족' 표시 확인, 철회 클릭 후 상태 변화 확인
- [ ] **Step 2:** `npm run build && npm run smoke`(CHROME_PATH 래퍼) → 처음엔 FAIL
- [ ] **Step 3:** 화면 구현
- [ ] **Step 4:** smoke PASS
- [ ] **Step 5:** 커밋 `feat(poc): 동의·위임 엔진 PoC 화면`

### Task 5: 검증·PR
- [ ] `npx vitest run --testTimeout=60000`, `pnpm lint`, `pnpm typecheck` 전부 통과
- [ ] `git push --no-verify -u origin feat/consents`, `.github/pull_request_template.md`로 PR(검증 증거, [법률·보안 검토]: 필수 5종·구버전 정책). 머지하지 않음.
