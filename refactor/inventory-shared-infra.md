# 공용 패키지·빌드·CI·인프라 조사 (front/back 분리 사전 자료)

조사일 2026-11-20. 읽기 전용 조사(코드 변경 없음). 사실 = 파일에서 직접 확인, [추정]/[미확인] 표기.
도구 제약: 셸이 없어 Grep/Glob만 사용(줄 수·import는 grep 집계). `env.md`는 열지 않음.

## 0. 워크스페이스 개요 (사실)

- `pnpm-workspace.yaml`: `apps/*`, `packages/*`. 앱 3개(api·jobs·web), 패키지 6개(shared·crypto-core·db·pdf·ui·design-tokens). apps/admin·mobile·crypto-worker는 없음(boundaries.mjs에는 이름만 예약).
- 내부 의존(package.json `workspace:*`):
  - web -> crypto-core, design-tokens, pdf, shared, ui
  - api -> crypto-core, db, shared
  - jobs -> db, shared
  - crypto-core -> shared
  - ui -> design-tokens
  - db, pdf, shared: 내부 의존 없음
- 모든 내부 패키지는 `exports: ./src/index.ts`(TS 원본 직접 노출, 빌드 산출물 없음, `private: true`, 버전 0.0.0). `shared`만 `./fakes` 서브패스 추가 export.
- `test/poc/**`(워크스페이스 밖, lint 제외)가 `@bozone/shared`를 다수 import(약 50파일). 분리 시 같이 깨지므로 처리 방침 필요.

## 1. packages/shared 분류표

규모: src 153파일, README 포함 약 15.4k줄(요청의 "2.2만"보다 작음; 테스트·PoC 제외 기준). 루트 `index.ts`가 30개 모듈을 전부 `export *`(배럴). 의존은 `zod` 1개, `sideEffects:false`, boundaries R2로 다른 `@bozone/*` 의존 금지. `src/time/kst.ts`는 index에서 export되지 않음(내부용 [추정], 미확인).
사용처 수 = 해당 앱 `src`(테스트 제외)에서 그 모듈의 심볼을 import하는 파일 수. 앱 import는 전부 `@bozone/shared` 루트 배럴 하나로 하며, 심볼 단위로 모듈에 귀속(확인한 심볼만 집계).

| 모듈 (줄수 대략) | 성격 | api | jobs | web | 기타 패키지 | 분류 |
|---|---|---|---|---|---|---|
| `crypto-ports` (100: ENC_FIELD_TYPE_IDS, FieldCryptoPort) | 계약(암호 필드 ID·포트) | 3 | - | 4 | crypto-core | **양쪽 공용(계약)** |
| `templates` (~870: parseTemplate·validateValues·splitBySensitivity·buildRenderModel, zod DSL) | 도메인 엔진+검증 | 1 | - | 3(templates·ClaimForm·formState) | - | **양쪽 공용** (render 부분 buildRenderModel은 web만) |
| `claims` (~650: 상태·탭·라벨·재청구·이력) | 도메인 규칙+표시 라벨 | 1 | - | 6(라벨·탭·상태) | - | **양쪽 공용** (라벨 CLAIM_*_LABELS는 사실상 front 소비) |
| `consents` (~360) | 도메인 규칙·검증 | 1 | - | - | - | back 사용(규칙은 계약 성격) |
| `customers` (~1,000: 검증·dedup·mask·relations·import) | 도메인 규칙·검증 | 3(customers·customer-records) | - | 3(maskPhone·validateCustomerInput) | - | **양쪽 공용** |
| `policies` (~350) | 도메인 검증·요약 | 1 | - | - | - | back 사용(검증 규칙) |
| `rbac` (~220: roleCan·authorizeRole) + `roles.ts` | 권한 규칙 | 1(plugins/tenant) | - | 2(HomePage·OrganizationPage) | - | **양쪽 공용(계약)** |
| `audit-chain` (~400) | 순수 도메인 엔진(해시체인 검증) | 1(checkAuditMetaKeys) | 1(verifyAuditChain) | - | - | **back 전용** |
| `seed` (~220: validateSeedFiles) | 검증 스키마 | - | 1 | - | shared 테스트 | **back 전용**(jobs; data/ 소비) |
| `ports/*` (mailer·object-store·key-provider·delivery) + `fakes` | 포트 인터페이스/가짜 구현 | 4(타입)+테스트 fakes | - | - | - | **back 전용**(OOP/DI 후보) |
| `coverage-analysis` (~2,300, master-sample 1,274줄 데이터 포함) | 도메인 엔진(순수) | - | - | 2(analysis·CoveragePanel) | - | **front 사용 중** (분석이 브라우저에서 실행) |
| `codes.ts`·`schemas.ts` | 코드표·공통 zod | api `claim-files/routes`가 PARTY_ROLES 등 사용(출처 파일 [미확인]) | - | - | - | 양쪽 후보 |
| `claim-files` (~320: 첨부 모드·종류) | 계약 상수 | 1 | - | - | - | 양쪽 후보(상수 계약) |
| `claim-prefill` (~280) | 도메인(당사자 사전채움) | - | - | - | - | 현재 PoC만 사용 |
| `signing-links` (~420: 토큰·수명·검증) | 도메인(순수) | - | - | - | - | 현재 PoC만 사용. api `signing` 라우트는 자체 구현 [미확인] |
| `retention`(~170)·`usage`(~410)·`silson`(~340)·`messaging`(~490)·`schedule`(~650)·`consultations`(~470)·`insurer-portal`(~570)·`performance`(~500)·`binder`(~2,300, HTML 렌더·CSS)·`hira-disclosure`(~1,650) | 도메인 엔진(순수), 아직 앱 미연결 | - | - | - | - | **미연결(PoC 전용)** — 어느 쪽에 붙일지 미정. binder·hira는 렌더·PDF 성격이라 front 쪽 [추정] |

