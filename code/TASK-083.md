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
- 서버 쪽 강제는 화면 게이트 + `/me.legalPending`까지. 다른 API를 막지는 않는다(남은 위험).
- 감사 로그(audit.action_code) 추가 없음: 동의 행 자체가 append-only 근거.

## 남은 일
- 문구 법률 검토(v0 초안), 재위탁 업체명 확정 후 새 버전.
- API 전역 강제(미동의 시 업무 API 403) 필요 여부 결정.
