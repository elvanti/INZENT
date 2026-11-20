# 백엔드 기능 전수 조사 (사실 조사, 2026-11-20)

범위: apps/api/src, apps/jobs/src, packages/db, packages/crypto-core/src, packages/pdf/src. 계획은 포함하지 않는다.
표기: [확인]=코드에서 직접 읽음, [추정]=정황, [미확인]=열어보지 못함.
줄 수는 `apps/api/src` 기준. 라우트 본문 전부를 읽지는 않았고, auth·files·signing 전체와 sensitive·claims 일부는 읽었다. 나머지 모듈은 라우트 목록·import·grep으로 파악했다.

## 1. 기능 목록

공통: 모든 라우트는 `/v1` 접두. 인가는 `requireAccess`(JWT Bearer) → `requireTenant`(DB에서 현재 membership 조회) → `permit(req, '<permission>')`(shared `authorizeRole`) 순서다. 테스트는 `apps/api/test/<모듈>.test.ts`(PGlite 기반)로 모듈마다 있다.

| 모듈(줄 수) | 엔드포인트 | 하는 일 | 주 사용 심볼 | 테스트 |
|---|---|---|---|---|
| modules/auth (527) | POST /auth/signup, /login, /login/mfa, /refresh, /logout, /password-reset/request, /password-reset/confirm, /totp/setup, /totp/confirm, /totp/verify, /invitations/accept | 이메일 가입(솔로 테넌트 생성), Argon2id 로그인, TOTP·백업코드 MFA, refresh 1회용 회전(`__Host-rt` 쿠키, Origin 검사), 비밀번호 재설정(메일), TOTP 등록·step-up, 초대 수락 | DB 함수 `app.signup_solo`, `auth_login_lookup`, `auth_session_create`, `auth_refresh_rotate`, `auth_logout`, `password_reset_*`, `totp_*`, `mfa_recovery_code_use`, `auth_session_mfa`, `accept_invitation`. TS는 `auth/{jwt,totp,crypto}`, `audit`, `RateLimiter`, `KeyProvider`, `Mailer` | auth.test, rate-limit.test, mfa-fresh.test |
| modules/tenants (336) | GET /me, POST /me/active-tenant, GET /me/features, GET /tenant/members, PATCH /tenant/members/:userId, POST /tenant/invitations, GET /audit | 내 정보와 소속 조직, 테넌트 선택(세션 갱신), 기능 플래그, 구성원 역할 변경, 초대 발송, 감사 로그 조회 | `deps.db.user/tenant`, `audit`, `Mailer`. 상세는 [미확인](라우트만 확인) | tenants.test, audit.test |
| modules/members (275) | GET·POST /tenant/assistant-assignments, POST …/revoke, GET·POST /tenant/support-access, POST …/:id/revoke | 보조자 배정, 운영자 지원 접근 승인·회수 | `app.support_access_grant`, audit `support_access` | members.test |
| modules/customers (329) | GET·POST /customers, GET·PATCH·DELETE /customers/:id | 고객 CRUD, 이름·전화 검색, 중복 탐지, 주민번호 마스킹(평문 불가) | shared `validateCustomerInput`, `findDuplicatesOf`, `matchesName`, `maskRrn`, `isPhoneQuery` | customers.test |
| modules/customer-records (405) | GET·POST·DELETE /customers/:id/relations[/:relatedId], GET·POST /customers/:id/policies, PATCH·DELETE /policies/:id | 가족·관계 연결(역관계 자동), 보험 계약 CRUD | shared `withInverse`, `validatePolicyInput`, `summarizeCustomerPolicies` | customer-records.test |
| modules/claims (481) | GET·POST /claims, GET·PATCH·DELETE /claims/:id, PUT /claims/:id/targets, POST /claims/:id/status, /reclaim | 청구 CRUD, 낙관적 잠금(version), 대상 보험사, 상태 전이, 재청구. 양식 검증은 게시본 템플릿(`ref.claim_template`) 기준 | shared `parseTemplate`, `validateValues`, `splitBySensitivity`, `claimTabOf`, `RECLAIMABLE_STATUSES` | claims.test, documents.test |
| modules/claim-files (282) | GET·POST /claims/:id/attachments, PUT …/attachments/order, DELETE …/:attachmentId, GET·POST /claims/:id/signatures | 첨부 순서·삭제(합계 50장), 대면 서명 행 등록, 서명 후 잠김 | shared `CLAIM_ATTACHMENT_*`, `PARTY_ROLES`; `insertInPersonSignature`(sensitive에서 import) | claim-files.test, signature-stroke.test |
| modules/files (188) | POST /files, PUT·GET /files/:id/content | 암호문 파일 등록(메타+DEK 래핑본) → 본문 업로드(길이·sha256·봉투 헤더 검증) → 다운로드(감사 `download`). 최대 20MB | crypto-core `readEnvelopeHeader`, `ObjectStore`, `keys.ts` | files.test |
| modules/sensitive (496, index.ts) | PUT·GET /customers/:id/sensitive, GET /files/:id/key, GET /claims/:id/signatures/:signatureId/stroke, POST /claims/:id/documents, /document-ready | 유일하게 `bz_crypto` 풀을 쓴다(`deps.db.crypto`). 민감 필드와 서명 획 암호문을 읽고 쓰며, 요청 기기 앞 래핑본만 반환. 청구 문서 등록, 문서 업로드 완료 후 `document_ready` 전이. 최근 MFA(5분)와 기기(dev) 필수 | `readEnvelopeHeader`, `ENC_FIELD_TYPE_IDS`, `DataKeyBundle`, `isMfaFresh`, `ObjectStore.exists` | sensitive.test |
| modules/signing (351) | 설계사: POST·GET /claims/:id/signing-links, POST /signing-links/:id/revoke. 고객(비로그인): POST /public/sign/open, /verify, /keys, /submit | 72시간 서명 링크(토큰은 sha256만 저장), 생년월일 확인(DB 안에서 비교, 5회 실패 시 잠김), 설계사 기기 공개키 제공, 고객 브라우저가 암호화한 서명 제출. IP별 속도 제한 | `RateLimiter`, `newToken`, `readEnvelopeHeader`, 서명 규칙은 DB 0015 | signing.test |
| modules/consents (228) | GET /consent-documents, GET·POST /customers/:id/consents, POST /consents/:id/revoke | 동의서 문서 목록(`ref.consent_document`), 동의 기록·철회 | shared `resolveConsentStatus`, `validateConsentRecord` | consents.test |
| modules/devices (231) | POST /devices/first, /devices/:id/use, GET /devices, POST /me/key-setup-ack, GET /recipient-keys | 디바이스 공개키 등록(최초 기기·초기 키 설정), 이 세션의 기기 선택(`dev` 클레임), 수신자 키 조회 | DB 0012, audit `device_register`, `key_setup` | devices.test |
| modules/insurers (62) | GET /insurers?line= | `ref.insurer`·`insurer_line` 읽기 전용 목록. 팩스번호는 내보내지 않고 유무만 | `ref.*` | insurers.test |
| routes/health (21) | GET /health | 헬스 체크 | - | health.test |
| plugins/auth (29), plugins/tenant (52) | 라우트 없음 | `requireAccess`와 `HttpError`(auth.ts), `requireTenant`·`permit`·`isMfaFresh`(tenant.ts) | `authorizeRole` | mfa-fresh.test |
| auth/{config,crypto,jwt,key-provider,totp} (30+21+53+25+51) | - | `AuthDeps` 정의와 TTL 상수, 토큰·해시·페퍼 HMAC, 자체 HS256 JWT(`use`=access/mfa), `LocalKeyProvider`(AES-256-GCM, TOTP 시크릿 봉투), TOTP 계산 | `KeyProvider` | auth.test |
| db.ts (41) | - | `DbRunner`: anon/user/tenant/crypto 4종 트랜잭션 래퍼(`SET LOCAL`은 `@bozone/db`의 `withTenant`·`withUser`) | `@bozone/db` | 전 모듈 |
| audit.ts (50) | - | `audit.append`(해시 체인, DEFINER)를 도메인과 같은 트랜잭션에서 호출. meta 키 허용 목록 검사 | shared `checkAuditMetaKeys` | audit.test |
| rate-limit.ts (59) | - | 메모리 고정 창 카운터. 인스턴스 로컬이며 auth·signing이 각자 `new RateLimiter` | - | rate-limit.test |
| adapters/fs-object-store (42) | - | `ObjectStore` 파일시스템 구현(`BZ_OBJECT_DIR`) | `ObjectStore` | files.test 간접 |
| logging.ts (51) / errors.ts (71) / keys.ts (51) / openapi-diff.ts (83) | - | pino 허용 목록 직렬화와 주민번호 마스킹, 오류 규약 `{error:{code,message,requestId,issues?}}`, DEK 번들 검증·삽입과 PG 오류 매핑, OpenAPI 스냅샷 비교 | - | log-leak.test, openapi.test |
| jobs/outbox (85) | CLI·스케줄러 없음 | `dispatchOnce(db, handlers)`: 테넌트 순회, `FOR UPDATE SKIP LOCKED`, at-least-once, 최대 8회 | `Sql`, `inJobTenant`, 역할 `bz_jobs` | jobs.test |
| jobs/audit-verify (113) | 〃 | `verifyChain`: 해시 체인 재계산과 `chain_head` 대조 | shared `verifyAuditChain` | jobs.test |
| jobs/seed-import (145) | 〃 | `importSeed(db, files)`: data/ 템플릿·보험사·양식 배치를 ref에 멱등 반영(게시본 내용 변경 시 실패) | shared `validateSeedFiles` | jobs.test |
| packages/db | - | SQL 마이그레이션 16개(0000~0015), 러너(체크섬·advisory lock), `withTenant`·`withUser`·`assertAppRole`, Drizzle 스키마(`app`, `ref`) | - | test 약 20개(격리·RLS·불변식·각 마일스톤) |
| packages/crypto-core | - | HPKE P-256, DEK, 봉투 암호화, 기기 키. WebCrypto만 사용(브라우저·Node 공용). 서버는 `readEnvelopeHeader`만 import | - | test 4개와 골든·RFC9180 벡터 |
| packages/pdf | - | pdf-lib 오버레이·병합·한글 폰트 서브셋 | - | test 2개 |

