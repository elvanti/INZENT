# Tasks

> 작성: planner / 초안 v0.1 / 2026-11-11. 마일스톤·결정 대기 근거는 `plan/roadmap.md`. 규칙은 `AGENTS.md`(§4 병렬, §5 보고, §8 검증 게이트).
> 모든 구현 TASK는 AGENTS.md §8 흐름(coder → debugger 실제 실행 → reviewer 독립 판정 → UI는 web-tester → Master 커밋)을 따른다. 표에는 **주 담당**만 쓴다.

## 0. 범례

- **status**: `진행 중` / `착수 가능`(선행 완료 또는 선행 없음) / `선행 대기`(선행 TASK 미완료) / `결정 대기`(사용자 결정) / `세부 확정 대기`(N24 architect 반영)
- **병렬 트랙**: A 플랫폼·DB · B 인증·API · C UI · D 암호화 · E 고객 · F 청구 · G 문서·전달 · H 데이터 · I 인프라·배포 · P PoC. 같은 트랙 안 TASK는 파일 영역이 겹치므로 직렬, **다른 트랙끼리는 병렬 가능**(파일 영역이 겹치지 않는 한).
- **단일 소유 영역**: `packages/db`(트랙 A만), 루트 `package.json`·lockfile·`pnpm-workspace.yaml`·`turbo.json`(한 번에 한 워커, 의존성 설치는 지정 워커만).
- done_when은 검증 가능한 명령 또는 관찰 가능한 결과로 쓴다. 명령 이름은 TASK-001이 확정하는 스크립트 이름을 따르며, 달라지면 TASK-001 보고 후 갱신한다.

## 1. 지금 바로 병렬 착수 가능한 다음 TASK (TASK-001 비의존)

파일 영역이 서로 겹치지 않고 모두 자기 디렉토리 안에서 끝난다. PoC는 **루트 workspace 밖의 독립 `package.json`**을 쓴다(루트 lockfile 비접촉). → TASK-001의 `pnpm-workspace.yaml`이 `test/poc/**`를 포함하지 않는지 확인 필요(Q-P3).

| 순서 | TASK | 담당 | 비고 |
|---|---|---|---|
| ① | **TASK-011** RLS + `SET LOCAL` 래퍼 PoC | debugger | 로컬 postgres만 필요. 트랙 P |
| ② | **TASK-071** pdf-lib 한글 서브셋·PDF 오버레이 PoC | debugger | 결과가 PDF 생성 위치 결정의 입력 |
| ③ | **TASK-091** Lightsail 확인 사항 정리(영속 스토리지·하드닝·IAM) | researcher | `info/`만 씀. 결과를 architect가 stack-proposal §7-2에 반영 |
| ④ | **TASK-005** 컬러 규정집 확정(D-023 선행) | designer | reviewer의 DESIGN_SPEC 검증 보고가 도착한 뒤 시작 |
| ⑤ | **TASK-034** PRF 실기기 PoC 하네스 | debugger | 하네스 작성은 가능. 실기기 실행은 사용자 협조 필요. N24 결과에 따라 우선순위 하향 가능 |

debugger 피어 세션 1개는 TASK-002를 진행 중이므로 ①②⑤는 **debugger 서브에이전트로 병렬** 실행하거나 TASK-002 종료 후 순차(Master 판단).

**TASK-001 완료 직후 병렬 착수 묶음**: TASK-003(devops) · TASK-004(coder) · TASK-019(coder) · TASK-014(coder). 아래 §3 "병렬 묶음" 참조. 루트 설정 파일을 만지는 TASK-004만 단독 소유권을 갖고, 나머지는 각자 디렉토리 안에서만 쓴다.

## 2. TASK 목록

### M0 — 스캐폴딩·토큰·로컬환경

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-001 | 모노레포 스캐폴딩(pnpm+Turborepo) + `packages/design-tokens` | coder | **진행 중**(bozone-coder) | A | 루트 설정 파일, `packages/design-tokens/**` | - |
| TASK-002 | WebCrypto non-extractable 키 영속 PoC | debugger | **진행 중**(bozone-debugger) | P | `test/poc/webcrypto-key-persistence/**` | - |
| TASK-003 | 로컬 compose(postgres 영속 볼륨·minio·mailpit) + `.env.example` + 기동 가이드 | devops | 선행 대기 | I | `infra/docker/**`, `.env.example` | 001 |
| TASK-004 | 공통 lint·format·tsconfig·vitest·CI 워크플로 + 패키지 경계 lint(E7) | coder | 선행 대기 | A | 루트 lint/tsconfig 설정, `tooling/**`, `.github/workflows/**` | 001 |
| TASK-005 | 컬러 규정집 확정 + `tokens.json` 변경 요청서 | designer | 착수 가능(reviewer 보고 후) | C | `design/**` | reviewer의 DESIGN_SPEC 검증 |
| TASK-006 | 확정된 컬러 규정집을 `tokens.json`에 반영 + 토큰 빌드 재검증 | coder | 선행 대기 | C | `packages/design-tokens/**` | 005, 001 |
| TASK-011 | RLS + `SET LOCAL app.tenant_id` 트랜잭션 래퍼 PoC(Drizzle) | debugger | 착수 가능 | P | `test/poc/rls-set-local/**` | - (로컬 PG 필요: 003이 있으면 사용, 없으면 PoC 자체 compose) |
| TASK-071 | pdf-lib 한글 서브셋 + 보험사 PDF 오버레이 PoC (브라우저/Node 양쪽 렌더 비교) | debugger | 착수 가능 | P | `test/poc/pdf-overlay/**` | - |
| TASK-034 | 패스키 PRF 실기기 PoC 하네스(Safari·Chrome·삼성 인터넷·WKWebView·Android WebView·카카오 인앱) | debugger | 착수 가능(실행은 사용자 기기 필요) | P | `test/poc/passkey-prf/**` | - |

