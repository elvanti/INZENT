# 리팩터링 계획 과정 기록 — front/back 분리

> 계획서 본문: [`REFACTOR_PLAN.md`](REFACTOR_PLAN.md) · 조사 부록: [`refactor/`](refactor/)
> 관리: Master. 시작 2026-11-20.

## 1. 요청 (2026-11-20, 사용자)

- 지금 pnpm 모노레포를 **front와 back으로 나눈다.**
- 그 전에 CMS, 사이트 기본 auth 등 **기능을 전부 조사한다.**
- back에는 **OOP를 합리적인 부분에만** 적용한다.
- 코드 리팩터링 작업계획을 세우고, **계획 과정과 계획서를 프로젝트 루트에** 둔다.
- 볼륨을 보고 **단계별로 구체화해 서비스(운영)까지** 가져간다.
- **DBMS를 뺀 나머지는 컨테이너화**해도 된다.

## 2. 출발점 (Master 확인, 2026-11-20)

| 위치 | 파일 수(ts/tsx/sql) | 줄 수 |
|---|---|---|
| apps/api | 56 | 7,393 |
| apps/jobs | 5 | 503 |
| apps/web | 60 | 5,885 |
| packages/shared | 159 | 21,810 |
| packages/db | 50 | 7,797 |
| packages/crypto-core | 14 | 1,328 |
| packages/ui | 18 | 1,277 |
| packages/pdf | 9 | 541 |
| packages/design-tokens | 1 | 309 |

- 테스트 포함 합계는 약 4.7만 줄이다.
- 컨테이너 파일(Dockerfile, compose)은 아직 없다.
- CI는 `.github/workflows/ci.yml` 하나다.
- 기준 커밋은 `ba5323d`(main)다.

## 3. 진행 방식

AGENTS.md의 hub-and-spoke 규칙을 따른다.

| 단계 | 담당(모델) | 산출 |
|---|---|---|
| 1. 백엔드 기능 조사 | architect(sonnet) | `refactor/inventory-back.md` |
| 1. 프론트 기능 조사 | architect(sonnet) | `refactor/inventory-front.md` |
| 1. 공용 패키지·빌드·CI·인프라 조사 | architect(sonnet) | `refactor/inventory-shared-infra.md` |
| 2. 계획서 작성 | architect(opus) | `REFACTOR_PLAN.md` |
| 3. 반박 검토(§8) | code-reviewer(opus) | `refactor/plan-review.md` |
| 4. 검토 반영과 사용자 결정 정리 | Master → architect | `REFACTOR_PLAN.md` 갱신 |

- 1단계 조사 3건은 서로 독립이라 동시에 돌린다.
- 예상 토큰은 약 45만~50만이다.

## 4. 진행 로그

- 2026-11-20: 1단계 조사 3건을 동시에 시작했다.
- 2026-11-20: 프론트 조사를 마쳤다(`refactor/inventory-front.md`, 약 7.3만 토큰).
  - CMS성 화면은 없다.
  - API 응답 타입은 수기로 작성돼 있다.
  - `__Host-rt` 쿠키 때문에 같은 출처 프록시 구조가 필요하다.
  - web이 `data/claim-templates`를 직접 번들에 넣는다.
- 2026-11-20: 공용 패키지·빌드·CI·인프라 조사를 마쳤다(`refactor/inventory-shared-infra.md`).
  - 모든 내부 패키지가 빌드 없이 TS 원본을 내보낸다.
  - shared에서 앱에 연결되지 않은 모듈이 10여 개다.
  - `test/poc` 약 50파일이 shared에 의존한다.
  - D-012·N34(PG를 같은 compose에 두는 안)는 "DBMS 제외 컨테이너화" 요구와 충돌한다.
  - SPECS(EC2+Vercel)와 D-012(Lightsail)가 서로 맞지 않는다.
- 2026-11-20: 백엔드 조사를 마쳤다(`refactor/inventory-back.md`).
  - 엔드포인트는 /v1 아래 약 70개다.
  - CMS는 없다. 기준 데이터는 data/ → importSeed로 반영하는 구조인데, 운영에서 실행할 경로가 없다. outbox·verifyChain도 마찬가지다.
  - 라우트 파일에 스키마·인가·raw SQL이 한데 섞여 있고, 서비스·리포지토리 계층은 없다.
  - 의존성은 클로저 팩토리로 주입한다.
  - 운영용 Mailer가 없고, ObjectStore는 FS에만 저장한다.
  - crypto-core·pdf는 사실상 web 전용이다. api는 `readEnvelopeHeader`만 쓴다.