요약(사실): api가 쓰는 모듈 약 9개, web 약 6개, jobs 2개. 30개 모듈 중 앱에 연결된 것은 절반 이하, 나머지는 `test/poc`만 쓰는 선행 구현.
`@bozone/shared`를 import하는 비-테스트 파일 수: api 15, jobs 2, web 21, crypto-core 1.
**양쪽에서 동시에 쓰는 심볼(확인됨)**: `ENC_FIELD_TYPE_IDS`, `parseTemplate`·`ClaimTemplate`, `validateCustomerInput`, `roleCan`, `ClaimStatus`·`CLAIM_TABS` 계열, `InsuranceLine` 등 타입. 이들이 분리 후 "계약"의 핵심.

## 2. crypto-core

- 사실: `packages/crypto-core`(HPKE, `@hpke/*`)는 **api와 web 양쪽이 사용**. api: files·signing·sensitive 라우트+테스트 7개 파일. web: `platform/keystore/index.ts` 1곳(암호 API는 이 폴더에서만 쓰도록 eslint가 강제, `no-restricted-globals`).
- crypto-core는 `@bozone/shared`의 `FieldCryptoPort`·`ENC_FIELD_TYPE_IDS`를 구현(field-crypto.ts). 즉 shared(계약) <- crypto-core(구현) <- api·web.
- api tsconfig에 `lib: DOM`을 넣은 이유가 crypto-core 타입(주석 확인). 분리 시 서버 tsconfig에서 DOM 제거 불가(crypto-core를 쓰는 한).
- 참고: D-024로 서버는 평문을 다루지 않고 브라우저가 암호화한 봉투만 처리. 따라서 api의 crypto-core 사용은 서버 쪽 검증·봉투 처리용 [추정, 세부 미확인].

## 3. 공용 코드 공유 방식: 선택지 (현재 결합 기준 사실)

현재 결합: 소스 직접 참조(workspace:*, exports가 .ts). 빌드 단계 없음. web은 Vite가, api는 `tsx`가 TS를 바로 읽음. api/jobs의 `data/` 읽기와 web의 `import.meta.glob('../../../../../data/...')`, shared·jobs 테스트의 `../../../data` 상대 import가 저장소 구조에 묶여 있음.