done_when:
- **001**: 클린 클론에서 `pnpm install && pnpm build` 성공, `tokens.json` → `tokens.css`/`tokens.ts` 생성, `tokens.json` 값을 바꾸면 산출물이 바뀜, `tokens.draft.json`과의 차이 목록 보고. 구체 항목은 Master 디스패치가 정본.
- **002**: 지원 브라우저별 결과 표(non-extractable 키 IndexedDB 영속, 브라우저 재시작·사이트 데이터 삭제·저장소 퇴거 시나리오 후 사용 가능 여부), 실행 로그 첨부, N24에 미치는 영향 한 단락.
- **003**: `docker compose up -d` 후 `psql`로 접속, `docker compose down && up` 후 데이터 유지, minio 버킷 생성·mailpit 수신 확인 스크립트 통과, 비밀 값이 저장소에 없음.
- **004**: `pnpm lint`·`pnpm test`·`pnpm typecheck`가 빈 패키지에서도 통과, 경계 위반 import(예: `apps/web` → `packages/crypto-core`) 하나를 넣으면 lint가 실패하는 테스트, CI가 같은 명령을 실행.
- **005**: `design/DESIGN_SPEC.md`가 의미 토큰(색·간격·타이포·그림자·상태)을 코드블록으로 규정, reviewer 지적 사항 반영 내역, 대비비(WCAG AA) 검증 표.
- **006**: 규정집의 모든 의미 토큰이 `tokens.json`에 존재, 빌드 산출물에 하드코딩 색 값 없음, 이전 토큰 사용처 깨짐 없음.
- **011**: 테넌트 A 컨텍스트에서 B 행 SELECT/UPDATE/DELETE가 0행, 컨텍스트 미설정 시 0행(에러 아님/에러인지 명시), 풀 연결 재사용 시 컨텍스트 누수 없음을 보이는 테스트 통과. 최종 래퍼 API 제안서(`test/poc/rls-set-local/RESULT.md`).
- **071**: 한글 서브셋 폰트로 샘플 청구서 PDF 생성, 좌표 오버레이가 기준 이미지와 시각 비교 통과, 파일 크기·생성 시간 측정 표(브라우저 vs Node), 대용량 첨부(50장) 메모리 측정, **PDF 생성 위치 결정에 대한 판정 입력**(근거와 한계). 결론을 확정하지 않고 데이터만 제공.
- **034**: 기기·브라우저별 PRF 지원 매트릭스 템플릿과 자동 측정 페이지, 사용자 실행 절차서. 실행 결과는 사용자 협조 후 채움.

### M1 — DB·테넌트·인증·감사 (트랙 A·B)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-010 | `packages/db` 골격(Drizzle 설정, 마이그레이션 러너, M0 base·M1 key_infra SQL) | coder | 선행 대기 | A | `packages/db/**` | 001, 003 |
| TASK-012 | M2 tenancy_auth 마이그레이션(tenant·app_user·membership·invitation·auth_session·password_reset_token·user_totp·mfa_recovery_code 등, **사용자 키 테이블 제외**) + 해당 테이블 RLS 증분 적용 | coder | 선행 대기 | A | `packages/db/**` | 010, 011 결과 |
| TASK-013 | M2a audit 스키마(해시 체인·append 함수·불변 트리거·anchor) + outbox_event(E2) + role_permission/`role_can`(E3) | coder | 선행 대기 | A | `packages/db/**` | 012 |
| TASK-019 | `packages/shared` 골격: zod 스키마 기반, 권한 상수, 코드값, 포트 인터페이스(`DeliveryPort`·`KeyProvider`·`ObjectStore`·`Mailer`) 정의만 | coder | 선행 대기 | B | `packages/shared/**` | 001 |
| TASK-014 | `apps/api` 골격: Fastify 5, `/v1` 접두사, OpenAPI 생성 + 파괴 변경 CI diff(E6), pino redact, health, 에러 규약, 테넌트·인증 플러그인 자리 | coder | 선행 대기 | B | `apps/api/**`(모듈 하위 제외한 골격) | 001, 004 |
| TASK-015 | 인증: 이메일 가입·로그인, access/refresh 토큰(회전·폐기), 이메일 계정 복구(D-002a), TOTP 로그인 MFA 권장·선택(D-002b) | coder | 선행 대기 | B | `apps/api/src/modules/auth/**`, `apps/api/src/plugins/auth/**` | 012, 014, 019 |
| TASK-016 | 테넌트·멤버십·초대·RBAC(owner/admin/planner/assistant, 플랫폼 operator·support), 기능 플래그 `/v1/me/features`(E5) | coder | 선행 대기 | B | `apps/api/src/modules/{tenants,members,features}/**`, `apps/api/src/plugins/tenant/**` | 012, 013, 014, 019 |
| TASK-017 | 감사 로그 서비스(기록 API, 체인 검증 CLI, 본인·테넌트 관리자 열람 API) + 아웃박스 디스패처(pg-boss) | coder | 선행 대기 | B | `apps/api/src/plugins/audit/**`, `apps/jobs/**` | 013, 014 |
| TASK-018 | 안전망 테스트 하니스(E8): 마이그레이션 0→최신+시드, **테넌트 격리 자동 수집**(테이블 목록에서 `tenant_id` 가진 것 전부 검사), 상태 전이 표 테스트 틀 | debugger | 선행 대기 | A/P | `test/**`(PoC 제외 신규 하니스 경로) | 012 |