핵심 구조 사실:
- **서버는 평문 민감정보를 다루지 않는다** [확인]. 암호화·PDF 생성은 브라우저에서 한다. `@bozone/crypto-core`와 `@bozone/pdf`는 `apps/web`이 쓰는 라이브러리다. apps/api가 쓰는 건 `readEnvelopeHeader` 하나뿐이다. 이 둘은 백엔드 기능이 아니므로 front/back 분리 시 어느 쪽에 둘지 정해야 한다.
- 테넌시: 요청마다 트랜잭션 하나에 `set_config(..., true)`로 `app.tenant_id`·`user_id`·`role`·`device_id`를 건다(packages/db/src/tenant.ts:54-68). RLS는 DB 정책이다. 이미 컨텍스트가 있으면 거부한다(:36-44). 접속 역할이 슈퍼유저·BYPASSRLS면 시작할 때 `assertAppRole`로 거부한다(:90-106).
- 감사 로그: DB 함수 `audit.append` 한 곳으로 호출하고 도메인과 같은 트랜잭션에 넣는다. 메일 발송은 트랜잭션 밖이다(auth/routes.ts:369-374).
- 비로그인 경로: `/auth/*`와 `/public/sign/*`. 속도 제한은 auth(login, login/mfa, password-reset/request)와 signing(public)에만 있다.