- 2026-11-20: 조사 3건 실제 토큰은 약 22만이다. 2단계 계획서 작성을 architect(opus)에게 맡겼다.
- 2026-11-20: 계획서 초안 v0.1을 작성했다(`REFACTOR_PLAN.md`). 사용자 결정 9건(a~i), Phase 7개(P0~P6), TASK-R01~R65.
- 2026-11-20: 반박 검토(ACCEPT-WITH-CHANGES, `refactor/plan-review.md`)를 반영해 v0.2로 올렸다. 결정 (j)(k)와 TASK R02b·R20b·R48을 추가했다(§5.1).
- 2026-11-20: 사용자 요청("앱 내부 코드 분리·디렉터리 규약 고정", "중추 기능은 engine에 모아 꺼내 쓰게")을 반영해 v0.3으로 올렸다. §4.4·§4.5를 새로 쓰고, (b)의 추천을 B1에서 B4로 바꿨다. R11a·R11b·R39a·R39b를 추가했다(§5.2).
- 2026-11-20: 사용자 확정 결정 (l) front 상태관리 = R2(RTK·RTK Query)를 반영해 v0.4로 올렸다. R47을 "RTK 기반 + codegen"으로 재정의하고 R71(구 라이브러리 제거)을 추가했다. 재작성 대상 목록(PLAN §5.1)을 추가했다. 토큰 합계는 약 240만~335만, J2 오픈까지는 약 100만~140만이다.
- 2026-11-20: R05 완료(architect). "계속해"를 추천안 수용으로 해석해 D-037~D-041을 기록했다((j)(k)(a)(b), (l)은 사용자 확정, D-015 개정). R04는 통보 완료로 처리했다. (c)~(i)와 공유 테스트 환경(집 Ubuntu 서버)은 N44~N51로 남겼다. PLAN을 v0.5로 올려 R55~R57(홈 서버 스테이징)을 추가하고, TASK-097(보안 헤더 단일 원천)과 충돌하던 nginx CSP·csp-check 경로를 고쳤다. P0·P1 TASK를 `plan/tasks.md` REFACTOR 절에 등록했다.

## 5. 계획 수립 근거 (architect, 2026-11-20)