done_when:
- **010**: `pnpm --filter db migrate`가 빈 DB에 M0·M1을 적용하고 재실행 시 변경 없음, 마이그레이션 번호·이름이 schema §7 순서와 일치, `bz_app`·`bz_crypto`·`bz_jobs` 역할 분리 확인 쿼리 통과.
- **012**: 각 테이블에 FORCE RLS가 걸려 있고 011 PoC의 래퍼로 격리 테스트 통과, 개인 가입 시 1인 조직 테넌트 생성(D-001a), 마이그레이션 0→최신 테스트 통과.
- **013**: 감사 행 변조 시 체인 검증이 위치를 지목, `UPDATE`·`DELETE` 시도가 트리거로 거부, outbox 삽입이 같은 트랜잭션에서 롤백됨, `role_can` 단위 테스트.
- **019**: `pnpm --filter shared build` 통과, 포트 인터페이스와 Fake 구현이 타입 검사 통과, 외부 벤더 SDK import 0건.
- **014**: `GET /v1/health` 200, OpenAPI JSON이 생성되고 변경 시 CI diff가 파괴 변경을 표시, 요청 로그에 `authorization`·쿠키·주민번호 패턴이 마스킹됨(누출 테스트).
- **015**: 통합 테스트: 가입→로그인→access 만료→refresh 회전→이전 refresh 재사용 거부(탈취 탐지), 이메일 복구 토큰 1회·만료, TOTP 등록·검증·복구 코드, 실패 횟수 제한. **step-up 훅 인터페이스만 두고 N24 세부는 결합하지 않음**(TASK-033에서 결합).
- **016**: 테넌트 A 사용자가 B 리소스에 접근 시 404/403, assistant 역할의 복호화 권한 없음 상수 테스트, 초대 수락 흐름, 플래그 노출.
- **017**: 로그인·권한 변경이 감사에 기록되고 열람 API가 본인/관리자 범위만 반환, 디스패처가 실패 시 재시도·지수 백오프, 중복 실행 안전(idempotent).
- **018**: 새 테이블을 추가하고 RLS를 누락하면 격리 테스트가 실패, 전이 표 외 상태 변경이 DB에서 거부됨을 확인하는 틀.

### M2 — UI 기반 (트랙 C)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-020 | `apps/web` 골격: Vite+React, 라우터, TanStack Query·Zustand 배선, API 클라이언트(`packages/shared` 생성물), PWA manifest·서비스워커, 로그인 화면 틀 | coder | 선행 대기 | C | `apps/web/**` | 001, 004, 019 |
| TASK-021 | `packages/ui` L2: 기본 컴포넌트(Button·Input·Select·Dialog·Toast·Tabs·Table 등, Radix + CSS Modules, `data-*` variant) | coder | 선행 대기(시각 완성은 컬러 규정집) | C | `packages/ui/**` | 001, 006(시각), 004 |
| TASK-022 | 컴포넌트 카탈로그 페이지 + 모바일 뷰포트·접근성(키보드·대비) 점검 | web-tester | 선행 대기 | C | `test/web/**` | 021 |
| TASK-023 | `apps/admin` 골격(web과 같은 틀, 운영자 전용 라우트 자리) | coder | 선행 대기 | C | `apps/admin/**` | 020, 021 |
| TASK-024 | 로그인·가입·TOTP·복구 화면 + 테넌트 전환 | coder | 선행 대기 | C | `apps/web/src/features/auth/**` | 015, 016, 020, 021 |

done_when:
- **020**: `pnpm --filter web dev` 구동, 로컬 API 헬스 호출 성공, PWA 설치 조건(Lighthouse PWA 설치성) 충족, 오프라인 폴백 페이지, 번들에 `crypto-core` 미포함(경계 lint).
- **021**: 각 컴포넌트가 `data-variant`/`data-size`/`data-state`로 variant를 노출, CSS는 의미 토큰 변수만 참조(하드코딩 색·간격 lint 0건), 키보드 조작·포커스 링, 컴포넌트별 사용 예 카탈로그.
- **022**: 360·390·430px 뷰포트 스크린샷 점검 PASS, 콘솔 오류 0, 대비 AA 위반 목록(있으면 designer에 전달).
- **023**: 같은 컴포넌트 재사용, 운영자 로그인 라우트 보호(권한 없으면 리다이렉트), 민감정보 영역 없음.
- **024**: 로그인 흐름 E2E(web-tester), 오류 메시지가 계정 존재 여부를 노출하지 않음, 세션 만료 시 갱신 또는 로그인 유도.