| 선택지 | 내용 | 장점 | 비용·리스크 |
|---|---|---|---|
| A. 같은 pnpm 워크스페이스 유지, 디렉터리만 front/·back/로 나누고 shared를 별도 패키지로 | 현 구조 최소 변경. `pnpm-workspace.yaml`과 boundaries 경로만 수정 | 변경 최소, 계약 동기화 자동, CI 1개 | "분리"가 물리적 폴더 구분에 그침. 컨테이너 빌드 컨텍스트가 모노레포 전체 |
| B. 계약만 남기고 도메인 규칙은 복제 | 공용 심볼(계약: ENC ID·템플릿 DSL·권한·상태 코드)만 shared, 나머지는 소속 쪽으로 이동 | 결합 최소, back OOP화 용이 | 검증 로직(validateCustomerInput 등) 이중화 위험. 이전 대상 심볼 선별 필요 |
| C. 두 저장소 + shared를 사설 npm 패키지로 발행 | 완전 분리 | 독립 배포 | 레지스트리·버전 운영 부담, 현재 `private`·0.0.0·.ts 직접 export라 빌드 산출물(dts) 도입 필요, 1인 운영에 과함 |
| D. OpenAPI 계약(`apps/api/src/openapi-diff.ts`, `openapi:write`)에서 타입 생성 | 서버 정의가 원천, front가 생성물 소비 | 이미 OpenAPI 산출 체계가 있음 | 현재 web이 shared 규칙(검증·라벨)을 로직으로 쓰므로 타입만으로 대체 불가 |

추천(짧게): 1단계 A(+ shared 안의 모듈을 §1 분류대로 `contracts`/`domain-front`/`domain-back` 식으로 재배치)로 경계를 먼저 코드로 확정하고, 필요가 확인되면 B·C로 간다. 결정은 사용자(Master).

## 4. 빌드·테스트·CI 현황과 분리 시 변경점