## 2. CMS성 기능

- **관리자·콘텐츠 관리 API·화면은 apps/api에 없다** [확인]. `ref.*`를 쓰는 SQL은 모두 읽기 전용이다(`GET /insurers`, `GET /consent-documents`, 청구 템플릿 조회 claims/routes.ts:155·312).
- 보험사 카탈로그·청구 템플릿·양식 배치는 저장소 `data/`의 파일을 `apps/jobs/src/seed-import.ts`(`importSeed`)로 `ref` 테이블에 반영하는 방식이다. 현재 `data/`에는 `claim-templates/{liability v0, life v1, non_life v1, pet v1}.json`만 있다 [확인]. 보험사 마스터·양식 배치 파일의 위치는 [미확인]이다. `validateSeedFiles`가 정의한 경로 규약을 보면 알 수 있다.
- `importSeed`를 호출하는 실행 파일(CLI·스크립트)이 없다. import 대상은 테스트뿐이다 [확인, grep]. 운영에서 실행할 경로는 아직 없다.
- 개발 편의: `BZ_DEV_SEED=1`(PGlite 전용)이면 server.ts:44-69가 data/ 템플릿을 published로, '(개발용)' 가짜 보험사를 직접 INSERT한다. 운영에서는 config가 거부한다.
- 같은 맥락의 DB 역할 `bz_operator`("운영자 콘솔 API, 고객·청구 테이블 권한 없음", 0000:19)가 있으나 이 역할을 쓰는 코드는 없다. `app.support_access_grant`는 있다(members). SPECS에는 "admin 페이지는 web으로 완료 예정"이라고만 적혀 있다. 요약: CMS는 없고 파일 시드 → jobs import 설계만 있으며, 실행기가 아직 없다.