### M-ENC — 키 관리·암호화 (트랙 D) — **전 TASK 세부 확정 대기(N24 반영 중)**

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-032 | 암호화 필드 **인터페이스·목**: `encryptField`/`unlock`/`decryptForRender` 시그니처와 Fake(평문 통과 아님: 형식만 흉내 낸 가짜 봉투) | coder | **세부 확정 대기**(시그니처는 N24 무관, architect 반영본 확인 후 즉시) | D | `packages/shared/src/crypto-ports/**` | 019, N24 반영 |
| TASK-030 | `packages/crypto-core`: 봉투 형식·AAD(tenant_id 포함, D-013)·쓰기 배치 DEK·골든 벡터 | coder | **세부 확정 대기**(L3~L5는 N24 무관) | D | `packages/crypto-core/**`, `packages/db`는 건드리지 않고 필요 DDL은 TASK-040 계열에 요청 | 001, 019, N24 반영 |
| TASK-031 | 개인키 생성·기기 보관(WebCrypto non-extractable)·분실 시 덮어쓰기(기존 암호문 폐기·감사)·해제 세션(`apps/crypto-worker`) | coder | **세부 확정 대기** | D | `apps/crypto-worker/**`, `apps/web/src/platform/keystore/**` | 030, 002 결과, 013, N24 반영 |
| TASK-033 | step-up 게이트(복호화·전송·반출 시 MFA 재확인) + 접근 토큰 범위 결합 | coder | **결정 대기(N25) + 세부 확정 대기** | D | `apps/api/src/plugins/auth/stepup/**` | 015, 031 |
| TASK-035 | 암호화 안전성 반박 검토(키 계층·누출·덮어쓰기 정책·replay) | reviewer(별도 세션 또는 code-reviewer) | 선행 대기 | D | `review/**` | 030, 031, 033 |

done_when:
- **032**: 인터페이스가 타입으로 고정되고 트랙 E·F가 Fake로 컴파일·테스트 가능, 실 구현으로 바꿔도 호출부 변경 없음을 컴파일 타임 테스트로 증명.
- **030**: 같은 입력에 대해 고정 골든 벡터 통과(형식 버전 병행 대비), AAD가 다른 테넌트·필드·행에서 복호화 실패, 쓰기 배치 DEK 재사용 상한 테스트, 평문이 로그·예외 메시지에 안 나옴.
- **031**: 세부는 N24 반영본의 done_when으로 교체(지금 확정 금지). 최소 조건: 기기·브라우저 재시작 후 해제 가능, 분실 시나리오에서 기존 암호문이 열리지 않고 새 키로 덮어쓰기 가능, 이 과정이 감사에 남음.
- **033**: N25 결정 후 확정(옵션: A 선택·B TOTP 필수·C B+조직 정책). 결정 전에는 정책 설정값을 코드에 박지 않고 정책 인터페이스만 둔다.
- **035**: 반박 시나리오 목록(DB 유출자·운영자 단독·XSS·세션 탈취·기기 분실) 각각에 대한 판정과 근거. 이전 단계 PASS에 동조하지 않는다.

### M3 — 고객 도메인 (트랙 E)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-040 | M3 customers 마이그레이션(code 테이블·file_object·customer·relation·bank_account·consent·excel_import_job) + RLS | coder | 선행 대기 | A | `packages/db/**` | 013, 018 |
| TASK-041 | 고객 CRUD·검색 API(비민감 필드, 암호화 필드는 `encryptField` Fake 경유) | coder | 선행 대기 | E | `apps/api/src/modules/customers/**` | 040, 016, 032 |
| TASK-042 | 고객 화면(목록·검색·등록·상세·수정) | coder | 선행 대기 | E | `apps/web/src/features/customers/**` | 041, 021, 024 |
| TASK-043 | 가족·관계 연결(F03) API+화면 | coder | 선행 대기 | E | 위 두 경로의 `relations/` 하위 | 041, 042 |
| TASK-044 | 동의·청구 대리 위임 기록(F06) API+화면 | coder | 선행 대기 | E | `apps/api/src/modules/consents/**`, `apps/web/src/features/consents/**` | 041, 042 |
| TASK-045 | 엑셀 일괄 등록(F04): 양식 다운로드·검증 리포트·중복 판정 | coder | 선행 대기 | E | `apps/api/src/modules/customers/import/**`, `apps/web/src/features/customers/import/**` | 041 |
| TASK-046 | **주민번호·계좌 암호화 저장 실연결**(Fake → 실 `crypto-core`), N1 플래그(고객 DB 주민번호 활성화) | coder | **결정 대기(N1) + 세부 확정 대기** | E/D | `apps/api/src/modules/customers/**`, DB는 040 계열 | 031, 033, 041 |
| TASK-047 | 보험내역(계약) 수동 등록(F05) + 증권 파일 | coder | 선행 대기 | E | `apps/api/src/modules/policies/**`, `apps/web/src/features/policies/**` | 041, 052, 046(파일 암호화) |
| TASK-048 | M3 영역 web-tester 실점검 + 격리·권한 회귀 | web-tester | 선행 대기 | E | `test/web/customers/**` | 042~045 |

