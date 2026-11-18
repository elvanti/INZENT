# 동의·위임 엔진 설계 (F06)

상태: 승인됨(2026-11-17, 사용자) · 브랜치 `feat/consents`

## 의도
청구 대리의 첫 단계 "위임 확보"(scope-draft §1 ①)를 코드로 판정한다. 고객이 어떤 동의를 언제·어떤 방법으로 줬는지 기록을 검증하고, 청구 전에 당사자별로 필요한 동의가 모두 유효한지 알려 준다. DB(TASK-040·044)가 아직 없으므로 `plan/schema.md`의 `ref.consent_document`·`app.consent_record` 행 모양을 입력으로 받는 순수 함수로 만들어 두고, DB·API가 생기면 그대로 연결한다.

## 목표
1. 기록 검증: `method`별 증빙(in_person_signature·untact_link → `signature_id`, paper_upload → `evidence_file_id`), 날짜 순서(`granted_at` ≤ `expires_at`, `granted_at` ≤ `revoked_at`), 문서 유효 기간 안에서 받았는지.
2. 상태 판정: (고객, 동의 종류)별 최신 기록 기준 `valid | revoked | expired | refused | missing`, 구버전 문서면 `outdated` 경고.
3. 청구 가능 점검: 당사자(고객 ID 목록)마다 고객용 5종(`collect_use, unique_id, sensitive, third_party, claim_delegation`)이 모두 유효한지, 빠진 항목과 이유.
4. 만료 임박 목록: 기준 일수 안에 `expires_at`이 오는 유효 동의.
5. 종류 상수 8종(설계사용 `planner_terms, privacy_policy, processing_entrustment` 포함), 고객용·설계사용 구분 상수.

## 비목표
- DB 저장·API·화면 통합(TASK-044), 동의서 본문·PDF 생성(F12), 서명 자체(F10, 다음 엔진).
- 법적 판단(어떤 동의가 법적으로 필요한지). 필수 5종은 scope F06 정의를 따른 것이며 [법률·보안 검토].

## 반목표
- 동의가 없는데 "청구 가능"으로 나오는 것. 판정이 애매하면 막는 쪽(missing/invalid)으로.
- 민감정보(주민번호 등)를 입력으로 받는 것. 엔진은 ID·날짜·종류만 다룬다.

## 결정 사항
- 새 버전이 나와도 옛 버전 동의는 유효(`outdated` 경고). 옵션 `requireCurrentVersion`(기본 false)이 켜지면 구버전은 무효 처리. [법률·보안 검토]로 PR에 표시.
- 만료는 기록의 `expires_at`만 사용, 기본 유효기간 없음.
- 최신 기록 = `granted_at`이 가장 늦은 기록(동률이면 `created_at`). 그 기록이 `granted=false`면 refused, `revoked_at ≤ now`면 revoked.

## 접근 방식
- (채택) `packages/shared/src/consents` 순수 함수 + vitest, PoC `test/poc/consents`. 기존 엔진(#6~#15)과 같은 형태라 리뷰·통합 비용이 가장 낮다.
- (기각) API 모듈로 바로 작성: DB·`apps/api` 골격(TASK-014) 없음.
- (기각) 템플릿 DSL에 동의 조건 내장: 템플릿 엔진(TASK-060) 범위를 바꾸므로 별도 결정이 필요.

## 빌더 재량
- export 이름은 `consent` 접두로 충돌 방지(메모: #7/#9 충돌 전례).
- 에러·경고 메시지는 한국어 코드+문구(템플릿 엔진 messages.ts 관례).