| 판단 | 이유 | 기각한 대안과 이유 |
|---|---|---|
| 같은 저장소에서 `front/`·`back/`·`packages/`로 재배치(A) | `apps/x`와 `front/x`는 깊이가 같다. 그래서 `data/` 상대경로, `--root ../..`, tsconfig extends가 바뀌지 않는다(apps/api/src/server.ts:45, web templates.ts:4로 확인). 이동 비용이 거의 설정 파일 편집뿐이다 | 두 저장소 + 사설 패키지: dist·semver·레지스트리가 필요하고, crypto-core 봉투 형식 버전이 어긋날 위험이 있어 1인 운영에 과하다. lint만 추가: "나눈다"는 요구를 구조로 보여 주지 못한다 |
| `packages/shared` 경로·이름 유지, 한쪽 전용만 이동(B1) | 협업자의 주 작업 폴더라 경로를 유지해야 충돌이 가장 작다. back 전용(audit-chain·seed·ports)과 front 전용(coverage-analysis)은 사용처가 확인됐다 | 완전 3분할: 미연결 모듈 12개의 귀속을 추측해야 하고, 연결 시점에 다시 옮길 가능성이 있다 |
| 미연결 모듈은 옮기지 않고 lint로 격리 | 미해결 결함(#12·#15·#25)이 대부분 미연결 모듈에 있다. 격리하면 서비스 빌드에 들어가지 않아 오픈 게이트를 단순하게 만들 수 있다 | 모두 고친 뒤 진행: 협업자 일정에 묶여 전체 계획이 막힌다 |
| crypto-core는 중립 위치 유지 | 봉투 형식은 양쪽 계약이라 원천이 하나여야 한다. api 테스트도 이 패키지로 봉투를 만든다 | front 이동 + `readEnvelopeHeader` 추출: 순수 함수라 가능하지만(envelope.ts:39), 암호 코드를 바꾸는 일이라 반박 검토 비용 대비 이득(DOM lib 제거)이 작다 |
| OpenAPI 생성 타입(C2), 시점은 P3 이후 | 서버 zod가 이미 원천이고 스냅샷 체계가 있다. 레이어링 중에는 스냅샷 diff 0이 불변 조건이라 계약이 흔들리지 않는다 | shared에 응답 zod 두기: 라우트 70여 개의 스키마를 이동해야 하고 협업자 영역과 충돌한다. 수기 유지: 드리프트를 컴파일 타임에 못 잡는다 |
| 같은 출처 리버스 프록시(D1) | 쿠키가 `__Host-rt` + `SameSite=Strict`이고(auth/routes.ts:48) Origin 검사가 있다. 개발 환경도 이미 vite proxy로 같은 출처다. 코드 변경이 0이다 | 하위 도메인 + CORS: preflight와 Safari 실측(103b)이 필요하다. Vercel rewrite: 20MB 업로드 통과 여부가 공식 문서로 확인되지 않았다 |
| 단일 VM + compose, PG는 호스트 설치(E1) | "DBMS 제외 컨테이너화" 요구와 D-012의 취지(같은 서버, RDS 보류)를 동시에 충족하고 비용이 가장 낮다 | N34 원안(PG 컨테이너 동거): 이번 요구와 충돌한다. RDS: D-012의 비용 결정을 뒤집는다. Vercel 병행: 업로드 한도 PoC가 필요하고 헤더·배포 통제를 두 곳에서 관리해야 한다 |
| OOP는 서비스·리포지토리·어댑터·오류 표에만 | 반복(인가 → 트랜잭션 → 감사 → 오류 매핑)과 운영 구현 부재가 실제 문제다. 포트는 이미 인터페이스로 있다 | shared 엔진·jwt/totp·withTenant 클래스화: 상태가 없는 순수 함수이거나 경계 책임이 명료해서 감싸면 오히려 나빠진다. DI 컨테이너·데코레이터: 근거가 없다 |
| 파일럿 = insurers + customers | 작고 전형적인 CRUD다. 암호·인증과 무관하고 shared 검증 함수를 써서 패턴 확정에 적합하다 | claims를 파일럿으로: 상태 전이·템플릿·잠금이 얽혀 패턴과 도메인 문제가 섞인다 |
| auth·sensitive·signing은 마지막, opus·반박 검토 | 위험이 가장 크고(AGENTS §8), 앞선 Wave에서 패턴이 안정된 뒤 하는 편이 회귀가 적다 | 먼저 하기: 공통 패턴이 흔들리는 중에 고위험 코드를 건드리게 된다 |
| tsup 번들(G2) | 패키지 `exports`(.ts 원본)를 바꾸지 않고 이미지를 작게 만든다 | tsx 런타임: devDependency와 소스가 운영 이미지에 들어간다. tsc project references: 전 패키지 exports를 바꿔야 해 협업자와 충돌한다 |
| S3 호환 저장소, SMTP 메일 | 어댑터 하나로 로컬(MinIO·mailpit)과 운영을 모두 덮는다. 첨부 용량이 크다(청구당 50장, 파일당 20MB) | FS 볼륨: 디스크 증가와 백업 분리 문제가 있어 베타에서만 허용. 공급자 SDK별 어댑터: 어댑터 수만 늘어난다 |

### 5.1 검토 반영 (v0.1 → v0.2, `refactor/plan-review.md` ACCEPT-WITH-CHANGES)

| # | 처리 | 반영 위치·이유 |
|---|---|---|
| H1 | 수용 | §4.3 트랜잭션 규칙. 매핑은 `.catch(mapPgError)`로 트랜잭션 경계에서 하고, repo에서는 하지 않는다. R30 표 테스트에 COMMIT 시점 DEFERRED 오류 사례를 필수로 넣었다 |
| H2 | 수용 | §4.3. tx는 요청당 한 곳에서만 연다. 모듈 간 협력은 tx를 인자로 받는 함수로 한다. 불변 조건 ④, P3 공통 ⓓ, R02 tx 표, R35 done_when |
| H3 | 수용 | R12를 R10에 흡수해 한 커밋으로 묶었다. 실파일 glob 매치 검사, 실제 경로 위반 fixture, eslint.config.mjs를 영역에 추가 |
| H4 | 수용 | R45를 ★ opus로 올렸다. 고정 CIDR trustProxy, nginx XFF 덮어쓰기, edge만 포트 게시, 소비처 4곳 테스트 |
| H5 | 수용 | R48 신설(kms_key_version bootstrap, 보험사·양식 데이터 출처, 빈 DB E2E). R44 done_when을 빈 DB 기준으로 바꾸고 §7 데이터 항목 추가 |
| H6 | 수용 | 결정 (j) 신설. J1·J2·J3의 단계 그래프와 토큰을 비교했다. 추천은 **J2**: 오픈 경로가 P3에 기술적으로 의존하지 않고, auth·sensitive 같은 고위험 수정을 오픈 전에 피할 수 있으며, 오픈까지 토큰이 절반 이하로 준다. R40 의존은 J2에서 P1 |
| M1 | 수용 | R20b(`normalizeDate`를 shared `time/`으로 추출) 신설 |
| M2 | 수용 | R9를 "식별자 금지"에서 "`db.crypto` 접근을 sensitive와 조립 루트로 제한"하는 규칙으로 재정의 |
| M3 | 수용 | 불변 조건 ②에 예외를 명시했다. test/support.ts 하네스는 R30에서 1회만 고치고, 단언문 변경은 0으로 검증한다 |
| M4 | 수용 | R02b 특성화 테스트 신설(P0, 오픈 회귀 방지와 P3 안전망 겸용). P3 ⓐ를 "엔드포인트 전부 커버"로 강화 |
| M5 | 수용 | "routes 60%"와 "전 모듈 fake 테스트"를 삭제했다. repo는 tx 첫 인자 함수를 기본으로 허용하고, 작은 모듈은 routes + repo만 둔다. fake 테스트는 auth·signing·claims·files만 |
| M6 | 수용 | R44 명령별 역할 표(migrator LOGIN IN ROLE bz_owner / bz_jobs), R60 최초 슈퍼유저 부트스트랩 |
| M7 | 수용 | 고정 subnet, PG listen 한정, Lightsail 방화벽 1차, edge만 게시, R64에 포트 스캔 |
| M8 | 수용 | F2를 2~3일로 늘리고 R23·R24는 창 밖으로 뺐다. 미push 목록 수집과 lockfile 재생성 절차를 R04에 추가 |
| M9 | 수용 | R60·§7에 SES 샌드박스 해제, SPF·DKIM·DMARC, 실수신 확인 추가 |
| M10 | 수용 | 미연결 모듈은 `@bozone/shared/incubating` 서브패스로 노출하고, 앱 import는 규칙 1줄로 금지. (b) B1 내용도 바꿨다 |
| L1 | 수용 | R10 영역에 패키지 scripts·.prettierignore·globalIgnores 추가 |
| L2 | 수용 | 패키지명을 `back/server-core`→`@bozone/server-core`, `front/web-domain`→`@bozone/web-domain`으로 바꿔 `@bozone/<디렉터리>` 규약에 맞췄다 |
| L3 | 수용 | P1 게이트에 Master의 AGENTS.md 갱신과 협업자 문서 갱신 추가 |
| L4 | 수용 | R62에 역할 덤프 또는 재생성 스크립트, 백업 키 보관 위치 추가 |
| L5 | 부분 수용 | `pnpm deploy --prod`로 external만 설치하는 단계를 명시했다. alpine 회피는 단정하지 않고 R50에서 판정한다. musl 바이너리 가용성은 실행으로 확인한 것이 아니어서 기준을 열어 두었다 |
| L6 | 수용 | §2에 집계 기준(ts·tsx·sql)과 mjs 포함 수치 병기 |
| L7 | 수용 | §11 재추정. 합계 약 200만~280만, J2 오픈까지 약 100만~140만 |
| (Master) | 수용 | 결정 (k) "#17·#19 협업자 요청(K1) vs coder 위임(K2)" 추가. 추천은 K2다(#19가 앱 코드 연결까지 포함하므로) |

기각한 항목은 없다. 모든 High와 Med가 실제 코드 근거(파일:줄)로 확인돼 반박할 이유가 없었다.

### 5.2 앱 내부 구조·engine 계층 (v0.2 → v0.3, 사용자 요청)

| 판단 | 이유 | 기각한 대안과 이유 |
|---|---|---|
| (b) 추천을 B1에서 **B4**로 변경: 엔진은 사용처와 무관하게 `packages/shared/src/engines/<이름>`, 계약은 `contracts`, 미연결은 `incubating` | B1은 엔진을 현재 사용처에 따라 front·back 패키지로 흩었다. 그러면 다른 쪽이 쓰려 할 때 경계 lint에 막혀 다시 옮겨야 하고, "한곳에 모아 꺼내 쓴다"는 요청과 정면으로 충돌한다. 엔진은 순수 함수와 zod만 써서 본래 양쪽 공용이다. 와일드카드 exports를 쓰면 엔진을 추가할 때 index.ts를 고치지 않아도 되므로, 지금 반복되는 export 줄 병합 충돌도 사라진다 | B1 유지: 위 충돌. B5 엔진별 패키지: package.json 20여 개와 엔진 추가마다 lockfile 변경이 필요해 1인 운영에 과하다. `packages/engines` 별도 패키지: 패키지명이 바뀌어 협업자 import가 전부 깨지는데, 서브패스와 비교해 이득이 없다 |
| ports·fakes만 `back/server-core`로 | I/O 경계 인터페이스와 테스트용 가짜는 "순수 규칙"이 아니다. 사용처도 back뿐이다 | ports를 contracts에 두기: 프론트에 서버 I/O 개념이 노출된다 |
| crypto-core는 engine으로 보지 않음 | WebCrypto·`@hpke/*`에 의존하는 비동기 I/O 성격이다. engine 규약(전역 `crypto` 금지)과 맞지 않는다 | engines로 흡수: 규약에 예외를 만들어야 한다 |
| 승격 기준 3가지(서버·브라우저 일치 규칙 / 두 곳 이상 사용 / 중추 계산) | "중추 기능은 engine"의 경계를 판정할 수 있게 하려는 것이다. 화면 표시 변환까지 engine으로 올리면 engine이 UI에 끌려간다 | "모든 순수 로직은 engine": feature `model/`이 사라져 engine이 비대해진다 |
| engine은 현재 시각을 인자로 받는다 | 순수성과 테스트 재현성을 위해서다. #17(`grantedAt > now` 미검사) 같은 시각 관련 결함을 줄인다 | 즉시 error로 강제: 기존 위반이 있어 R11 시점에 깨진다. warn으로 시작해 P2에서 0으로 만든다 |
| Master 초안 트리를 대부분 채택하되 조정 | web은 이미 app/pages/features/platform/state가 있어 바꿀 것은 feature 내부와 공개 면뿐이다. api의 plugins·auth·rate-limit은 `http/`로, 기반 파일은 `core/`로 모아 A3 규칙(기반 ↛ modules)을 경로로 표현할 수 있게 했다 | 모듈마다 service·repo 강제: M5(과설계)에 어긋난다. 작은 모듈은 routes·schemas·repo만 둔다 |
| 의존 규칙 A1·A2는 로컬 ESLint 규칙(약 60줄)으로 | 모듈마다 동적으로 경로를 계산해야 해서 `no-restricted-imports` 정규식으로는 표현할 수 없다. 기존 R9는 이 규칙의 특수 사례라 흡수한다 | eslint-plugin-boundaries 도입: 의존성이 추가되고, 기존 boundaries.mjs와 규칙 체계가 둘로 나뉜다 |
| 기존 위반은 **파일 단위 허용 목록 + 항목 수 상한 테스트** | J2를 골라도 새 코드는 P1부터 규약을 따르게 하면서, 기존 코드 이전은 P2·P3로 미룰 수 있다. 상한 테스트 때문에 허용 목록은 늘지 않는다 | 규약 적용을 P3로 미루기: J2에서 오픈 전 새 코드(adapters·CLI)가 규약 없이 쌓인다. 한 번에 전부 이전: P1이 P3 규모로 커진다 |
| R31 파일럿을 "규약 검증 + 체크리스트 확정"으로 | 규약은 책상에서 정한 것이다. 첫 실제 적용에서 마찰을 찾아 규약·lint·템플릿을 고치는 단계가 필요하다 | 파일럿 없이 Wave 진행: 규약 결함이 14개 모듈에 복제된다 |
| front 정리(R39a·b)를 P3에 back Wave와 병렬로 | 파일 영역이 겹치지 않는다. front 허용 목록을 0으로 만들어야 P3 게이트가 닫힌다 | 별도 Phase: 일정만 길어진다 |
| (v0.4) R2 이전을 R47(기반·codegen) → R39a∥R39b(feature별 이전 + 구조 정리 + 타입 교체) → R71(제거)로 배치. session은 호환 훅으로 이행 | 수기 타입 교체, Query 이전, 템플릿 정리가 모두 `features/*/api.ts`와 page를 건드려 한 번에 고치는 것이 가장 싸다. 독립 진행은 15만~25만, 묶으면 증분 8만~15만이다. reauth와 토큰 처리는 보안 경계라 R47만 opus와 반박 검토를 붙였다. 호환 훅이 있으면 R47이 18개 session 사용 파일을 건드리지 않아 R39와 파일이 겹치지 않는다. `/sign`은 캐시가 필요 없고 `credentials:'omit'`을 보장해야 해서 RTK Query 밖에 둔다 | R2를 독립 TASK 하나로: 같은 파일을 두 번 고치게 된다. 빅뱅 전환(R47에서 전부): 25파일을 한 커밋에 바꿔 revert 단위가 너무 크다. sign까지 RTK로: 인증 baseQuery와 섞일 위험만 생긴다 |

## 6. 토큰 실사용 (2026-11-20)

| 단계 | 실제 토큰 |
|---|---|
| 1단계 조사 3건 (sonnet) | 약 27만 (front 7.3만 · shared-infra 7.7만 · back 11.7만) |
| 2단계 계획서 v0.1·v0.2 (architect·opus, 이어 붙임) | 약 16.4만 |
| v0.3 내부 구조·engine 계층 | 약 5.5만 |
| v0.4 RTK(R2)·재작성 목록 | 약 1.8만 |
| 3단계 반박 검토 (code-reviewer·opus) | 약 12.8만 |
| 합계 | 약 63만 (1차 예상 45만~50만 + 추가 요청 2건 예상 9만~11만 대비 약 +5%) |

다음 단계: 사용자가 결정 (j)·(k)·(a)·(b)를 고른 뒤 P0을 착수한다. 결정은 architect가 decisions.md에 반영하고, R 번호 TASK는 planner가 tasks.md에 반영한다.

## 7. P0 착수 (2026-11-20)

- 사용자 "계속해" → Master는 추천안 수용으로 해석했다: (j) J2, (k) K2, (a) 같은 저장소, (b) B4. 사용자 확인이 필요하다.
- 원격 main을 받았다(3d8ce34까지). `plan/progress.md` 충돌은 원격판을 택했다(같은 취지 문구가 이미 반영돼 있었다).
- R01 일부: `.gitignore`(env.md) 커밋 f351530은 로컬에만 있다.
  - pre-push 테스트에서 web 암호화 테스트 6건이 실패해 push가 막혔다(`importKey: 2nd argument is not instance of ArrayBuffer`).
  - 원격 CI(node 22 최신)는 초록이고, 로컬은 node v22.14.0이다. 로컬 Node 버전 문제로 추정한다.
- R05·R02·R03b 디스패치는 자동 모드 안전 판정 무응답으로 보류했다.
- 2026-11-20: R03b 재확인 완료(3.5만). 앱에 연결된 미해소 결함은 #17·#19뿐이고, 나머지는 incubating 격리(D-040)로 처리한다.
- 2026-11-20: R03a #17·#19 수정 완료.
  - 작업: coder(opus) 9.7만, code-reviewer(opus) PASS 4.9만. 커밋 54527cc(로컬).
  - 후속:
    - 잘못된 미래 동의 기록을 운영자가 정정하는 절차가 없다(리뷰 지적 1).
    - packages/shared에 `test` 스크립트가 없어, 규칙 파일이 필수로 정한 검사가 실제로는 돌지 않는다(지적 4). P1 R10에 포함할 예정이다.
- 2026-11-20: R05 결정 기록 완료(13.5만). D-037~041, N44~N51. 커밋 3ee4f99(로컬).
- push 대기: 로컬 커밋 f351530·3ee4f99·54527cc. 로컬 Node v22.14.0에서 web 암호화 테스트 6건이 실패해 pre-push 훅이 막고 있다(CI는 초록).