done_when:
- **040**: 마이그레이션 테스트·RLS 격리 테스트 통과, 중복 판정(이름+생년월일+연락처) 인덱스, N1 가드(`rrn_*` 컬럼 활성 플래그 기본 off) 존재.
- **041**: 테넌트 격리, assistant 권한, 검색 성능(1만 건에서 이름·연락처 검색 응답 기준은 Master가 정함), 암호화 필드는 포트 경유만(평문 저장 경로 없음을 테스트로 증명).
- **042**: 모바일 뷰포트에서 등록→검색→수정 E2E(web-tester).
- **043/044**: 관계 코드·동의 버전·증빙 저장, 위임 기록이 청구 생성 시 참조 가능한 API로 노출.
- **045**: 100행 파일에서 행별 오류 리포트, 중복 행 표시, 재업로드 시 멱등.
- **046**: 실 암호화 후 DB에서 `SELECT`로 평문이 보이지 않음, N1 플래그 off일 때 고객 DB 주민번호 저장 요청이 거부됨.
- **047**: 계약 CRUD, 증권 파일이 암호화 저장되고 다운로드 시 감사 기록.
- **048**: 위 화면 전부 PASS, 콘솔 오류 0.

### M4 — 보험사·양식 데이터 (트랙 H, 상시 병렬)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-050 | `data/` 시드 zod 스키마 + 검증 CLI(E4·D-017) | coder | 선행 대기 | H | `tooling/seed-validate/**`, `data/schema/**` | 001, 019 |
| TASK-051 | 보험사 마스터·청구 양식 수집: 손해 → 생명 → 펫 → 배상책임 순 | researcher | 선행 대기(050 형식 확정 후, 사용자 로그인 필요) | H | `data/insurers/**`, `data/claim-forms/**`, `info/blockers.md` | 050 |
| TASK-052 | M4 insurers_policies 마이그레이션 + `data/` import 잡(배포 없는 import, D-017) | coder | 선행 대기 | A/H | `packages/db/**`, `apps/jobs/src/import/**` | 040, 050 |
| TASK-053 | 운영자 콘솔 조회·팩스번호 수정(보험사 마스터) | coder | 선행 대기 | C/H | `apps/admin/src/features/insurers/**`, `apps/api/src/modules/insurers/**` | 023, 052 |

done_when:
- **050**: 잘못된 시드를 CLI가 파일·필드 단위로 지목, CI에서 실행, 템플릿 `schemaVersion` 누락 시 실패.
- **051**: 업권별 커버리지 표(보험사 수·청구 팩스번호 유무·양식 파일 유무·좌표 유무), 시드가 050 CLI 통과, 막힌 항목은 사유와 함께 `info/blockers.md`. **bocare 로그인은 사람에게 요청**(SPECS).
- **052**: import 재실행 멱등, 시드 변경분만 반영, 템플릿 게시 후 수정 시도는 새 버전으로만 가능(불변 트리거).
- **053**: 운영자가 조회·팩스번호 수정 가능, 변경이 감사에 남음. 템플릿·좌표 편집 UI는 범위 밖(D-017 A).

### M5 — 청구 위자드 V2 (트랙 F)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-060 | 청구 템플릿 엔진: 템플릿 정의 zod(`schemaVersion`)·검증·렌더 모델, **손해보험 템플릿 1종** | coder | 선행 대기 | F | `packages/shared/src/templates/**`, `data/claim-forms/**`(손해 템플릿 1종만) | 019, 050 |
| TASK-061 | M5 claims 마이그레이션(claim·party·target·attachment·signature_request·signature·status_history·전이 표·트리거, 최대 3사 제한) + RLS | coder | 선행 대기 | A | `packages/db/**` | 052 |
| TASK-062 | 청구 API(생성·수정·대상 추가·상태 전이·재청구 A03) | coder | 선행 대기 | F | `apps/api/src/modules/claims/**` | 060, 061, 041 |
| TASK-063 | 청구 위자드 UI(템플릿 엔진 렌더, 고객 자동 채움 F09, 최대 3사) | coder | 선행 대기 | F | `apps/web/src/features/claims/**` | 060, 062, 042, 021 |
| TASK-064 | 대면 서명 캔버스 + 서명 감사정보(F10) | coder | 선행 대기 | F | `apps/web/src/features/claims/signature/**`, `apps/api/src/modules/claims/signature/**` | 062, 063 |
| TASK-065 | 첨부(F11): 이미지/PDF→이미지, 50장, 순서, 원본/스캔, **업로드 즉시 암호화** | coder | **세부 확정 대기**(암호화) | F/D | `apps/web/src/features/claims/attachments/**`, `apps/api/src/modules/claims/attachments/**` | 062, 031 |
| TASK-066 | 생명·펫·배상책임 템플릿 추가(순차, 업권당 1 TASK로 쪼갬 가능) | coder | 선행 대기(N7: 순서 가정) | F | `data/claim-forms/**`, `packages/shared/src/templates/**` | 060, 051(해당 업권 양식) |
| TASK-067 | 청구내역(F15): 목록·상세·메모·지급금액·soft 삭제, 3탭 | coder | 선행 대기 | F | `apps/web/src/features/claim-history/**`, `apps/api/src/modules/claims/history/**` | 062, 070 |
| TASK-068 | M5 web-tester 위자드 전체 흐름 실점검 | web-tester | 선행 대기 | F | `test/web/claims/**` | 063, 064, 067 |

