# REFACTOR_PLAN v0.1 반박 검토 (code-reviewer, 2026-11-20)

대상: `REFACTOR_PLAN.md`(architect 초안 v0.1). 근거: `refactor/inventory-{back,front,shared-infra}.md`와 실제 코드(기준 작업 트리 = `ba5323d` + 미커밋 문서). env.md는 열지 않았다.
방법: 계획서 주장을 코드로 직접 대조(grep·sed·wc). 실행 테스트는 하지 않았다(정적 검토).

## 판정: **ACCEPT-WITH-CHANGES**

방향(A·B1·C2·D1·E1·G2·H2·SMTP)은 코드 사실과 대체로 맞는다. 하지만 아래 High 6건은 계획대로 진행하면 **동작 회귀·보안 경계 무력화·오픈 불가**로 이어지므로, P0 착수 전에 계획서에 반영해야 한다.

## 발견

| # | 심각도 | 계획서 절 | 문제 | 근거 파일:줄 | 제안 수정 |
|---|---|---|---|---|---|
| H1 | High | §4.3 repo 행, §5 R30 | "repo가 PG 오류를 mapPgError로 변환"하면 **커밋 시점 오류를 놓친다**. `data_key_check_wrapped`는 DEFERRABLE INITIALLY DEFERRED 제약 트리거라 오류('not wrapped')가 리포지토리 메서드가 아니라 COMMIT에서 난다. 현재는 `deps.db.tenant(...).catch(mapDbError)`로 트랜잭션 바깥에서 잡는다 | packages/db/migrations/0003_m2_keys.sql:201-202, 0008_m6_documents.sql:30, apps/api/src/modules/sensitive/index.ts:400·439, claim-files/routes.ts:67 | 오류 매핑 위치를 "트랜잭션 경계(DbRunner 래퍼 또는 서비스의 tx 호출부)"로 규정. repo는 매핑하지 않는다. R30 매핑 표 테스트에 '커밋 시점 오류' 사례를 필수로 넣는다 |
| H2 | High | §5 R35, §4.3 "다른 모듈은 서비스 인터페이스로만 참조" | `insertInPersonSignature(tx, …)`는 claim-files의 **호출자 트랜잭션(bz_app 풀) 안에서** 실행된다(청구 존재·파일 용도 확인과 원자적). "sensitive 서비스를 주입"하고 서비스가 자기 트랜잭션을 열면 원자성이 깨지거나(다른 풀), 같은 풀이면 `assertNoContext`로 실패한다. 또 이 함수는 bz_crypto가 아니라 앱 풀에서 돈다 | apps/api/src/modules/claim-files/routes.ts:254-277, sensitive/index.ts:77, packages/db/src/tenant.ts:36-44·57-59 | 모듈 간 협력은 **tx를 인자로 받는 repo/함수 인터페이스**(`SignatureWriter.insertInPerson(tx, …)`)로 한정. 규칙 "서비스는 다른 서비스를 tx 안에서 호출하지 않는다, tx는 요청당 서비스 한 곳에서만 연다"를 ARCHITECTURE.md 필수 항목으로. R35 done_when에 "핸들러별 트랜잭션 개수·풀·순서 불변(전후 표)" 추가 |
| H3 | High | §5 R10·R12 순서, done_when | R10 이동 직후 eslint 경계 규칙의 `files` glob(`apps/**`, `packages/**`, `apps/web/**`, `apps/api/src/modules/sensitive/**`)이 실제 파일과 하나도 맞지 않아 **R1·R4·R9·web `crypto` 전역 금지가 조용히 꺼진다**. `boundaries.test.mjs`는 가상 경로로 lint하므로 계속 초록이다. R10 done_when "lint 초록"은 공허하다. 또 web keystore 예외 규칙은 `eslint.config.mjs`에 있는데 R10 파일 영역에 없다 | tooling/eslint/boundaries.mjs:14-23·82, boundaries.test.mjs:2·21-28, eslint.config.mjs:16·26 | R10과 R12(+eslint.config.mjs 경로)를 **같은 커밋**으로 묶는다. 경계 테스트에 "각 AREA glob이 실제 파일 1개 이상에 매치" 검사를 추가하고, 실제 파일 경로로 위반 fixture를 lint하는 사례를 둔다 |
| H4 | High | §5 R45, §9 | `req.ip`는 속도 제한만이 아니라 **감사 해시 체인(audit_log.ip), 세션 생성, 비밀번호 재설정, 대면 서명 증빙 행**에 기록된다. 프록시 뒤에서 trustProxy가 없으면 모두 프록시 IP가 영구 기록되고, 과하게 신뢰하면(`true`·홉 수) 위조 XFF가 불변 감사 체인에 들어간다. 구성은 Caddy→nginx→api 2홉이다 | apps/api/src/audit.ts:48, modules/auth/routes.ts:108·363, claim-files/routes.ts:274, rate-limit.ts:59 | R45를 ★로 올리고 범위를 "모든 req.ip 소비처"로 넓힌다. trustProxy는 홉 수가 아니라 **내부 네트워크 CIDR(고정 subnet)**로, nginx는 XFF를 append가 아니라 edge 값으로 덮어쓰기(`set_real_ip_from`), edge 외 포트 미게시. done_when: 비신뢰 출처의 위조 XFF가 audit·session·signature·rate-limit 모두에서 무시되는 테스트 |
| H5 | High | §5 P4·P6, §7 (빠진 TASK) | **운영 기준 데이터 부트스트랩이 없다.** ① `ref.kms_key_version`(id 1, totp_secret) 행은 개발 PGlite 경로에서만 INSERT되고 마이그레이션·importSeed 어디에도 없다 → 운영에서 TOTP 등록이 FK로 실패한다. ② `data/`에는 claim-templates만 있고 `insurers/*.json`·`claim-forms/**`가 없다 → seed:import 후에도 보험사 0건이라 청구 대상 지정 불가 | apps/api/src/server.ts:29-31, packages/db/migrations/0002_m2_tenancy_auth.sql:126, packages/shared/src/seed/validate.ts:94, `ls data/` | P4에 "R48 운영 부트스트랩"(kms_key_version 행을 마이그레이션 또는 CLI `bootstrap`으로, 운영 보험사·양식 데이터 작성/검증 경로) 추가. §7 체크리스트 '데이터'에 "ref 필수 행 존재 검사(빈 DB → migrate → seed → TOTP·청구 대상 E2E)" 추가. R44 done_when을 빈 DB 기준으로 |
| H6 | High | §3 결정 목록, §5 R40 의존 | **오픈 경로가 비필수 P3(80만~110만 토큰, 최대 위험)에 직렬로 묶여 있다.** R40(빌드)·R41·R42(어댑터)·R43~R45는 레이어링과 기술적 의존이 없다(포트는 이미 있음, server.ts 조립만 바꾸면 됨). 사용자에게 "리팩터 먼저 vs 오픈 먼저" 결정이 제시되지 않았다 | REFACTOR_PLAN.md:279(R40 의존 P3), apps/api/src/server.ts:96-112 | 결정 (j) 추가: J1 P0→P1→P2→P3→P4…(현행) / **J2 P0→P1→P4→P5→P6 오픈 → P3는 오픈 후**(추천 후보) / J3 P3를 P4~P5와 병렬. J2·J3이면 R40 의존을 P2로 바꾼다 |
| M1 | Med | §5 R21, §4.2 | `coverage-analysis/dates.ts`를 **shared의 다른 모듈이 import**한다(customers/normalize.ts — api가 쓰는 연결 모듈, schedule/dates.ts). coverage-analysis 전체를 front/domain으로 옮기면 shared → front 역의존(금지)이 생긴다 | packages/shared/src/customers/normalize.ts:2, schedule/dates.ts:2 | R21 전에 `normalizeDate`를 shared 공용(`time/` 등)으로 추출하는 하위 TASK. R20도 seed→templates, ports/delivery→codes·schemas 의존을 확인(허용 방향이라 OK) |
| M2 | Med | §5 R12 | R9 금지 식별자를 `BZ_DB_URL_CRYPTO`로 바꾸면 sensitive 밖의 정당한 사용처(config.ts 스키마, server.ts 풀 생성)가 즉시 위반이 되어 done_when "위반 0건"과 충돌한다 | apps/api/src/config.ts:19·48, server.ts:73, boundaries.mjs:82-89 | 규칙 목적을 재정의(조립 루트 config/server/container는 허용 목록)하거나 식별자 금지 대신 `deps.db.crypto` 호출 위치 제한으로 바꾼다 |
| M3 | Med | §1 불변 조건, §5 R30 | "기존 테스트는 import 경로 외 수정 없이 통과"는 R30과 양립하지 않는다. 테스트 하네스가 `AuthDeps` 객체를 직접 만들고 `buildApp({auth: deps})`로 넘긴다(5개 파일). `AppContainer` 개명·분할 시 하네스 구조 수정이 필요하다 | apps/api/test/support.ts:12·34·49 | 예외를 명시: "test/support.ts 하네스는 R30에서 1회만 수정, 단언문은 무수정"(diff에서 `expect` 줄 0 변경으로 검증). 또는 `buildApp({auth})` 호환 시그니처 유지 |
| M4 | Med | §1·§5 P3 회귀 방지 | OpenAPI diff 0은 **스키마만** 고정한다. 오류 코드·상태 코드 분기, 감사 행 기록, 트랜잭션 원자성, RLS 경로는 잡지 못한다. R02는 "테스트 없는 엔드포인트 수"를 세기만 하고 조치가 없다 | apps/api/test/openapi.test.ts, REFACTOR_PLAN.md:221 | R02b 추가: 테스트 없는 엔드포인트는 해당 Wave 착수 전 특성화 테스트(상태·오류 코드·audit 행)를 먼저 커밋. done_when ⓐ를 "해당 모듈 엔드포인트 전부 커버" 조건으로 |
| M5 | Med | §4.3·§5 P3 done_when | OOP 과설계 경향: ⓔ "routes.ts 60% 이하"는 코드 이동 자체를 목표로 만든다. ⓓ 모듈마다 fake 리포지토리 단위 테스트는 규칙의 상당수가 RLS·트리거·DB 함수에 있어 fake로 검증할 수 없고(인벤토리 §6-3) fake 14벌 유지비만 생긴다. insurers(62줄, GET 1개)·consents에 Service+Repository 클래스는 의식(ceremony)이다. 또 "repo 생성자로 Tx 수신"이면 컨테이너가 repo를 주입할 수 없어 `(tx)=>Repo` 팩토리 규약이 필요한데 계획서에 없다 | REFACTOR_PLAN.md:182·255-259, inventory-back.md:75·112 | ⓔ 삭제. ⓓ는 분기 로직이 있는 서비스(auth·signing·claims·files)만. repo는 `loadClaim`처럼 **tx를 첫 인자로 받는 모듈 함수**도 허용(클래스 강제 X). 작은 모듈(insurers·health·consents)은 routes+repo만 |
| M6 | Med | §5 R44, compose 비밀 | `bz_owner`는 NOLOGIN이다. "BZ_DB_URL_OWNER"는 bz_owner 구성원인 별도 LOGIN 역할이어야 하고, 0000은 역할·확장을 만들므로 **최초 1회는 슈퍼유저**가 필요하다. 또 `ref.*`는 앱 역할에 SELECT만 있어 `seed:import`도 owner 연결이 필요한데 R44에 역할 명시가 없다(audit:verify·outbox는 bz_jobs) | packages/db/migrations/0000_m0_base.sql:16·24, 0006:85, apps/jobs/src/audit-verify.ts:6 | R60에 "마이그레이터 LOGIN 역할(IN ROLE bz_owner) + 최초 부트스트랩은 postgres 슈퍼유저" 절차. R44에 명령별 접속 역할 표(migrate·seed=owner, audit·outbox=bz_jobs), jobs 비밀 2개 분리 |
| M7 | Med | §3 (e), compose 접속, R60 | 호스트 PG + compose: user-defined 네트워크는 docker0(172.17)이 아닌 임의 subnet을 쓰므로 "브리지 대역만 허용"은 subnet 고정 없이는 불안정. PG `listen_addresses`를 브리지 IP로 제한해야 하고, Docker 포트 게시는 ufw를 우회하므로 호스트 방화벽만으로 80·443 제한이 보장되지 않는다 | REFACTOR_PLAN.md:310·318 | compose 네트워크 subnet 고정, PG listen을 127.0.0.1+브리지 게이트웨이로, Lightsail 방화벽(클라우드 계층)을 1차로, edge만 포트 게시. R64 점검 항목에 `ss -ltnp`·외부 포트 스캔 |
| M8 | Med | §5 P2·동결 창 | F2(1일)에 R20·R21·R23·R24 네 TASK를 각각 coder→debugger→reviewer→커밋 게이트로 통과해야 하고, M1 추출까지 들어가면 1일은 비현실적. 반대로 F1은 협업자 주 작업 폴더(shared·data·test/poc)를 옮기지 않아 충돌 위험이 lockfile·설정 파일에 한정된다 | REFACTOR_PLAN.md:225·241-248, packages/shared/AGENTS.md:9 | F2를 2~3일로 잡거나 R20(+M1 추출)·R21만 창 안, R23·R24는 창 밖. 창 전 협업자 미push 작업 목록을 받아 두기. 이동 후 lockfile importer 키가 바뀌므로 협업자에게 "lockfile 충돌 시 재생성" 절차 공지 |
| M9 | Med | §7 오픈 체크리스트 (빠진 항목) | 운영 메일 발송 요건 누락: SES 샌드박스 해제, SPF·DKIM·DMARC, 발신 도메인. 재설정·초대가 메일 의존이라 오픈 차단 요소 | apps/api/src/config.ts:39-40·52-53 | R42 또는 R60에 도메인 메일 인증·샌드박스 해제와 실수신 확인 추가 |
| M10 | Med | §5 R23 | 앱은 `@bozone/shared` 루트 배럴 하나로 import하므로 "미연결 모듈 심볼 import 금지" lint는 12개 모듈의 export 이름 전부를 `importNames`로 나열해야 하고 모듈에 export가 추가될 때마다 깨진다 | packages/shared/src/index.ts:1-30, inventory-shared-infra.md:22 | 미연결 모듈을 루트 배럴에서 빼고 서브패스(`@bozone/shared/incubating`)로만 노출. 앱에서 해당 서브패스 import를 금지하는 규칙 1줄로 끝난다. 번들 미포함도 구조적으로 보장 |
| L1 | Low | §6 "--root ../.. 그대로" | `--root`는 그대로지만 각 패키지 test 스크립트의 경로 인자(`apps/api/`, `packages/db/`)와 openapi:write 경로가 바뀐다. eslint globalIgnores·.prettierignore의 `packages/design-tokens/tokens.*`도 갱신 대상 | apps/api/package.json:9-10, apps/jobs/package.json:9, packages/db/package.json:12, eslint.config.mjs:9, .prettierignore:17-19 | R10 파일 영역에 패키지 package.json scripts, .prettierignore 추가 |
| L2 | Low | §4.1 패키지명 | `back/core`→`@bozone/back-core`, `front/domain`→`@bozone/front-domain`은 "`@bozone/<디렉터리 이름>`" 전제를 깬다 | tooling/eslint/boundaries.mjs:5 | 디렉터리명을 패키지명과 맞추거나(back/back-core) 전제 주석·규칙을 R12에서 갱신 |
| L3 | Low | AGENTS 연동 | 이동 후 AGENTS.md §6.1·협업자 CLAUDE/AGENTS의 공유 파일 목록 `packages/*/src/index.ts`에 front/back 경로가 빠진다 | packages/shared/AGENTS.md:9, data/claim-templates/AGENTS.md:9, test/poc/AGENTS.md:9 | P1 게이트에 Master의 AGENTS.md 갱신과 협업자 문서 갱신 포함 |
| L4 | Low | §5 R62 | `pg_dump`는 클러스터 전역 역할을 포함하지 않는다. 복구 훈련에서 역할 재생성 절차가 없으면 0000 재실행·비밀번호 재설정이 필요 | 0000_m0_base.sql:10-11 | R62 절차에 `pg_dumpall --roles-only`(비밀번호 제외) 또는 역할 재생성 스크립트, 백업 암호 키 보관 위치(KMS 미결과 연결) |
| L5 | Low | 컨테이너 사양 | "argon2 glibc 프리빌드 때문에 alpine 회피" 근거가 약하다(@node-rs/argon2는 musl 바이너리도 배포)[추정]. 핵심은 번들 external(`pg`, `@node-rs/argon2`)의 런타임 node_modules 구성 방식인데 미기술 | REFACTOR_PLAN.md:304 | R50에 `pnpm deploy --prod` 또는 external만 설치하는 단계 명시 |
| L6 | Low | §2 규모 | crypto-core 1,328줄 vs 실측 1,524줄(ts·mjs·sql 기준). 집계 기준 차이로 보이며 결론에 영향 없음 | `find packages/crypto-core … | wc -l` | 기준(파일 확장자) 명시 |
| L7 | Low | §11 토큰 | 총량 170만~240만은 P3 14모듈·4.2k줄 라우트 기준 대체로 타당. 단 M4(특성화 테스트)·H5(부트스트랩)·M1 추출을 반영하면 P2 +3만~5만, P3 +10만~15만, P4 +3만~5만. J2 선택 시 오픈까지 필요 토큰은 약 90만~130만으로 줄어든다(P3 제외)[추정] | apps/api/src/modules/*: 4,191줄 | 재추정 표에 반영 |

## 계획서 주장 중 코드로 확인된 것

- `__Host-rt; Path=/; HttpOnly; Secure; SameSite=Strict` — apps/api/src/modules/auth/routes.ts:48(설정), auth/config.ts:28(이름), test/auth.test.ts:57(문자열 단언). 맞음.
- `MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url))` — packages/db/src/paths.ts:3. 번들 시 경로가 깨진다는 판단 맞음. server.ts:45의 data 경로도 같은 문제(개발 전용).
- api **src**가 crypto-core에서 쓰는 건 `readEnvelopeHeader`뿐(files·signing·sensitive 3파일). api 테스트 7개 파일이 봉투 생성에 crypto-core를 쓴다 — 맞음(documents·signing·files·support·sensitive·signature-stroke·devices).
- web은 `@bozone/db`를 import하지 않는다 — grep 0건, 맞음.
- `data/` 상대경로: api server.ts:45, api 테스트 6개, web templates.ts:4, jobs.test.ts:25, shared 테스트 2개, tooling/seed-validate:10. `apps/*`→`front|back/*`, `packages/db`→`back/db`는 깊이가 같아 그대로 — 맞음. tsconfig extends `../../`도 그대로.
- CORS 미등록, HOST 기본 127.0.0.1, 운영 메일러 부재(config.ts:40·52-53), SW denylist `/^\/api\//`(vite.config.ts:36), R9의 구 이름 `DATABASE_URL_CRYPTO`(boundaries.mjs:87-89), sensitive/index.ts:394-400·455-460 문지기 중복 — 모두 맞음.
- 모듈 줄 수(auth 527 … insurers 62), api 7,393·jobs 503·web 5,885·shared 21,810·db 7,797 — 맞음. operationId 77개(계획서 "76")·response 스키마 76개로 C2 생성 타입 전제는 성립.
- 차단 이슈 귀속: #12 schedule, #15 silson, #25 retention은 미연결 모듈, #17 consents·#19 rbac는 연결 모듈 — 계획서 분류와 일치.
- outbox: 앱 코드 생산자 없음, bz_app에 INSERT 권한만 있음(0004:138) — R46 전제와 일치.

## 미확인

- 협업자의 현재 미push 작업 범위(동결 창 충돌 규모).
- `pg-real.test.ts` 실행 조건, api 테스트가 audit 행·오류 코드를 어디까지 단언하는지(M4 규모 산정).
- Vercel rewrite 20MB 통과 여부(D3, 계획서도 미확인으로 표기).
- 운영 보험사·양식 데이터의 원천(협업자 작업 예정인지).
- `@node-rs/argon2` musl 바이너리 가용성(L5, 실행 미검증).
- tsup 번들에서 `import.meta.url === file://argv[1]` 직접 실행 판정이 의도대로 동작하는지(R40에서 실행 확인 필요).
