# 기능정의서 v1.4 — 기능 목록(xlsx에서 생성한 읽기용 사본)

> 원본은 `bozone_기능정의서_v1.4.xlsx`. 셸 없는 에이전트가 읽도록 Master가 생성한다. 직접 고치지 말고 xlsx를 고친 뒤 다시 생성한다. 기능 ID는 xlsx의 [Auto] 수식(행 순번)과 같은 규칙으로 매겼다.

| ID | 대분류 | 중분류 | 기능명 | 화면 | 구분 | 우선순위 | 상태 | 비고/API |
|---|---|---|---|---|---|---|---|---|
| FN-001 | 공통/기반 | 개발 기반 | CI·실DB 검사·push 전 검사 | - | Server (API) | P1 (필수) | 완료 | TASK-004d·R14 · .github/workflows/ci.yml. R14 잡 분리(verify-common·front·back·db-postgres·integration) 54e42b6, verify-back 생성물 검사·mailpit digest 고정·pnpm audit --prod 3f810dd(R14-2·N5), 경계 lint·old-guard 0013592·9beefe0·ba38cde·c7308fd(R11b·R12o), NOLOGIN 허용·Node>=22.18 35f6eaf |
| FN-002 | 공통/기반 | API 서버 | API 골격·OpenAPI·로그 보호 | - | Server (API) | P1 (필수) | 완료 | TASK-014 · GET /v1/health · 75a5dd1: 5xx 로그에 status·errCode 평면 필드(응답은 internal_error 유지) |
| FN-003 | 공통/기반 | API 서버 | 서버 진입점·환경 설정 검증·DB 풀 분리 | - | Server (API) | P1 (필수) | 완료 | TASK-014·015 · back/api/src/server.ts. R40(dba6418, D-046) tsup 번들 dist/server.js, BZ_MIGRATIONS_DIR·BZ_DATA_DIR 주입. 객체 저장소·메일 어댑터는 FN-081 · R43(084fee6, osqtr): 비밀 파일 주입 <이름>_FILE, 운영 api의 MIGRATOR URL 거부. 환경변수 문서 7fca565 |
| FN-004 | 공통/기반 | DB | DB 마이그레이션·조직 격리(RLS) | - | Server (API) | P1 (필수) | 완료 | TASK-010~013 · back/db(PGlite·PG17). 0016(7b575b6, D-049 A3·A4·A5): device_enrollment·sensitive_reentry DROP, bump_version 통합. drizzle 정의 제품 코드 삭제 3b7997c. ERD 자동 생성 7471781(FN-079). 휴면 테이블(과금 4·excel_import_job·customer_bank_account·platform_staff) 유지(D-049 D4) · 0019_m9_idempotency_keys(93cd9dc, R17 osqtr): 부분 UNIQUE 4개, 실 PG 동시성 테스트. 0018 key_shred(4ebee55, FN-057), 0020 claim_transmission(8f677de, FN-065) |
| FN-005 | 공통/기반 | 보안 | 엄격 CSP·서드파티 0 검사 | - | App (UI/UX) | P1 (필수) | 완료 | TASK-097 · tooling/csp-check · R10 c513d87 경로 갱신, R13 2506204 SW navigateFallbackDenylist를 실제 경로 /v1로 |
| FN-006 | 공통/기반 | 디자인 시스템 | UI 컴포넌트 1차 | - | App (UI/UX) | P1 (필수) | 완료 | TASK-021 · front/ui (R10 c513d87로 packages/ui에서 이동) |
| FN-007 | 공통/기반 | 데이터·배치 | 시드 데이터 검증·가져오기 | - | Server (API) | P2 (권장) | 완료 | TASK-050·052 · back/jobs seed:import CLI(R44 f4953ab, --dir). D-045: data/+seed:import 유지, R48 ② 운영 데이터 작성 주체 결정 대기. 시드 스키마 확장 e0e48f7. 시드 내용은 FN-078 |
| FN-008 | 공통/기반 | 데이터·배치 | 아웃박스 디스패처·감사 체인 검증 배치 | - | Server (API) | P2 (권장) | 완료 | TASK-017·052 · back/jobs CLI(R44 f4953ab: migrate·bootstrap·seed:import·audit:verify·outbox:dispatch, 명령별 DB 역할 분리, D-029). d97cd5a 역할 검사 강화·감사 불일치 exit 3. R46 58bf950 outbox 프로덕션 생산자 0건·worker 비활성 권고 |
| FN-009 | 회원/인증 | 로그인 | 이메일 로그인·2단계 인증 | SCR-AUTH-001 | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/auth/login, /v1/auth/login/mfa · R39b(346c611): auth feature 정리 + RTK 이전 |
| FN-010 | 회원/인증 | 회원가입 | 이메일 회원가입(1인 조직 생성) | SCR-AUTH-002 | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/auth/signup |
| FN-011 | 회원/인증 | 계정 찾기 | 비밀번호 재설정 | SCR-AUTH-003 | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/auth/password-reset/request, /confirm · 메일 발송은 SMTP/Log 어댑터(R42 8ca12a1). 계정 열거 방지(R42-M1, D-051 ③) 구현 완료(4396813, osqtr): 메일 발송을 응답과 분리, 요청은 항상 즉시 202 |
| FN-012 | 회원/인증 | 세션 | 토큰 갱신·세션 복원·로그아웃 | - | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/auth/refresh, /v1/auth/logout |
| FN-013 | 회원/인증 | 2단계 인증 | TOTP 등록·복구 코드·재인증 | SCR-SEC-001 | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/auth/totp/setup, /confirm, /verify |
| FN-014 | 회원/인증 | 초대 | 초대 수락 | SCR-AUTH-004 | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/auth/invitations/accept · R39b: invite 화면 feature 이전. 계정 수명주기 조사(fdfc287): 회원정보 수정·탈퇴·해지 규정·구현 공백·결정 질문 10개 |
| FN-015 | 회원/인증 | 조직 선택 | 소속 조직 선택·전환 | SCR-AUTH-005 | 공통 (App+API) | P1 (필수) | 완료 | GET /v1/me, POST /v1/me/active-tenant, GET /v1/me/features |
| FN-016 | 조직/권한 | 권한 | 권한 매트릭스(역할별 인가) | - | 공통 (App+API) | P1 (필수) | 완료 | S02 · packages/shared rbac · 권한 시드(permission 28·role_permission 76) 대조 df6cb39(FN-080) · canChangeMemberRole shared 단일화 54527cc |
| FN-017 | 조직/권한 | 구성원 관리 | 구성원 역할 변경·초대 | SCR-ORG-001 | 관리자 (Admin) | P1 (필수) | 완료 | GET/PATCH /v1/tenant/members, POST /v1/tenant/invitations · 역할 변경 규칙 canChangeMemberRole shared 단일화(R03a 54527cc) |
| FN-018 | 조직/권한 | 보조자 | 보조자 배정·대리 접속 승인 | SCR-ORG-001 | 관리자 (Admin) | P1 (필수) | 완료 | /v1/tenant/assistant-assignments, /v1/tenant/support-access |
| FN-019 | 조직/권한 | 감사 | 감사 로그 해시 체인 기록·열람 | - | Server (API) | P1 (필수) | 완료 | S03 · GET /v1/audit. D-051 ① 감사 기준 확정(기록: 생성·삭제·권한·서명·민감 열람·인증 실패 / 미기록: 순서 변경·단순 수정·상태 전이), 경로별 보강 구현은 J2 해제 뒤(오픈 후) |
| FN-020 | 보안/암호화 | 암호 포트 | 민감 필드 암호 포트·인메모리 키스토어 | - | 공통 (App+API) | P1 (필수) | 완료 | TASK-032 |
| FN-021 | 보안/암호화 | 기기 키 | 브라우저 키스토어·첫 기기 등록 | SCR-SEC-001 | 공통 (App+API) | P1 (필수) | 완료 | TASK-031 · /v1/devices*, GET /v1/recipient-keys |
| FN-022 | 보안/암호화 | 민감 정보 | 민감 필드 암호화 저장·재인증 후 열람 | SCR-CUS-003 | 공통 (App+API) | P1 (필수) | 완료 | TASK-046 · PUT/GET /v1/customers/{id}/sensitive |
| FN-023 | 보안/암호화 | 파일 | 암호문 파일 업로드·내려받기 | - | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/files, PUT/GET /v1/files/{id}/content, GET /v1/files/{id}/key · 저장소는 S3 호환 어댑터(R41 738a780, D-047) |
| FN-024 | 고객 관리 | 고객 목록 | 고객 목록·검색 | SCR-CUS-001 | 공통 (App+API) | P1 (필수) | 완료 | TASK-041·042 · GET /v1/customers · R39a(5abaff5): customers feature 정리 + RTK Query 이전 |
| FN-025 | 고객 관리 | 고객 등록 | 고객 등록·수정 | SCR-CUS-002 | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/customers, PATCH /v1/customers/{id} |
| FN-026 | 고객 관리 | 고객 상세 | 고객 상세·삭제·진료 메모 | SCR-CUS-003 | 공통 (App+API) | P1 (필수) | 완료 | GET/DELETE /v1/customers/{id} |
| FN-027 | 고객 관리 | 가족·관계 | 가족·관계 연결·해제 | SCR-CUS-003 | 공통 (App+API) | P1 (필수) | 완료 | TASK-043 · /v1/customers/{id}/relations |
| FN-028 | 고객 관리 | 보험내역 | 보험 계약 등록·삭제·요약 | SCR-CUS-003 | 공통 (App+API) | P1 (필수) | 완료 | F05·TASK-047 · /v1/customers/{id}/policies, /v1/policies/{id} |
| FN-029 | 고객 관리 | 동의·위임 | 고객 동의 관리 | SCR-CUS-003 | 공통 (App+API) | P1 (필수) | 완료 | F06·TASK-044 · /v1/customers/{id}/consents · 미래 시각 동의 invalid 판정(#17, R03a 54527cc) |
| FN-030 | 고객 관리 | 엑셀 등록 | 엑셀 일괄 등록 검증 | - | 공통 (App+API) | P2 (권장) | 진행중 | 엔진 완료, 업로드 API·화면(TASK-045) 남음 |
| FN-031 | 보험금 청구 | 청구 템플릿 | 청구 템플릿 엔진 | SCR-CLM-002 | 공통 (App+API) | P1 (필수) | 완료 | TASK-060 · packages/shared templates |
| FN-032 | 보험금 청구 | 청구 작성 | 청구서 작성·수정 | SCR-CLM-002 | 공통 (App+API) | P1 (필수) | 완료 | TASK-062·063 · POST /v1/claims, PATCH /v1/claims/{id} · R39a(5abaff5): claims feature 정리 + RTK Query 이전 |
| FN-033 | 보험금 청구 | 청구 목록 | 청구 목록(상태 탭) | SCR-CLM-001 | 공통 (App+API) | P1 (필수) | 완료 | GET /v1/claims |
| FN-034 | 보험금 청구 | 청구 상세 | 보험사 선택·상태 전이·취소·재청구 | SCR-CLM-003 | 공통 (App+API) | P1 (필수) | 완료 | PUT /v1/claims/{id}/targets, POST /status, /reclaim |
| FN-035 | 보험금 청구 | 첨부 | 청구 첨부(사진·PDF) | SCR-CLM-003 | 공통 (App+API) | P1 (필수) | 완료 | F10·TASK-065 · /v1/claims/{id}/attachments |
| FN-036 | 보험금 청구 | 대면 서명 | 대면 손글씨 서명 | SCR-CLM-003 | 공통 (App+API) | P1 (필수) | 완료 | F11·TASK-064 · /v1/claims/{id}/signatures |
| FN-037 | 보험금 청구 | 비대면 서명 | 비대면 서명 링크 발급·회수 | SCR-CLM-003 | 공통 (App+API) | P1 (필수) | 완료 | F16·TASK-075 · /v1/claims/{id}/signing-links, /v1/signing-links/{id}/revoke · D-051 ② 회수 후 청구는 awaiting_signature 유지(docs/api/signing.md ce6ced3). 링크 회수 감사 기록은 D-051 ① 기준, 구현은 오픈 후 |
| FN-038 | 보험금 청구 | 비대면 서명 | 고객용 비대면 서명 화면 | SCR-SIGN-001 | 공통 (App+API) | P1 (필수) | 완료 | POST /v1/public/sign/open, /verify, /keys, /submit · R03d f85424a 제출 시 객체 저장 전 링크 사전 검사(익명 쓰기 차단, A-5) · R39b: sign feature 정리 + RTK 이전(독립 fetch·credentials omit 유지) |
| FN-039 | 보험금 청구 | 청구 문서 | 보험사별 청구 문서 등록 | - | Server (API) | P1 (필수) | 완료 | TASK-072 저장 쪽 · POST /v1/claims/{id}/documents, /document-ready · R03e 995c272 DEK 고아 축소(B-1 1차), 969b5a8 소유자 조건 테스트 |
| FN-040 | 보험금 청구 | PDF 생성 | 한글 PDF 양식 오버레이·병합 | - | App (UI/UX) | P1 (필수) | 진행중 | 패키지 완료(front/pdf), 문서 생성 위치 N28 결정 대기(미결) · TASK-078 |
| FN-041 | 보험금 청구 | 전송 | 보험사 팩스 전송 | - | 외부연동 (3rd Party) | P1 (필수) | 보류 | 팩스 업체 N19 미결(사용자 검토 중). 접수 방식 데이터는 확보(D-052, FN-078): 고객 발급 가상팩스 18줄·모바일 전용 1줄·고정 28줄 · 보험사별 접수 방식 컬럼(insurer_line claim_fax_mode·call_center_phone, 0021)·시드 반영은 T2-3 진행 중(보험사 팩스 모드) |
| FN-042 | 보험금 청구 | 청구 흐름 | 청구내역·마스킹 엑셀·일괄 전송 점검 | - | 공통 (App+API) | P2 (권장) | 진행중 | 엔진·PoC 완료, 내보내기·일괄 전송 화면(TASK-077) 남음 |
| FN-043 | 보험금 청구 | 자동 채움 | 청구 당사자 자동 채움 | - | 공통 (App+API) | P2 (권장) | 진행중 | F09 엔진·PoC 완료, 청구 작성 화면 연결 남음 |
| FN-044 | 보험금 청구 | 실손 계산 | 실손 예상 보험금 계산 | - | 공통 (App+API) | P3 (선택) | 진행중 | 엔진·PoC 완료, 화면 미연결 |
| FN-045 | 보장분석 | 보장분석 | 증권 파싱·보장분석 | SCR-COV-001 | 공통 (App+API) | P2 (권장) | 완료 | 엔진(FAIRPAIR92) · 웹 /coverage · R39b: coverage-analysis index 공개 면 |
| FN-046 | 보장분석 | 알릴의무 | 알릴의무 판정 | - | 공통 (App+API) | P2 (권장) | 진행중 | 엔진·PoC 완료 · hira-disclosure |
| FN-047 | 보장분석 | 증권 바인더 | 증권 바인더 속지 구성 | - | 공통 (App+API) | P3 (선택) | 진행중 | 엔진·PoC 완료 |
| FN-048 | 영업 지원 | 상담 | 상담 기록·상담현황 | - | 공통 (App+API) | P2 (권장) | 진행중 | 엔진·PoC 완료 |
| FN-049 | 영업 지원 | 일정 | 일정·고객터치 캘린더 | - | 공통 (App+API) | P2 (권장) | 진행중 | 엔진·PoC 완료 |
| FN-050 | 영업 지원 | 문자 | 문자 메시지 작성 규칙 | - | 외부연동 (3rd Party) | P2 (권장) | 진행중 | 엔진·PoC 완료, 발송 업체(N35) 결정 대기 |
| FN-051 | 영업 지원 | 실적 | 설계사·팀 실적·유지율 | - | 공통 (App+API) | P2 (권장) | 진행중 | 엔진·PoC 완료 |
| FN-052 | 영업 지원 | 보험사 포털 | 보험사 통합 포털 | - | 공통 (App+API) | P3 (선택) | 진행중 | 데이터 완료: data/insurers 47곳(손보 19·생보 23·공제 5; D-051 93e27d9, D-052 e0e48f7; FN-078) · GET /v1/insurers(listInsurers) 참조 API. 포털 화면은 미구현 |
| FN-053 | 운영/과금 | 사용량 | 사용량 계량 | - | Server (API) | P2 (권장) | 진행중 | S04 엔진·0009 DB 완료, API 남음. 구독 과금(PG 정기결제)은 오픈 범위 제외, 테이블은 휴면 유지(D-049 D4) |
| FN-054 | 운영/과금 | 요금제 | 요금제·구독·청구서 | - | 관리자 (Admin) | P2 (권장) | 진행중 | TASK-080 DB 완료, API·화면 남음. N6 잔여(사용량 과금) 미결, 임시 규칙 D-034. 오픈 범위 제외(D-049 D4) |
| FN-055 | 운영/과금 | 보관·파기 | 보관 만료·파기 일정 | - | Server (API) | P2 (권장) | 진행중 | S08 엔진·PoC 완료. 보관 기간·legal hold N41 미결(법률 검토 대기) |
| FN-056 | 보안/암호화 | 기기 추가 | 새 기기 등록·승인 | - | 공통 (App+API) | P1 (필수) | 진행중 | TASK-038 · D-053 W1. 결정됨: N29(기기별 키쌍·DEK 다중 래핑, 활성 상한 3대)·N25(B, 기기 승인은 TOTP 필수). DB 기반 완료: 0017(41f3fff). API 완료(T1-1, 9ae795f): 8 operation(등록·조회·코드 대조·확인·재래핑 조회/제출·활성화·폐기), 코드 HMAC 페퍼 BZ_DEVICE_CODE_PEPPER(운영 필수), 승인 기기=세션 기기 대조(M1), 반박 검토 반영으로 승인 기기 소지 증명(approverProof, H1) 추가. 남음: 화면·keystore enroll(T1-3 진행 중; 풀 수 없는 DEK 처리 N1은 화면에서 안내만, DB 정책은 후속; 마지막 active 기기 폐기 경합은 별도 마이그레이션 필요) |
| FN-057 | 보안/암호화 | 기기 분실 | 기기 분실 선언·데이터 파기 | - | 공통 (App+API) | P1 (필수) | 진행중 | TASK-039 · D-053 W1. 결정됨: N31(TOTP+이메일 링크+24시간 유예, 지연 재수집). DB 기반 완료: 0017(41f3fff). API·파기 jobs 완료(T1-2, 4ebee55): 0018 key_shred(DEFINER 6개, bz_jobs 전용), key-loss API 5개, jobs key:shred, 유예 중 쓰기·서명 링크는 423 keys_loss_pending. 반박 검토 수정 반영(파기 후 /devices/first 재시작 TOTP·전 세션 폐기·알림 메일, draft 청구 서명, 세대 격리). 남음: 화면(T1-3, 선언 후 재로그인·메일 미도착 안내), 재입력 해결 API·화면, S3 객체 삭제(jobs SDK 없음), key:shred 주기 배포 설정 |
| FN-058 | 보안/암호화 | 청구 민감 항목 | 청구 민감 항목 암호화 저장(values_enc) | SCR-CLM-002 | 공통 (App+API) | P1 (필수) | 보류 | DB 컬럼(0007)·템플릿 엔진 분리 완료, API·화면 연결 남음 · D-013 · J2(D-037): 오픈 전 sensitive 경로 변경 보류(progress 2026-11-21) |
| FN-059 | 보안/암호화 | 재인증 정책 | 민감 작업 TOTP 필수 정책 | - | Server (API) | P2 (권장) | 대기 | TASK-033b · 결정 대기 N25(미결) |
| FN-060 | 보안/암호화 | 설계 검수 | 암호화 설계 반박 검토 | - | 공통 (App+API) | P1 (필수) | 대기 | TASK-035 · 기기 추가·분실 구현 뒤 |
| FN-061 | 고객 관리 | 보험내역 | 증권 파일 암호화 업로드 | SCR-CUS-003 | 공통 (App+API) | P2 (권장) | 보류 | TASK-047 잔여(계약 등록은 완료) · 보류: J2·R47 선행(progress 2026-11-21) |
| FN-062 | 고객 관리 | 주민번호 보관 | 주민번호 상시 보관 기능 플래그 | - | 공통 (App+API) | 추후고도화 | 대기 | TASK-046b · 결정 대기 N1(미결, 법적 근거 확인) |
| FN-063 | 보험금 청구 | 청구 템플릿 | 생명·펫·배상책임 청구 템플릿 | SCR-CLM-002 | 공통 (App+API) | P1 (필수) | 진행중 | TASK-066·051 · 순서 N7 결정됨(D-053: 손해→생명→펫→배상책임). 템플릿 초안 완료(9565ee9, 골든 렌더 테스트): 생명 v2·펫 v2·배상책임 v1 모두 draft. 근거 양식 부족으로 published 승격 대기(막힌 양식 목록 1532482, 청구서 원본 PDF는 저작물이라 .gitignore). 생명 마스터 시드 20곳(D-051 93e27d9, id 101~120)·손보 14곳(916b379, 팩스 8d603ff)·공제 포함 확대(D-052 e0e48f7) 완료. 화면 연결은 R47 데이터 계층(0d6fe25) 위에서 진행 |
| FN-064 | 보험금 청구 | 청구내역 | 청구 메모·지급금액·숨김 삭제 | SCR-CLM-001 | 공통 (App+API) | P2 (권장) | 보류 | TASK-067 잔여 · DB 컬럼(0007) 완료 · 보류: J2·R47 선행(progress 2026-11-21) |
| FN-065 | 보험금 청구 | 수동 발송 | 청구 PDF 수동 발송·전달 상태 기록 | - | 공통 (App+API) | P1 (필수) | 진행중 | TASK-074·070 · N19 부분 확정(1차 채널 self_manual: 설계사가 PDF를 직접 보내고 결과를 기록), 팩스 업체는 미결. DB·API 완료(T2-2, 8f677de·7402b8e): 0020 claim_transmission·delivery_status(request_no 멱등, 대상당 열린 기록 1, 종결 불변, 청구 집계 트리거), operation 2개(recordDeliveryOutcome, getClaimDelivery), 0007 claim_target 열람 결함(VW) 수정 포함. 남음: 화면(T2-5), 보험사 팩스 모드(T2-3 진행 중), N28(PDF 생성 위치) 미결 |
| FN-066 | 영업 지원 | 알림 발송 | 거래성 문자·알림톡 발송 | - | 외부연동 (3rd Party) | P2 (권장) | 대기 | TASK-076 · 결정 대기 N35(미결, 업체) |
| FN-067 | 조직/권한 | 계정 이관 | 개인 → 조직 계정 이관 | - | 공통 (App+API) | 추후고도화 | 대기 | TASK-085 · 결정 대기 N26(미결, MVP는 이관 없음 가정) |
| FN-068 | 조직/권한 | 에스크로 키 | 조직 에스크로 키 | - | 관리자 (Admin) | 추후고도화 | 대기 | TASK-085b · 결정 대기 N30(미결, MVP는 없음) |
| FN-069 | 운영/과금 | 운영자 콘솔 | 운영자 콘솔(보험사·조직·사용량) | - | 관리자 (Admin) | P2 (권장) | 대기 | TASK-023·053·081 · 선행 대기. 예약 경로 front/admin. D-045: 최소 admin은 오픈 뒤 별도 트랙, 운영 데이터는 data/+seed:import(R48) |
| FN-070 | 운영/과금 | 약관·동의 | 약관·처리방침·위탁 동의 버전 관리 | - | 공통 (App+API) | P1 (필수) | 보류 | TASK-083 · 보류: J2·R47 선행(progress 2026-11-21) |
| FN-071 | 운영/과금 | 해지·반출 | 해지·데이터 반출 | - | 공통 (App+API) | P2 (권장) | 대기 | TASK-084 · 결정 대기 N41(미결, 법률 검토 대기) |
| FN-072 | 공통/기반 | 배포 | 운영 배포(API·웹) | - | Server (API) | P1 (필수) | 대기 | TASK-090·093·094 · 결정됨: N34→D-044(Lightsail 인스턴스+compose, PG17 호스트 설치), 출처 D-043(같은 출처 프록시), 빌드 D-046. 대기: N38·N21·N22·도메인. Vercel은 선택(D-044) |
| FN-073 | 공통/기반 | 배포 | 백업·복구 절차 | - | Server (API) | P1 (필수) | 대기 | TASK-092 · N34는 D-044로 결정됨, 호스트 runbook은 R60 · 선행 TASK-090 |
| FN-074 | 공통/기반 | 보안 | 웹 코드 공급망 통제 | - | Server (API) | P1 (필수) | 대기 | TASK-099 · 선행 094·102(실기기 검증 102b 결과 반영) |
| FN-075 | 공통/기반 | 실기기 검증 | 실기기 검증(PDF·키 보관·쿠키) | - | App (UI/UX) | P1 (필수) | 대기 | TASK-071b·102b·103b · 사용자 기기·도메인 협조 대기(변동 없음) |
| FN-076 | 공통/기반 | 문서 | API 명세·배포 문서 | - | Server (API) | P2 (권장) | 완료 | TASK-096 1차 완료(188f0af: docs/api 16개·77 operation·인증·오류 코드·환경변수), 드리프트 검사 55abdee·10eec44(FN-079), signing.md D-051 ② ce6ced3, 마일스톤마다 갱신. 배포·운영 runbook은 FN-072·FN-073(대기) |
| FN-077 | 공통/기반 | 모바일 앱 | 앱 웹뷰 셸(Expo) | - | App (UI/UX) | P2 (권장) | 대기 | TASK-095·034 · 결정 대기 N32·N37(미결), N20 · 예약 경로 front/mobile |
| FN-078 | 데이터·배치 | 보험사 시드 | 보험사·공제 연락처·팩스 접수 방식 시드(47곳) | - | Server (API) | P1 (필수) | 진행중 | TASK-051·R48 ② · D-051 ④ 93e27d9(생명 20곳 id 101~120), D-052 e0e48f7(연락처·접수 방식·공제), 916b379(손보 14곳)·8d603ff(팩스 4곳). 남음: 운영 데이터 작성 주체(R48 ②), 사용자 확인 목록(롯데·NH·메리츠·한화 팩스 등), id 협회 대조 |
| FN-079 | 문서·검증 | 생성물 일치 검사 | 문서·스키마 생성물 일치 검사(docs/api·ERD·OpenAPI) | - | Server (API) | P2 (권장) | 완료 | TASK-096·R15 · 55abdee·10eec44(드리프트 1·2차, relation_* 5개 문서 누락 발견·보완), 7471781(ERD 자동 생성), 35f6eaf(CI erd:check), 3f810dd(verify-back 생성물 검사) |
| FN-080 | 보안 | DB 보안 불변식 | DB 보안 불변식·권한 시드 대조 검사 | - | Server (API) | P1 (필수) | 완료 | D-029·D-049 D5 · cf1e257(비-bz 구성원 검출), ac6e086·35f6eaf(예외·NOLOGIN·REPLICATION), d97cd5a(jobs 역할 검사 강화), df6cb39(권한 시드 대조) |
| FN-081 | 공통/기반 | 운영 어댑터 | 운영 어댑터: S3 호환 객체 저장소·SMTP 메일러 | - | Server (API) | P1 (필수) | 완료 | R41·R42 · D-047(738a780, 8ff192e)·D-048(8ca12a1, ee2ea09). 오픈 조건(SES 샌드박스 해제·SPF/DKIM/DMARC·실수신 확인)은 FN-072 배포에서 확인 |
| FN-082 | 공통/기반 | 공유 테스트 환경 | 공유 테스트 환경(홈 서버 스테이징) | - | Server (API) | P2 (권장) | 대기 | N51→D-050 결정됨(44f7121) · 구현 대기: R55 호스트 준비, R56 compose 배포·스모크(선행 R52) |