done_when:
- **060**: 게시 후 템플릿 수정 거부(불변), 손해 템플릿으로 필드·검증·서명 역할을 렌더 모델로 출력, 템플릿 단위 테스트가 데이터로 구동(코드 수정 없이 템플릿 추가 가능).
- **061**: 상태 전이 표 기반 테스트(허용 전이만 통과), 4번째 대상 추가 거부, RLS 격리 테스트.
- **062**: 청구 생성→대상 추가→서명 요청→상태 이동 API 통합 테스트, 재청구가 기존 건을 복제하되 서명·전달 이력은 복제 안 함.
- **063**: 고객 선택 시 필드 자동 채움, 템플릿 검증 오류가 필드 단위로 표시, 모바일 뷰포트 PASS.
- **064**: 서명 이미지와 감사 정보(시각·기기·IP 범위 정책은 architect 확인) 저장, 수정 불가.
- **065**: 51장째 거부, 순서 변경, 저장된 파일이 암호문(원본 바이트 미노출), 업로드 실패 시 임시 파일 잔존 없음. 세부는 N24 반영 후 확정.
- **066**: 업권별 샘플 청구가 4종 모두 렌더(생명·펫·배상책임은 양식 수집 완료분만. 미수집이면 `info/blockers.md` 참조하고 TASK를 '결정 대기'가 아니라 '데이터 대기'로 표시).
- **067**: 3탭 필터, soft 삭제 후 목록 제외·감사 기록.
- **068**: 위자드 시작→서명→저장→내역 확인 E2E PASS, 콘솔·네트워크 오류 0.

### M6 — 문서·전달 (트랙 G)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-070 | `DeliveryPort` 실체화 + Fake 어댑터 + `claim_transmission` 일반화 마이그레이션(M7) + 아웃박스 소비 | coder | 선행 대기 | G | `packages/shared/src/ports/delivery/**`, `apps/api/src/modules/delivery/**`, `packages/db/**`(마이그레이션만, 단일 소유 준수) | 061, 013, 019 |
| TASK-072 | 청구 PDF 생성(F12): 청구서+동의서+위임+첨부 병합, 해제 세션 내 메모리 처리 | coder | **결정 대기(PDF 생성 위치)** + 세부 확정 대기 | G/D | `apps/crypto-worker/src/render/**` 또는 `apps/web/src/features/claims/pdf/**`(결정에 따름) | 071 결과, 062, 065, 031, 066(해당 업권) |
| TASK-073 | 전달 채널 실 어댑터(벤더 팩스 / 대행자 인계 / 보험사 대안) + 발신번호 등록(F14, 벤더 채널일 때만) | coder | **결정 대기(N19)** | G | `apps/api/src/modules/delivery/adapters/**` | 070 |
| TASK-074 | **수동 다운로드 채널**(설계사 본인 다운로드·수동 발송, scope-draft §9 변형 0) — N19 결정 전 기본 채널 | coder | 선행 대기 | G | `apps/api/src/modules/delivery/adapters/manual/**`, `apps/web/src/features/claims/delivery/**` | 070, 072 |
| TASK-075 | 비대면 서명 링크(F16): 1회성 토큰·만료·2차 확인·시도 제한·제출 수신 | coder | 선행 대기 | G | `apps/api/src/modules/signing-links/**`, `apps/web/src/features/public-sign/**` | 062, 064, 070 |
| TASK-076 | 거래성 문자/알림톡 단건(F17) 어댑터 + 발신번호 등록 | coder | **결정 대기(벤더·발신번호는 미결 목록에 없음, Q-P2)** | G | `apps/api/src/modules/delivery/adapters/sms/**` | 070 |
| TASK-077 | 일괄 전송(A08)·청구내역 엑셀(A05)·고객별 청구 이력(A07) | coder | 선행 대기 | G | `apps/api/src/modules/claims/**`, `apps/web/src/features/claim-history/**` | 067, 074 |

done_when:
- **070**: 도메인 코드에 벤더 SDK import 0건(경계 lint), Fake로 제출→상태 변경→완료까지 통합 테스트, 채널 어댑터 계약 테스트 틀(실 어댑터가 같은 테스트를 통과해야 함), 마이그레이션이 M7을 `claim_transmission(channel, ...)`로 일반화(schema §9-7).
- **072**: 골든 PDF(한글·좌표) 비교 통과, 복호화 데이터가 디스크·로그에 남지 않음, 대용량 첨부 메모리 상한 테스트. **PDF 위치가 결정된 뒤 이 done_when을 확정**.
- **073**: 070의 계약 테스트 통과, 실패·재시도·취소(대기·예약만) 처리. 결정(N19) 후 어댑터별 세부 추가.
- **074**: 생성된 PDF를 해제 세션 안에서 다운로드, 전달 상태를 수기 입력, 다운로드가 감사에 기록.
- **075**: 만료·재사용·시도 초과 거부, 2차 확인 실패 시 정보 미노출, 토큰이 URL 로그에 남지 않음, 제출 파일 암호화 저장, 보안 반박 검토 포함.
- **076**: 본문에 개인정보 없음을 테스트로 확인, 070 계약 테스트 통과.
- **077**: 일괄 전송이 해제 세션 1회로 여러 건 처리, 엑셀은 마스킹 기본.