현황(사실):
- 루트 scripts: `dev`(=web dev), `preview`, `lint`(`eslint .`), `format(:check)`(prettier), `typecheck`(`pnpm -r typecheck`), `test`(`vitest run`), `tokens:build|check|check:spec`. pnpm 11.28.9, Node >=22, TS 6.0.3, vitest 5.1, eslint 10.
- `vitest.config.mjs` 단일 루트 설정: include `packages/*/test`, `apps/*/test`, `tooling/**/*.test`. 각 패키지 `test`는 `vitest run --root ../.. <경로>`(루트 설정 의존). 로컬은 maxWorkers 4.
- tsconfig: `tsconfig.base.json`(ES2022, Bundler 해상도, strict, noEmit) 하나를 각 패키지가 extends. 프로젝트 레퍼런스 없음(`tsc --noEmit -p`만).
- eslint: `eslint.config.mjs` + `tooling/eslint/boundaries.mjs`(R1 packages->apps 금지, R2 shared 무의존, R4 web은 db 금지·admin은 db/crypto-core 금지, R7 mobile은 shared만, R9 api `sensitive` 모듈 내부 import 금지와 `DATABASE_URL_CRYPTO` 사용 위치 제한). 경계 테스트 `boundaries.test.mjs`. web은 `crypto` 전역 금지(keystore만 허용). `test/`, `design-tokens/tokens.ts` 등은 lint 제외.
- `.githooks/pre-push`: lint·format:check·typecheck·test(루트 전체). `prepare`가 hooksPath 설정.
- CI `.github/workflows/ci.yml`(액션은 SHA 고정, docs/infra/ci-policy.md): 잡 3개.
  - `verify`: install(frozen) -> lint -> format:check -> typecheck -> test -> tokens:build/check/check:spec -> `@bozone/web build` -> 생성물 일치 검사(`git status --porcelain`).
  - `db-postgres`: `postgres:17` 서비스(digest 고정, `BZ_PG_URL`), `vitest run packages/db --no-file-parallelism`(D-025, TASK-014 게이트). 이 잡만 실 PG 사용; 나머지는 PGlite(api·jobs 테스트도 PGlite 사용 [추정: devDependency @electric-sql/pglite]).
  - `branch-name`(PR 전용, probe/* 차단): main 직접 운영 전환(11-18) 후 PR이 없어 사실상 휴면.
- 빌드 산출물: web만 `vite build`(`tsc --noEmit && vite build`). api·jobs는 빌드 없이 `tsx`로 실행(`dev`·`start:dev`). **프로덕션 start 스크립트·Dockerfile·compose 파일은 저장소에 없음**(Glob 확인). `infra/` 디렉터리 없음, `docs/infra/`에는 ci-policy.md만 존재.

분리 시 바뀌어야 하는 것:
1. `pnpm-workspace.yaml`: 그룹 경로(예: front·back 하위) 반영 또는 워크스페이스 2개로 분리.
2. boundaries.mjs: `APPS`·`AREAS`·파일 glob 갱신, 새 규칙 추가(front->back 직접 import 금지, back->front 금지, shared 방향성 규칙). 경계 테스트도 갱신.
3. 루트 `vitest.config.mjs`의 include 경로, 각 패키지의 `--root ../..` 가정(깊이가 바뀌면 깨짐).
4. `data/**` 상대 경로: api `server.ts`(`../../../data/claim-templates/`), api 테스트 6개, jobs seed-import, shared 테스트 2개, web `import.meta.glob`(`../../../../../data/...`), tooling/seed-validate. 깊이가 바뀌면 모두 영향. 소유권(front 번들 vs back 시드) 결정 필요.
5. `pnpm typecheck`(`pnpm -r`), `dev`(`web dev`만), 필터명 `@bozone/*` 유지 여부.
6. CI: `verify`를 front/back 잡으로 분리하고 경로 필터(`paths`) 추가 가능; `db-postgres`는 back 소유; "생성물 일치 검사"는 tokens 때문에 front 쪽. pre-push 훅의 전체 검사도 영역별로 나눌지 결정.
7. `test/poc/**`의 `@bozone/shared` 참조(약 50파일)는 lint 밖이라 분리 때 조용히 깨질 수 있음.
8. api의 `tsconfig` DOM lib·crypto-core 공유 문제(§2).

## 5. 기존 배포·인프라 결정과 컨테이너화 충돌 지점

관련 결정(출처: `plan/decisions.md`, `plan/stack-proposal.md` §7, SPECS.md):
- SPECS.md 47행: 로컬 테스트 후 배포는 **AWS EC2 + Vercel + React**. 53행: React SPA/PWA, CORS는 배포 전 설정. 60행: 배포 단계 = 로컬(docker compose, 도메인 없음) -> Lightsail 컨테이너(이때 도메인) -> EC2·DB 분리.
- D-009: PostgreSQL 17. D-012: 단계별 배포, RDS 보류, PG는 같은 서버 운영 후 분리. **N34(미결, 사용자 승인 대기)**: S2를 "Lightsail 인스턴스 4GB + docker compose(caddy·api·jobs·PG 동거)"로 변경 제안(컨테이너 서비스는 영속 볼륨 없음, `info/2026-11-11_lightsail-checks.md`).
- stack-proposal §7-1: S0 compose(postgres·minio·mailpit), S1 "3개 앱 프로세스 Dockerfile(같은 이미지·엔트리포인트 분리)", S2 웹 2개(app·admin)는 Vercel, api는 Lightsail. §9 구조에 `infra/docker/{compose.yml, compose.prod.yml, Dockerfile}` 예정(현재 없음).
- D-017: `data/` 시드 + 검증 CLI + 배포 없는 import 잡(jobs). D-024: 서버는 평문 미취급. D-025: CI 실 PG 잡. D-029(N34 메모): 마이그레이션은 슈퍼유저/`bz_owner`로만.
- N12·N21: 패스키 RP ID는 도메인 연결 시점에 고정, 그 전 데이터는 폐기. N27(미결): 조직 전용 인스턴스 여부에 따라 배포 구조 변경.

사용자 의도("DBMS 제외 컨테이너화 허용", back 컨테이너)와의 충돌·정합:
| 지점 | 사실 | 충돌 여부 |
|---|---|---|
| PG를 컨테이너에 넣지 않음 vs D-012/N34의 "PG 동거(같은 compose)" | 기존 안은 PG도 같은 서버·compose 안 | **충돌**: PG는 호스트/별도 인스턴스로 두면 D-012의 "추후 분리"를 앞당기는 형태. DB4(영속 볼륨)·DB5(백업) 설계는 그대로 필요. 확정은 사용자 |
| Vercel에 web, api는 별도 호스트 | 이미 front/back 물리 분리 전제 | **정합**. 단 모노레포 안 web이 Vercel 빌드 시 shared·crypto-core를 소스로 참조 -> front 빌드 컨텍스트에 shared 포함 필요 |
| 같은 이미지·엔트리포인트 분리(api/jobs/크립토) | api·jobs가 둘 다 db·shared 의존, 빌드 산출물 없음(tsx 실행) | 컨테이너화 시 빌드 단계(tsc/번들) 도입 또는 tsx 런타임 유지 결정 필요 [S1 미착수] |
| `data/` 시드 | jobs가 저장소 경로에서 읽음, web은 빌드 시 번들, api 개발 서버도 읽음 | 컨테이너 이미지에 data/를 복사하거나 볼륨 마운트해야 함. front와 back이 같은 원천을 공유 |
| CORS·쿠키(§7-1a) | `__Host-rt` 쿠키, 개발은 Vite proxy `/v1`로 same-origin. 프로덕션은 app·api 하위도메인, Safari ITP [확인필요] | 분리 자체와 무관하나, 컨테이너·도메인 설계 시 재확인 |
| 컨테이너 하드닝(tmpfs·core 0·read_only·secrets) | stack-proposal §7-2 표 | 컨테이너화 시 그대로 적용 대상 |
| EC2 vs Lightsail | SPECS=EC2, D-012=Lightsail 선행 | 문서 불일치(SPECS와 D-012 단계 차이) |
| `docker` 관련 산출물 | 저장소에 없음, `docs/infra/` 비어 있음 | 새로 작성(devops 영역) |

## 6. 환경변수 이름 (값 없음; `env.md` 열지 않음. 코드에서 확인된 이름만)

- api(`apps/api/src/config.ts` zod 스키마): `BZ_ENV`, `BZ_LOG_LEVEL`, `BZ_DB_URL_APP`, `BZ_DB_URL_CRYPTO`, `BZ_DEV_PGLITE`, `BZ_DEV_SEED`, `BZ_TOTP_KMS_VERSION`, `BZ_WEB_BASE_URL`, `BZ_ALLOWED_ORIGINS`, `BZ_OBJECT_DIR`, `BZ_MAILER`. (config.ts 12~40행 사이 나머지 변수가 더 있을 수 있음 [부분 확인, 정규식으로 잡힌 것만])
- web: `VITE_API_BASE_URL`(sign/api.ts, platform/api), 개발 서버 `BZ_DEV_API`(vite.config.ts).
- 테스트·도구: `BZ_PG_URL`(db 하네스·CI), `UPDATE_OPENAPI`, `UPDATE_GOLDEN`, `BENCH`, `CHROME`, `CI`.
- 린트 규칙이 참조하는 이름: `DATABASE_URL_CRYPTO`(R9) — **실제 설정 변수는 `BZ_DB_URL_CRYPTO`이고 R9 규칙은 구 이름을 금지** [불일치 의심, 규칙이 실효인지 미확인].
- jobs: `process.env` 직접 사용 없음(인자·주입 방식 [추정]).
- stack-proposal §2-1에 변수 명세가 있으나 이번엔 읽지 않음.

## 7. 위험·미결

1. [미확인] 모듈별 심볼 사용처를 전수 대조하지 않음(grep으로 앱 src import 목록만 확인). 정확한 심볼 단위 표는 후속 작업 필요. 특히 `codes`·`schemas`·`claim-files`의 api 사용 출처.
2. 배럴 `index.ts`가 30개 모듈을 전부 노출 -> 분리하려면 sub-path export 또는 모듈 재배치 필요. 변경은 "공유 파일" 규칙(AGENTS §6.1)상 한 번에 한 사람.
3. `shared`에 front 전용(coverage-analysis, binder, hira-disclosure 렌더)과 back 규칙(audit-chain, seed, ports)이 한 패키지에 섞여 있어 API 서버 번들에 front 전용 대용량 데이터(master-sample 1.3k줄, binder templates 1.3k줄)가 딸려 들어갈 수 있음(sideEffects:false라 트리쉐이킹 가능, 서버는 tsx라 영향 작음).
4. 미연결 선행 모듈 10여 개의 귀속(front/back)이 미정 -> 분리 전 사용자 결정 필요.
5. 결정 충돌: N34(PG 동거)·SPECS(EC2)·D-012(Lightsail)·"DBMS 제외 컨테이너화"의 정합은 사용자 결정 사항. 새 결정은 architect가 decisions.md에 D-번호로 기록해야 함(이번 산출물은 확정이 아님).
6. `branch-name` CI 잡은 main 직접 운영 후 불필요 [추정].
7. R9 변수 이름 불일치(§6) 확인 필요.
8. api·jobs 프로덕션 실행·빌드 방식(tsx 유지 vs 컴파일) 미정, Dockerfile 부재.
9. `test/poc` 참조 깨짐(§4-7).