## 3. 현재 구조

- **레이어링**: 라우트 파일 하나에 zod 스키마 + 인가 + 트랜잭션 + **SQL 직접 작성(drizzle `sql` 템플릿, ORM 쿼리 빌더 미사용)** + 응답 매핑이 함께 있다 [확인: auth, files, signing, sensitive, claims, insurers]. 서비스·리포지토리 계층은 없다. 도메인 규칙은 세 곳에 나뉜다. (a) DB 트리거·SECURITY DEFINER 함수(`app.*` 다수), (b) `@bozone/shared`의 순수 함수(검증·상태·마스킹), (c) 라우트 인라인 SQL. `claims/routes.ts`에는 `loadClaim`, `latestTemplate`, `checkValues` 같은 파일 내부 헬퍼가 있다. 외부 모듈이 import하는 것은 `sensitive`의 `insertInPersonSignature`(claim-files가 사용)와 `keys.ts`뿐이다.
- **의존 주입**: 클로저 팩토리다. `xxxRoutes(deps: AuthDeps): FastifyPluginAsyncZod`를 `app.ts:61-78`이 `/v1` 아래 등록한다. `AuthDeps`(auth/config.ts:4-24)는 db, jwtSecret, pepper, keyProvider, mailer, objectStore, webBaseUrl, allowedOrigins, rateRules, now를 담는다. 이름이 AuthDeps이지만 사실상 앱 전체 의존 묶음이다. `deps.now`로 시계를 주입한다. Fastify 데코레이터·DI 컨테이너는 쓰지 않는다. `req.auth`와 `req.tenant`만 declaration merging으로 확장한다. `authRoutes`와 `signingRoutes`는 각자 `RateLimiter`를 따로 만든다.
- **조립(composition root)**: `server.ts`의 `startServer(c)`. PGlite(개발)와 pg Pool(운영) 분기, `LocalKeyProvider`, `logMailer`, `FsObjectStore`를 여기서 만든다. 직접 실행 판정은 `import.meta.url === file://argv[1]` 또는 `argv[1]`이 `server.ts`로 끝나는지 본다.
- **설정·비밀**: `config.ts`는 zod로 `process.env`를 파싱한다(fail fast, 오류에 값 미출력, 운영 모드 제약 `superRefine`). 비밀(JWT·페퍼·TOTP 키)은 env의 base64url이다. `key-provider.ts`는 `LocalKeyProvider`(env 32바이트)뿐이고 KMS 어댑터는 없다("운영 KMS 어댑터 전까지"). `ref.kms_key_version`에 TOTP 키 버전이 DB 행으로 있다.
- **에러 모델**: `HttpError(statusCode, code, message)`(plugins/auth.ts:11)를 던진다. 위치가 plugins/auth라서 errors.ts·rate-limit.ts·keys.ts가 모두 plugins/auth에서 import한다. 전역 `errorHandler`가 `{error:{code,message,requestId,issues?}}` 규약으로 변환한다. 5xx는 내부 메시지를 숨기고 `internal_error`로 보낸다. 검증 오류는 400 `validation_failed`다. PG 오류는 `e.cause.code`(23505, 42501, P0001 등)로 판별해 `HttpError`로 매핑하는 코드가 모듈마다 반복된다(`pg()`, `pgCode()`, `mapDbError`, `mapKeyError`).
- **로깅**: Fastify 내장 pino에 `loggerOptions`(허용 목록 req·res·err 직렬화, 쿼리·본문 미기록, `authorization`·`cookie` redact, 주민번호 모양 마스킹). requestId는 서버가 생성하고(`genReqId`) 헤더 `x-request-id`로 반환한다. 들어온 헤더는 믿지 않는다. 개발용 메일러는 `console.info`를 쓴다.
- **OpenAPI**: `@fastify/swagger` + zod 변환. `pnpm --filter @bozone/api openapi:write`가 스냅샷을 쓰고, `openapi.test`가 비교한다. 프런트와의 계약 경로다. 스냅샷 파일 위치는 [미확인].