### M7 — 과금·운영·수명주기 (트랙 H/B)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-080 | 사용량 계량(원가 분석용): 팩스 장수·문자 건수·저장 용량 기록 | coder | 선행 대기 | B | `apps/api/src/modules/usage/**`, `packages/db/**`(M8 마이그레이션) | 070 |
| TASK-081 | 운영자 콘솔: 테넌트·요금제·사용량 조회, 민감정보 마스킹 외 표시 불가 | coder | 선행 대기 | C | `apps/admin/src/features/{tenants,usage}/**`, `apps/api/src/modules/admin/**` | 023, 080, 016 |
| TASK-082 | 요금제 한도 적용 + 개인 월 구독 결제(PG) + 조직 계약형 한도 덮어쓰기 | coder | **결정 대기(N6 잔여, N27)** | B | `apps/api/src/modules/billing/**` | 080 |
| TASK-083 | 약관·처리방침·위탁 동의 버전 관리(S07) | coder | 선행 대기 | B/C | `apps/api/src/modules/legal/**`, `apps/web/src/features/legal/**` | 016, 024 |
| TASK-084 | 해지·반출·파기(S08): 반출(본인 해제 세션) → 유예 → 파기 잡, 보관기간 경과 청구건 자동 파기 | coder | **세부 확정 대기**(암호화) | B/D | `apps/jobs/src/retention/**`, `apps/api/src/modules/tenants/exit/**` | 031, 016 |
| TASK-085 | 개인→조직 데이터 이관(N26 B/C) | coder | **결정 대기(N26, MVP는 이관 없음 가정)** | E/D | 미정 | N26 |

done_when:
- **080**: 팩스·문자 어댑터 호출마다 계량 행이 생성(Fake도), 중복 실행에도 이중 집계 없음.
- **081**: operator 계정으로 복호화 API 호출 시 거부, 마스킹 외 값이 응답에 없음(응답 스캔 테스트).
- **082**: 결정 후 확정. 인터페이스만 먼저 두려면 N6 잔여(A/B/C)와 무관한 "한도 조회·검사 함수"까지만.
- **083**: 약관 버전별 동의 기록, 신규 버전 게시 시 재동의 요구.
- **084**: 해지→유예 기간 후 파기 잡이 데이터와 키를 폐기(crypto-shred), 백업 속 잔존 정책은 architect·devops와 확인. N24(복구 없음) 반영본에 따라 반출 방식 확정.
- **085**: 결정 후 확정.

### M8 — 배포 (트랙 I)

| ID | 제목 | 담당 | status | 트랙 | 파일 영역 | 선행 |
|---|---|---|---|---|---|---|
| TASK-091 | Lightsail 확인 사항 정리(컨테이너 서비스 영속 스토리지·tmpfs/ulimit/스왑·IAM 연동·도메인/TLS·비용) | researcher | 착수 가능 | I | `info/**` | - |
| TASK-090 | 3앱 Dockerfile(같은 이미지·엔트리 분리) + `compose.prod.yml` + 로컬 prod 구성 재현(S1) | devops | 선행 대기 | I | `infra/docker/**` | 014, 017, 020, S0 핵심 흐름 E2E(068 또는 그 일부) |
| TASK-092 | 백업·복구 절차(`db-backup`·`db-restore`·`deploy` runbook) + 복구 훈련 1회 | devops | 선행 대기 | I | `infra/runbooks/**` | 090 |
| TASK-093 | S2 Lightsail 배포 스크립트·시크릿·KMS·CORS·도메인(app./admin./api.) 연결 | devops | **결정 대기(N21·N22·도메인 확보, TASK-091 결과)** | I | `infra/aws/**`, `infra/docker/**` | 090, 092, 091 |
| TASK-094 | Vercel 배포 설정(web·admin) + 보안 헤더(CSP·HSTS) | devops | 선행 대기 | I | `apps/web/vercel.json`, `apps/admin/vercel.json` | 020, 093 일부 |
| TASK-095 | Expo 셸(`apps/mobile`): 웹뷰, 푸시·딥링크·권한 브릿지만 | coder | **결정 대기(D-011 PoC 결과, N20)** | I | `apps/mobile/**` | 034, 002, 093(AASA·assetlinks) |
| TASK-096 | 배포 문서·API 명세(`docs/`) 갱신 | doc | 선행 대기(주기적) | I | `docs/**` | 각 마일스톤 종료 시 |

