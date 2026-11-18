# PR #17 feat/consents — 동의·위임 엔진(F06) 검수 (2026-11-18, code-reviewer)

결과: **FAIL (소규모 수정 1건 후 재검수)**. 근거: 기본 거부 원칙 위반 1건(차단). 나머지는 비차단.
대상: packages/shared/src/consents/{types,validate,status,readiness}.ts, test/consents.test.ts, test/poc/consents. 기준: scope-draft F06, schema ref.consent_document·app.consent_record, 기본 거부.

## 차단
- B1. 미래 시각 동의가 유효로 판정된다. `status.ts` resolveConsentStatus는 `grantedAt <= now`를 검사하지 않는다. 실행 확인: grantedAt=2027-01-01, now=2026-06-01 → `valid`. 청구 가능(`checkClaimConsents`)도 통과한다. 반대로 미래 시각 거부(granted=false)는 과거의 유효 동의를 가린다(최신=grantedAt 최대). 개선안: grantedAt > now 기록은 `invalid`(code `granted_in_future`)로 하거나 후보에서 제외하고 이슈로 알림. 실패 테스트부터 추가.

## 비차단
- N1. `validate.ts` 서명 증빙은 `!record.signatureId` 만 본다. 공백 문자열 `'  '`도 통과(실행 확인 valid). `collectedByUserId` 빈 값, `method`·`consentType` 런타임 값 검증 없음(DB 행을 그대로 넣을 때 CHECK가 보장하므로 API 계층 책임이면 README에 명시).
- N2. 철회는 기록의 `revokedAt` 필드만 본다. 별도 철회 이력(누가·언제·어떤 방법)은 모델에 없다. 개인정보보호법상 철회 접수 증빙은 TASK-044 설계에서 정할 것.
- N3. 구버전 동의 기본 유효, 모든 버전 은퇴 시에도 기본 유효(`status.ts` outdated 처리) — PR 본문에 공개되어 있고 옵션으로 막을 수 있다. [법률] 항목 참조.

## 경계 사례 (실행 확인)
- 철회 시각 == now → revoked, 만료 시각 == now → expired, 동의 시각 == now → valid. (>= 경계 일관, 방향은 막는 쪽)
- 같은 grantedAt·createdAt 동률 → 거부 우선. 당사자 0명 → ready=false. 날짜 불량 기록이 하나라도 있으면 invalid. 미등록 동의서 → 막음.
- 기본 거부: ready는 5종 전부 valid 일 때만 true. 변이(missing 필터를 완화) 시 테스트 4건 실패.

## 개인정보보호법 필수 기록 항목 대조
- 동의 시각: grantedAt 있음(필수 검증). 동의 방법: method 3종, 방법별 증빙(서명 ID/스캔 파일) 검증 있음. 수집자: collectedByUserId.
- 목적·수집 항목·보유기간: **기록 행에는 없다**. 동의서 버전(consent_document.body_sha256, body_object_key)이 가리키는 본문에 담기는 구조이며 엔진은 본문을 검증하지 않는다(설계상 의도, schema와 일치). 즉 "어떤 문구에 동의했는지"는 버전 ID로 재구성 가능하나, 본문에 4항목이 실제로 들어 있는지는 엔진이 보장하지 않는다. 보유기간은 `expiresAt` 선택값이고 기본은 무기한 유효 — 법률 확인 대상.
- 별도 동의(민감·고유식별 각각 분리 동의)는 종류별 기록으로 구현되어 구조상 충족.

## [법률 검토] 항목과 병합 영향 (PR 본문 4건)
| # | 확인 대상 | 병합 영향 | 추천 |
|---|---|---|---|
| 1 | 고객용 필수 5종이 법적으로 충분·정확한지 | 상수 한 곳(`CUSTOMER_CONSENT_TYPES`)이라 후속 수정 쉬움. 엔진은 미사용 상태 | 법률 확인 전이라도 병합 가능. v0 초안 표기 유지 |
| 2 | 새 버전 후 구버전 동의 유효 여부(`requireCurrentVersion` 기본 false) | 호출처가 생기면 청구 가능 판정이 달라짐 | 기본을 true(최신 버전 필수)로 바꿀 것을 추천(애매하면 막는다 원칙). 법률 답이 올 때까지 TASK-044에서 명시 설정 |
| 3 | 기본 유효기간 없음(보유기간 미기록) | 무기한 유효 동의가 생김 | 병합 영향 낮음. 보유기간(동의서 본문 항목)·`expiresAt` 필수화 여부는 법률 답변 후 TASK-044에서 |
| 4 | 시각 오프셋 없으면 KST | `time/kst.ts`·#18과 같은 규칙, 동작 일치 | 규칙 유지 권장, 병합 후 #20·#21의 `time/kst.ts`로 통합 |
요약: 4건 모두 병합을 막는 사유는 아니다(순수 함수, 호출처 없음). 병합 조건은 B1 수정.

## shared 경계
- 내부 패키지 import 없음(R2 준수), 표현 코드 없음. PoC는 test/poc 하위. 공개 API 추가(consents export, `Consent`/`consent` 접두)이며 PR 본문에 이유 명시 — osqtr 판단 대상. index.ts 1줄 추가(다른 PR과 같은 줄 충돌은 판정 제외, 사실만 기록).
- `parseConsentTime`은 `time/kst.ts` parseKstTime과 동일 구현의 중복(#20·#21도 kst.ts를 추가). 병합 후 통합 필요(PR 주석에 명시됨).

## 검증(실행)
- worktree `scratchpad/pr17`: `vitest run packages/shared/test/consents.test.ts` 34 passed. `vitest run packages/shared` 4 files 148 passed. `tsc --noEmit`(shared) 0, `eslint packages/shared` 0. PoC 빌드·smoke는 미검증.
- 변이(원복함): 철회 `<=`→`<` 1건 실패, 만료 `<=`→`<` 2건, 동률 거부 우선 반전 1건, 당사자 0명 허용 1건, missing 필터 완화 4건 → 테스트가 실패를 잡음.
- 프로브: 미래 grantedAt valid(결함), 공백 signatureId valid.