## 4. OOP 적용 후보

이미 클래스·인터페이스인 것: `ObjectStore`·`Mailer`·`KeyProvider`·`DeliveryPort` 포트(`packages/shared/src/ports/*`), `FsObjectStore`(adapters/fs-object-store.ts:7), `LocalKeyProvider`(auth/key-provider.ts:6), `RateLimiter`(rate-limit.ts:13), `DbRunner` 인터페이스(db.ts:11), `HttpError`.

| 후보 | 근거(파일:줄) | 판단 |
|---|---|---|
| 메일러 어댑터 | server.ts:82-91은 `logMailer()`가 즉석 객체다. config.ts:40은 `BZ_MAILER: 'log'`만 허용하고, 운영은 어댑터 미존재로 막힘(:52-53) | 클래스화 가치 높음. `LogMailer`와 SES·Resend 어댑터를 같은 포트로 두고, 팩토리를 config로 선택하게 |
| ObjectStore 운영 구현 | fs-object-store.ts 주석, config.ts:37("운영은 S3/MinIO 어댑터 TASK-090") | 포트는 이미 있다. S3 어댑터 클래스만 추가하면 된다. 컨테이너화의 핵심(6절 참고) |
| KeyProvider KMS 어댑터 | key-provider.ts:1, config.ts:27 | 포트 존재. KMS 구현체 추가 후보 |
| RateLimiter 저장소 | rate-limit.ts:3-4("인스턴스가 늘면 공유 저장소 어댑터") | `RateLimitStore` 인터페이스 후보. 메모리는 기본 구현으로 유지. 인스턴스를 늘리지 않으면 불필요 |
| 리포지토리 | 라우트에 raw SQL 직접(예: signing/routes.ts:75-107, files/routes.ts:98-102, claims/routes.ts:223-228·275-281). `loadClaim`·`latestTemplate` 같은 파일 내부 함수가 이미 리포지토리 역할을 한다 | 모듈별 `XxxRepository`(생성자로 `Tx` 또는 `DbRunner` 수신)로 SQL 이동은 가치가 있다. 단 SQL 상당 부분이 DB 함수·트리거에 이미 있어 TS 쪽 얇음. 효과는 라우트 파일(300~500줄) 슬림화와 단위 테스트 용이성 |
| 서비스 | 인가→트랜잭션→감사→에러 매핑이 라우트마다 반복(예: sensitive/index.ts:394-400, :455-460의 dev·MFA 문지기가 두 핸들러에 복제) | `ClaimService`, `SigningService`, `AuthService`(startSession, checkTotp가 auth/routes.ts 클로저 안에 있음 :98-156) 후보. 클로저 속 `access()`·`startSession`·`checkTotp`는 클래스 메서드로 옮기기 좋음 |
| 에러 | `HttpError`가 plugins/auth.ts에 있고 PG 코드 매핑이 모듈마다 중복 | 파일 이동과 `DomainError` 계층, 공통 `mapPgError`로 일원화 후보 |
| 감사 | audit.ts의 `audit(tx, req, e)`는 Fastify `req`를 직접 받음 | `AuditLog` 서비스로 감싸고 요청 컨텍스트(requestId·ip·ua)를 값 객체로 받게 하는 후보. HTTP 의존 제거 |
| jobs | outbox `dispatchOnce(db, handlers)`는 함수+핸들러 맵, `Sql` 인터페이스 | 핸들러는 전략 패턴으로 이미 충분. `OutboxDispatcher` 클래스 래핑은 선택. 필수 아님 |
| 설정 | `Config`는 평면 객체 | 그대로 유지가 낫다 |