done_when:
- **091**: 항목별 결론(가능/불가/조건부)과 출처, 분기 제안(stack-proposal §7-2)에 대한 입력 한 장. 확정하지 않음.
- **090**: 로컬에서 `compose.prod.yml`로 3앱+PG 기동 후 핵심 흐름 E2E 통과, 이미지에 시크릿 없음.
- **092**: 백업→빈 DB 복구→데이터 일치 검증을 실제로 1회 수행하고 기록(DB6).
- **093**: 결정 후 확정(복구 훈련 통과, CORS 허용 목록이 `app.`·`admin.`만, 시크릿 커밋 0건, RP ID 불변 원칙 문서화).
- **094**: 보안 헤더 점검 PASS, 프리뷰 배포가 스테이징 API와 별도 RP ID만 사용.
- **095**: PoC 통과(키 영속·PRF 또는 N20 후퇴 경로 결정 반영), AASA·assetlinks 게시 확인.
- **096**: 엔드포인트·요청/응답·에러·인증·환경변수가 코드·schema와 일치(불일치 목록 0).

## 3. 병렬 묶음 (동시에 돌릴 수 있는 TASK)

같은 묶음 안에서는 파일 영역이 겹치지 않는다. 묶음은 위에서 아래 순서로 진행한다.

| 묶음 | 동시 실행 TASK | 조건 | 비고 |
|---|---|---|---|
| **W0 (지금)** | 001(진행 중), 002(진행 중), 011, 071, 091, 034, 005 | 각자 자기 디렉토리 | PoC는 루트 workspace 밖. 005는 reviewer 보고 후 |
| **W1 (001 완료 직후)** | 003, 004, 019, 014, 006 | 004만 루트 lint·tsconfig 소유. 014는 004 완료 후 시작하거나 임시 설정 사용(Master 판단) | 014가 004를 기다리면 003·019·006 먼저 |
| **W2** | 010, 020, 021, 050 | 010은 `packages/db` 단독. 020·021은 서로 다른 패키지 | 021 시각 완성은 006 이후 |
| **W3** | 012→013(직렬, `packages/db`), 병행: 015·016(012 후), 023, 024(015·016 후), 051(데이터) | `packages/db` 직렬 | 051은 상시 병렬 |
| **W4** | 018, 017, 032·030(N24 반영 후), 040(db) | 040은 013 후 `packages/db` 소유 | 암호화 TASK는 architect 반영 확인 |
| **W5** | 041→042·043·044·045(E 트랙 내부 병렬은 파일 분리 시), 052(db), 060 | db는 직렬 | 046·047은 암호화 후 |
| **W6** | 061(db), 062, 063, 064, 070(db 마이그레이션은 061 후 직렬) | 마이그레이션 순서 지킬 것 | 065는 세부 확정 후 |
| **W7** | 072(결정 후), 074, 075, 077, 080, 081, 083 | 072는 PDF 위치 결정 필요 | |
| **W8** | 090, 092, 094 → 093(결정 후), 095(PoC 후) | | |

연결(wiring): `apps/web` 라우트·`apps/api` 모듈 등록 파일(진입점)은 병렬 TASK들이 동시에 고치지 않도록, 각 마일스톤 끝에 Master가 지정한 한 워커가 연결 TASK로 처리한다(AGENTS.md §4). 위 TASK는 진입점 수정이 필요하면 멈추고 Master에게 보고한다.

## 4. 질문·가정 (Master 확인 요청)

| # | 내용 | 영향 |
|---|---|---|
| Q-P1 | schema §7은 RLS를 M9에 일괄 적용하지만 "초기부터 RLS 적용 상태로 개발"을 요구한다. 이 계획은 **마이그레이션마다 해당 테이블 RLS를 같은 TASK에서 증분 적용**하는 것으로 가정했다. architect 확인 필요 | 010·012·040·061 |
| Q-P2 | 문자/알림톡(F17)·발신번호 벤더 선택이 미결 목록에 없다. 결정 항목 신설 여부 | TASK-075·076 |
| Q-P3 | TASK-001의 `pnpm-workspace.yaml`이 `test/poc/**`를 workspace에서 제외하는지(PoC 의존성이 루트 lockfile을 건드리지 않도록) | W0 PoC 병렬 |
| Q-P4 | E9 대안(`ref.claim_line_policy`) 확정 여부. 이 계획은 E9 없이 진행하고 확정 시 TASK-061·060에 반영 | 060·061 |
| Q-P5 | TASK-072는 PDF 생성 위치에 따라 파일 영역이 `apps/crypto-worker`↔`apps/web`로 갈린다. 결정 전 영역 확정 금지 | 072 |
| 가정 | 일정(날짜)과 TASK별 공수는 적지 않았다. 공수는 scope-draft §3의 S/M/L을 따르며 결정 대기 구간이 풀려야 추정 가능 | - |
| 가정 | TASK-001·002의 구체 done_when은 각 디스패치가 정본이고, 여기 기재는 요약이다 | - |
| 가정 | 암호화 TASK(030~033·046·065·072·084)는 N24 반영본(`plan/decisions.md`·`schema.md`)을 읽은 뒤 done_when을 확정한다. 지금은 읽기만 했으며 반영 내용을 추측해서 쓰지 않았다 | M-ENC |
