# TASK-083 / FN-070 약관·처리방침·위탁 동의 버전 관리(S07) — 구현 메모

## 변경
- DB `0027_m9_legal_acceptance.sql`: `ref.consent_document.body_text`(+ `body_sha256 = sha256(본문)` CHECK), 문서 버전 불변 트리거(바꿀 수 있는 것은 `retired_at`뿐), `app.user_legal_acceptance`(계정 단위, RLS 본인만 SELECT·INSERT, `accepted_at`은 DB now(), UPDATE·DELETE 권한 없음, 시행 중 설계사용 문서만 허용하는 트리거).
- 시드: `data/legal/<type>/v0.json` 3종(초안, 법률 검토 전). shared `SeedLegalDocumentSchema`·`validateSeedFiles`(서비스 이용약관 본문에 "키 분실 시 민감정보 복구 불가"·"웹 코드 공급망" 필수), jobs `seed:import`가 넣는다(이미 있는 버전 내용이 다르면 실패 → 새 버전 파일).
- shared `resolvePlannerLegal`(consents/legal.ts): 유형별 현재 문서, 마지막 `requiresReconsent` 버전 이후 동의가 있으면 충족.
- API `modules/legal`: `GET /v1/legal/documents`·`GET /v1/legal/documents/{id}`(공개), `GET /v1/me/legal`, `POST /v1/me/legal/acceptances`. `GET /v1/me`에 `legalPending`. 문서 `docs/api/legal.md`.
- 웹 `features/legal`: 공개 `/legal/:type`(버전 선택, 필수 안내 2가지), `RequireAuth`가 `me.legalPending`이면 `LegalConsentGate`(전부 체크해야 동의, 동의 후 `/me` 다시 받음). 가입 화면에 약관 링크.

## 결정(추천 채택)
- 본문은 객체 저장소가 아니라 DB `body_text`(공개 문서라 암호화 불필요, 해시 CHECK로 고정). 원천은 `data/legal` + `seed:import`(D-017 방식).
- 동의는 가입 API가 아니라 첫 로그인 게이트에서 받는다(auth signup·`signup_solo` DEFINER 함수를 건드리지 않음).
- (검토 M1 반영) 서버 강제: `requireTenant`(조직 업무 API 단일 관문, `plugins/tenant.ts` → `plugins/legal.ts`)가 동의(재동의) 전이면 `403 legal_pending`. `/me`·`/me/legal*`·`/auth/*`·공개 `/legal/*`·`/public/sign/*`은 이 관문을 지나지 않아 열려 있다. 문서가 하나도 없으면(시드 전) 막지 않는다(fail-open, 배포 runbook에 `seed:import` 필수). 요청당 쿼리 2건 추가(문서 수가 작아 캐시 없음).
- 웹: `baseQuery`가 `403 legal_pending`을 받으면 `/me`를 다시 받아(진행 중 1회 공유) 세션에 넣는다 → 열린 탭에서도 동의 화면이 뜬다.
- 감사 로그(audit.action_code) 추가 없음: 동의 행 자체가 append-only 근거.
- (검토 L4) 초안 규칙: 시드 `draft: true`(법률 검토 전) 버전 다음 버전은 `requiresReconsent: true`여야 한다(shared 시드 검증). 초안 v0에 받은 동의는 검토본 v1 동의로 이어지지 않는다. `draft`는 검증용이라 DB에 넣지 않는다.
- (검토 L3) 시드: 유형마다 `v<N>` 숫자 순서 = 시행 시각 엄격 증가. 조회 정렬 보조키는 숫자 버전(`length(version) desc, version desc`).
- (검토 L6) DB 트리거는 시행·미은퇴에 더해 '대체되지 않은 최신'(같은 유형에 더 늦게 시행된 미은퇴 문서 없음)만 허용 — API 선검사와 같은 범위. 0027은 아직 병합 전이라 파일을 직접 고쳤다.
- (검토 L2) 재동의 하한은 현재 문서 시행 시각까지만 본다(되돌린 개정은 무시).

## 남은 일
- 문구 법률 검토(v0 초안), 재위탁 업체명 확정 후 새 버전.
- 문서 목록 캐시(요청당 쿼리 부담이 보이면).