**바꾸지 않는 편이 나은 곳**:
- `packages/shared`의 순수 함수 엔진(템플릿 DSL·`validateValues`, 청구 상태, 고객 검증, 동의 판정, 감사 체인 `verifyAuditChain` 등). 입출력이 값이고 브라우저·서버가 공유한다. 클래스화하면 front 번들이 오히려 불리하다.
- `auth/{jwt,totp,crypto}.ts`. 상태 없는 순수 함수이며 53줄 이하다.
- `withTenant`·`withUser`·`assertAppRole`(packages/db/src/tenant.ts). 함수 하나가 트랜잭션 경계와 컨텍스트 누수 방지를 책임지는 구조가 명료하다.
- `DbRunner`는 이미 인터페이스 + 팩토리(db.ts:24)다.
- 마이그레이션 러너(`loadMigrations`·`migrate`). 함수형으로 충분하다.
- zod 스키마와 라우트 선언. Fastify 플러그인 팩토리 형태는 유지하고 내부만 서비스에 위임하는 편이 낫다.
- 클래스 상속 계층은 어디에도 근거가 없다(합성·인터페이스만).

## 5. 런타임·배포

- **엔트리포인트**: `apps/api/src/server.ts`(`tsx`로 직접 실행. 스크립트는 `dev`=`tsx watch`, `start:dev`. **빌드 스크립트·`start` 없음**, tsc는 `typecheck`(noEmit)만). `apps/jobs`는 엔트리·스크립트가 없는 라이브러리이고 테스트로만 호출된다. 운영 컨테이너·빌드는 TASK-090으로 미룬 상태다(server.ts:2). 저장소에 Dockerfile·compose·infra 디렉터리는 없다 [확인, glob]. docs/infra에는 `ci-policy.md`만 있다. SPECS §8은 "docker compose 로컬 → Lightsail 컨테이너 → EC2·DB 분리"를 예고한다.
- **환경변수(이름만)**: `BZ_ENV`, `PORT`, `HOST`, `BZ_LOG_LEVEL`, `BZ_DB_URL_APP`, `BZ_DB_URL_CRYPTO`, `BZ_DEV_PGLITE`, `BZ_DEV_SEED`, `BZ_JWT_SECRET`, `BZ_PEPPER`, `BZ_TOTP_KEY`, `BZ_TOTP_KMS_VERSION`, `BZ_WEB_BASE_URL`, `BZ_ALLOWED_ORIGINS`, `BZ_OBJECT_DIR`, `BZ_MAILER`. 마이그레이션·시드 import용 소유자 접속 정보를 읽는 코드는 없다(`migrate`는 라이브러리). 환경변수 이름은 config.ts 기준이며, jobs용 변수는 코드에 없다.
- **외부 의존**: PostgreSQL(확장 pgcrypto·citext·pg_trgm 필수, 역할 `bz_owner`·`bz_app`·`bz_crypto`·`bz_jobs`·`bz_operator`를 0000이 생성하며 비밀번호는 외부 주입), 로컬 파일시스템(`BZ_OBJECT_DIR` 기본 `.data/objects`), 메일(운영 구현 없음), KMS(없음, env 키), `data/claim-templates` 경로를 server.ts:45가 `import.meta.url` 상대경로(`../../../data/claim-templates/`)로 읽는다(개발 시드 전용). 웹 기준 URL·허용 Origin(CORS 아님: refresh·logout의 CSRF용 Origin 검사). `@fastify/cors` 등록은 보이지 않는다(app.ts에 없음). 아직 CORS 설정 없음 [확인, 배포 전 설정이라는 SPECS와 일치].
- **네이티브 의존**: `@node-rs/argon2`(플랫폼 바이너리, 이미지 베이스 선택에 영향).
- **컨테이너화 시 걸리는 점**:
  1. 로컬 파일 저장(`FsObjectStore`): 컨테이너 볼륨이 필요하거나 S3/MinIO 어댑터가 필요. 인스턴스를 2개 이상 두면 파일 공유 불가.
  2. 키가 env의 base64url(파일이 아님). KMS 전까지 컨테이너 시크릿 주입으로 충분하나, 키 파일 로딩 코드는 없다.
  3. 메모리 속도 제한과 단일 인스턴스 전제(rate-limit.ts:3).
  4. 워크스페이스 의존이 소스 TS를 직접 가리킨다: `@bozone/db`의 `exports`가 `./src/index.ts`이고 빌드 단계가 없다 [확인]. 컨테이너 이미지에 packages 소스와 tsx(또는 번들링)가 필요하다. `@bozone/shared`도 같은 방식으로 추정한다 [추정, shared package.json 미확인].
  5. 마이그레이션 파일 경로 `MIGRATIONS_DIR`(packages/db/src/paths.ts)를 소스 트리 상대경로로 푼다 [추정, 내용 미확인]. 이미지에 migrations 폴더를 포함해야 한다.
  6. 마이그레이션·시드 import·outbox·감사 검증의 **운영 실행 경로 부재**(CLI·cron 없음).
  7. `PORT` 기본 8080, `HOST` 기본 127.0.0.1이라 컨테이너에선 0.0.0.0 지정이 필요하다.
  8. 개발용 PGlite는 `@electric-sql/pglite`(devDependency)이며 `startServer`가 동적 import로 쓴다. 운영 이미지에선 제외 가능하다.
  9. 종료 처리는 SIGTERM·SIGINT에서 `close()` 후 `process.exit(0)`이다(server.ts:124-129).

## 6. 위험·미결

1. **web과 공유하는 코드**: `packages/shared`(128개 이상 파일, 순수 로직·포트·zod)와 `crypto-core`·`pdf`는 apps/web도 import한다 [확인: web package.json이 `@bozone/pdf`를 포함]. 분리 시 shared의 소유 위치가 최대 결합점이다. 백엔드는 `@bozone/shared`에서 `claims`, `customers`, `consents`, `policies`, `templates`, `audit-chain`, `ports`, `roles`, `codes` 등을 쓴다. apps/web이 `@bozone/db`를 쓰는지는 [미확인]이나 db 패키지는 "브라우저 import 금지"로 선언돼 있다.
2. **OpenAPI 스냅샷·타입이 프런트와의 계약인지 [미확인]**: web이 API 타입을 어떻게 얻는지(생성 클라이언트·수기 타입) 조사하지 않았다.
3. **DB 중심 도메인 로직**: 규칙의 상당수가 SQL 함수·트리거(마이그레이션 16개)에 있어, TS를 리포지토리·서비스로 재구성해도 DB 계약은 그대로 남는다. 오류 매핑이 `e.cause.code`와 트리거 메시지 문자열(예: `'not wrapped'`, `'illegal claim transition'`, `'fax_bundle'`, `'customer_rrn_storage'`)에 의존해 메시지 변경이 곧 API 오류 코드 변경이 된다.
4. **테스트 인프라 결합**: api·jobs·db 테스트가 PGlite 인메모리에 `lowerRole`로 역할을 내려 흉내 낸다. 운영(실제 `bz_app`·`bz_crypto` 풀 로그인)과 다르며, `pg-real.test.ts`는 존재하나 실행 조건은 [미확인]. `vitest run --root ../..`로 루트에서 실행하는 구조라 back을 별도 repo·패키지로 떼면 경로 설정이 깨진다.
5. **sensitive → claim-files 의존**: `insertInPersonSignature`가 모듈 index에서 export되어 claim-files가 import한다(sensitive/index.ts:77). `bz_crypto` 경계(R9: 이 모듈만 암호문을 다룸)와 교차하므로 리팩터링 때 경계 규칙을 먼저 확인해야 한다.
6. **outbox 생산자 부재**: 프로덕션 코드에서 `app.outbox_event`에 INSERT하는 곳이 없다(grep은 테스트·픽스처만 검출). DB 트리거가 넣는지는 [미확인]. 핸들러도 등록된 것이 없다. 아웃박스는 아직 소비 측 뼈대뿐일 가능성이 높다 [추정].
7. **`AuthDeps` 과적재**: 이름과 달리 앱 전체 의존이다. 분리·클래스화 때 먼저 손댈 후보다.
8. **미열람(미확인)**: `modules/tenants`·`members`·`devices`·`consents`·`customer-records`·`customers` 각 본문 로직, `shared`의 세부 export, `schema/app.ts`와 `ref.ts`(Drizzle 스키마가 쿼리에 쓰이는지 여부, 라우트는 raw SQL만 보임), 마이그레이션 SQL 본문(함수 목록), `apps/web`의 API 호출 방식, `paths.ts`, `.github/workflows/ci.yml`의 실제 단계, `plan/stack-proposal.md`의 목차.
9. 작업 트리에 미커밋 변경이 있다: `.github/pull_request_template.md`, `.gitignore` 수정과 `key-lifecycle.md`(미추적). 이번 조사와 무관하나 분리 작업 전에 정리가 필요하다.
