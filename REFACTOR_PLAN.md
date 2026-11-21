# REFACTOR_PLAN — front/back 분리, back 레이어링, 컨테이너화, 서비스 오픈

> 상태: **v0.6 (2026-11-21, architect)**. 결정 (j)(k)(a)(b)(l)은 D-037~D-041로, (c)(d)(e)(f)(g)(h)(i)는 **D-042~D-048로 확정**됐다((j)(k)(a)(b)와 (c)~(i)는 사용자의 "계속해"·"가즈아, 계속 진행해"를 Master가 추천안 수용으로 해석한 것이고, 사용자는 동업자와 협의했다고 밝혔다). 공유 테스트 환경(m)도 **D-050으로 확정(N51 종결, 추천 채택(사용자 위임))**됐다. 사용자 결정은 §3에 모았다.
> 변경 이력
> - 2026-11-21(D-053): (j) J2의 제약("오픈 전 auth·sensitive·signing 변경 금지", 부칙 "R47 전 새 front feature 금지")을 사용자 직접 지시로 해제했다. 단계 순서와 §1 비목표·불변 조건은 리팩터 TASK에 그대로 적용한다. 기능 구현은 별도 트랙(D-053 ③)이며 R47은 그 선행으로 당긴다.
> - 2026-11-21(D-049): §1 비목표의 "스키마 변경 금지"에 `0016` 전진 마이그레이션 1개 예외를 추가했다(schema-review §3-1 A3~A5 한정, 추천 채택(사용자 위임)).
> - v0.6: (c)~(i)를 확정(D-042~D-048)으로 표기. (e) 확정으로 D-012 2·4항·N34가 개정됐다. P4 TASK(R40~R48)를 `plan/tasks.md`에 등록했다. 본문 각 절의 "미결"·"추천" 표현은 §3 표가 우선한다.
> - v0.5: R05 반영. §3 표기를 "확정(D-NNN)"·"미결(N-NN)"으로 맞췄다. 사용자 방침(공유 테스트 환경, N51)을 반영해 **R55~R57(홈 서버 스테이징)**을 P5에 추가했다. TASK-097(CSP 보안 헤더 단일 원천, 커밋 427f04b)과 충돌하던 R10·R14·R51·컨테이너 사양을 고쳤다. (e)에 자가 호스팅(E4) 검토 한 줄을 남겼다. §7·§9·§10·§11을 정리하고 §11의 중복된 표 머리글을 지웠다.
> - v0.2: 반박 검토 [`refactor/plan-review.md`](refactor/plan-review.md)(ACCEPT-WITH-CHANGES) 반영. 항목별 내역은 REFACTOR_PROCESS §5.1.
> - v0.4: 사용자 확정 결정 (l) front 상태관리 = R2(RTK·RTK Query) 반영. R47을 재정의하고 R71을 추가했다. §5.1 재작성 대상 목록을 추가하고 토큰을 다시 계산했다.
> - v0.3: 사용자 요청 반영. 앱 내부 구조와 기능 추가 규약(§4.4), engine 계층(§4.5)을 새로 썼다. 결정 (b)의 추천을 B1에서 B4로 바꿨다. R11·R39를 추가하고 R20·R21·R23·R31을 바꿨다. 근거는 REFACTOR_PROCESS §5.2.
> 근거 조사: [`refactor/inventory-back.md`](refactor/inventory-back.md) · [`refactor/inventory-front.md`](refactor/inventory-front.md) · [`refactor/inventory-shared-infra.md`](refactor/inventory-shared-infra.md). 과정 기록: [`REFACTOR_PROCESS.md`](REFACTOR_PROCESS.md).
> 표기 규칙
> - 근거: [사실]은 코드·문서에서 확인한 것, [추정]은 정황 판단, [미확인]은 열어 보지 않은 것이다.
> - 규모(변경·이동 줄 기준, 추정): S는 200줄 미만, M은 200~800줄, L은 800줄 초과다.
>
> 결정이 나면 architect가 `plan/decisions.md`에 D-번호로 기록하고, planner가 `plan/tasks.md`에 TASK-R*를 반영한다.

---

## 1. 목표·비목표

| 구분 | 내용 |
|---|---|
| 목표 1 | 저장소를 **front(브라우저)·back(서버)·contract(양쪽 공용 계약)** 세 영역으로 나누고, 경계를 lint로 강제한다. |
| 목표 2 | back(apps/api)을 **route → service → repository** 구조로 바꾼다. 외부 의존(메일·파일 저장·키)은 포트·어댑터로 둔다. OOP는 실제 반복과 분기가 있는 곳에만 쓴다(§4.3). |
| 목표 3 | DBMS를 뺀 나머지(api·jobs·web)를 컨테이너로 만든다. 마이그레이션·기준 데이터 부트스트랩·시드 import·감사 검증의 **운영 실행 경로**를 만든다. |
| 목표 4 | 차단 결함을 고치고 운영 체크리스트(보안·백업·관측·롤백·메일)를 통과해 **서비스를 오픈**한다. |
| 목표 5 | 기능을 쉽게 추가할 수 있도록 각 앱의 **소스 내부 구조를 고정**한다. 중추 도메인 로직은 **engine**에 모아 공개 면 하나로 front·back 어디서든 꺼내 쓰게 한다(§4.4·§4.5). 규약은 lint로 강제하고, 새 코드는 P1부터 바로 따른다. |
| 비목표 | 기능 추가(admin/CMS, 2번째 기기 승인, 전달 채널 등), DB 스키마·RLS·SQL 함수 변경(예외: H5 부트스트랩 행 추가, **D-049 D2에 따른 `0016` 전진 마이그레이션 1개**. 허용 범위는 `refactor/schema-review.md` §3-1 A3~A5와 결정된 B안뿐이다), shared 순수 엔진의 클래스화, ORM 쿼리 빌더 전환, 다중 인스턴스, KMS 도입(§10 미결) |

**불변 조건**: 리팩터링 TASK는 동작을 바꾸지 않는다. 지킬 것은 다음과 같다.
- ① OpenAPI 스냅샷 diff 0
- ② 기존 테스트의 단언문(`expect` 줄) 변경 0. 예외는 R30에서 `apps/api/test/support.ts` 하네스를 1회 고치는 것뿐이다.
- ③ 특성화 테스트(R02b) 통과
- ④ 핸들러별 트랜잭션 개수·사용 풀·순서 불변

동작 변경(결함 수정)은 별도 TASK로 둔다.

## 2. 현재 상태 요약 (기준 커밋 `ba5323d`)

| 항목 | 수치·사실 | 출처 |
|---|---|---|
| 규모 | 테스트 포함 약 4.7만 줄(ts·tsx·sql 기준). api 7,393 · jobs 503 · web 5,885 · shared 21,810(src 약 15.4k) · db 7,797 · crypto-core 1,328(mjs 포함 시 1,524) · ui 1,277 · pdf 541 · design-tokens 309 | REFACTOR_PROCESS §2, plan-review L6 |
| api | `/v1` 아래 operationId 77개. 모듈 14개(auth 527 · sensitive 496 · claims 481 · customer-records 405 · signing 351 · tenants 336 · customers 329 · claim-files 282 · members 275 · devices 231 · consents 228 · files 188 · insurers 62 · health 21). 라우트 합계 약 4.2k줄 | inventory-back §1, plan-review |
| api 구조 | 라우트 파일 하나에 zod·인가·트랜잭션·raw SQL·응답 매핑이 함께 있다. DI는 클로저 팩토리(`AuthDeps`)다. PG 오류 매핑이 모듈마다 중복되고, 일부는 **COMMIT 시점의 DEFERRED 트리거 오류**를 트랜잭션 밖에서 잡는다(sensitive/index.ts:400·439, 0003:201-202) | inventory-back §3, plan-review H1 |
| 모듈 간 tx | claim-files는 자기 트랜잭션 안에서 sensitive의 `insertInPersonSignature(tx, …)`를 호출한다(claim-files/routes.ts:254-277) | plan-review H2 |
| `req.ip` 소비처 | 속도 제한, 감사 체인(audit.ts:48), 세션 생성·재설정(auth/routes.ts:108·363), 대면 서명 증빙(claim-files/routes.ts:274) | plan-review H4 |
| CMS·기준 데이터 | CMS는 **없다**. `data/`에는 claim-templates만 있고 insurers·claim-forms는 없다. `ref.kms_key_version` 행은 개발 PGlite 경로(server.ts:29-31)에서만 넣는다. importSeed 실행기가 없다 | inventory-back §2, plan-review H5 |
| 공용 코드 | shared 모듈 30개를 배럴 하나로 export한다. 앱에 연결된 것은 절반 이하다. coverage-analysis의 `dates.ts`를 customers·schedule가 import한다 | inventory-shared-infra §1, plan-review M1 |
| 계약 | web 응답 타입은 수기로 쓴다. OpenAPI 스냅샷은 서버 회귀 검사에만 쓴다 | inventory-front §3 |
| 인증 출처 | `__Host-rt; Path=/; HttpOnly; Secure; SameSite=Strict`(auth/routes.ts:48). CORS 등록이 없다 | 코드 확인 |
| 런타임 | api는 tsx로 실행하고 build·start가 없다. jobs는 엔트리가 없다. Dockerfile·compose·infra/는 없다. HOST 기본값은 127.0.0.1이다 | inventory-back §5 |
| 경로 결합 | `data/` 상대경로와 tsconfig extends는 디렉터리 깊이(2단)만 유지하면 그대로다. 단 패키지 test 스크립트의 경로 인자, openapi:write 경로, eslint·prettier ignore, **eslint 경계 glob**은 모두 바뀐다 | plan-review H3·L1 |
| 미해결 차단 이슈 | #17 동의 `grantedAt > now`, #15 `hasNonCoveredRider ?? true`, #12 `AGE_RE`, #25 legal hold, #19 `canChangeMemberRole`. #14·#16·#6·#9는 미확인 | Master, review/PR-0NN_*.md |

## 3. 사용자 결정 목록

| 번호 | 주제 | 상태 | 내용 | 필요 시점 |
|---|---|---|---|---|
| (j) | 리팩터 먼저 vs 오픈 먼저 | **확정(D-037)** | **J2 오픈 먼저**. 부칙: 오픈 전에 새 front feature를 추가하면 R47을 먼저 당긴다 | - |
| (k) | #17·#19 수정 담당 | **확정(D-038)** | **K2 coder 위임**. 협업자 통보 완료(2026-11-20) | - |
| (a) | 분리 방식 | **확정(D-039)** | 같은 저장소 재배치(`front/`·`back/`·`packages/`) | - |
| (b) | shared 재배치·engine 위치·crypto-core·pdf 귀속 | **확정(D-040)** | **B4**: shared = contracts + engines + incubating 서브패스. ports·fakes는 back/server-core로, pdf는 front로, crypto-core는 중립 | - |
| (l) | front 상태관리 | **확정(D-041)** | RTK + RTK Query. TanStack Query·zustand 제거. D-015 개정 완료 | - |
| (d) | 운영 출처 구조 | **확정(D-043)** | D1 같은 출처 프록시 | - |
| (e) | 배포 대상·PG 위치 | **확정(D-044)** | E1 Lightsail 인스턴스 + compose + PG17 호스트 설치. D-012 2·4항·N34 개정 | - |
| (g) | api·jobs 빌드 | **확정(D-046)** | G2 tsup 번들. `MIGRATIONS_DIR` 문제는 R40 | - |
| (h) | 파일 저장소 | **확정(D-047)** | H2 S3 호환(로컬 MinIO). FS는 베타 전용 | - |
| (i) | 운영 메일 | **확정(D-048)** | SMTP 어댑터 하나(로컬 mailpit, 운영 SES SMTP) | - |
| (c) | API 계약 공유 | **확정(D-042)** | C2 OpenAPI 생성(RTK codegen) | 시기: P3(R47). 당기면 그 전(J2 부칙) |
| (f) | 기준 데이터 관리 | **확정(D-045)** | F1 data/ + CLI. 최소 admin은 오픈 뒤 별도 트랙 | R48 ②의 작성 주체는 별도 결정 |
| (m) | 공유 테스트 환경(집 Ubuntu 서버) | **확정(D-050)** | 최종 Docker compose + PG17 호스트 설치, 임시 pm2. 베어메탈은 채택 안 함. 추천 채택(사용자 위임) | - |

(c)~(i)는 2026-11-21에 확정됐다(R48 ②의 작성 주체 결정은 남아 있다). (m)은 이 문서에서 새로 붙인 기호이고 정식 번호는 N51(D-050으로 종결)이다.

### (l) front 상태관리 — 확정(D-041, R2)

- 결정 내용: 서버 상태는 RTK Query로 옮긴다. feature마다 `injectEndpoints`를 쓰고, 무효화는 tags로 한다. 세션은 `sessionSlice`로 옮긴다. TanStack Query와 zustand는 제거한다.
- D-015(TanStack Query + Zustand)는 D-041로 개정됐다(`decisions.md`에 개정 표기).
- 현재 범위 [사실, Master 측정, apps/web/src 기준]
  - TanStack Query: 10개 파일, `useQuery` 20곳, `useQueryClient` 12곳, `invalidateQueries` 13곳, `setQueryData` 4곳, `useMutation` 0곳
  - zustand: `state/session.ts` 31줄, 사용 파일 18개
- 결정 (c)와 묶는다: C2 생성 타입을 `@rtk-query/codegen-openapi`로 엔드포인트·훅 생성으로 대체한다. 수기 타입 교체와 RTK 이전이 같은 파일(`features/*/api.ts`)을 건드리므로, 한 번만 고친다.
- 보안 제약(R47·R71 done_when에 들어감)
  - access 토큰은 메모리 store에만 둔다. redux-persist 등 영속화를 금지한다.
  - 운영 빌드에서는 DevTools를 끈다(`devTools: import.meta.env.DEV`).
  - CryptoKey 등 직렬화할 수 없는 값은 store 밖(platform/keystore)에 둔다.
  - `/sign`은 `credentials: 'omit'`을 유지하고 reauth 대상에서 제외한다. 공개 서명은 RTK Query로 옮기지 않고 지금의 독립 fetch 함수로 둔다. 캐시가 필요 없고, 인증 baseQuery와 섞이지 않게 하려는 것이다.
- 민감 응답 규칙(D-015의 `gcTime: 0`)은 RTK Query에서 `keepUnusedDataFor: 0`으로 옮긴다(D-015 개정 반영 완료).
- 현황 재확인(2026-11-20): `@tanstack/react-query` import는 여전히 10개 파일이다. 최근 커밋(TASK-044 고객 동의 패널 등)이 TanStack 사용 파일을 늘리지 않았다. 부칙(오픈 전 새 front feature)은 새 feature가 생길 때 발동한다.

### (j) 리팩터 먼저 vs 오픈 먼저 — 확정(D-037, J2)

오픈에 필요한 빌드·어댑터·컨테이너(P4·P5)는 레이어링(P3)과 기술적으로 의존하지 않는다. 포트는 이미 있고, server.ts에서 조립만 바꾸면 된다(server.ts:96-112).

| 선택지 | 단계 그래프 | 오픈까지 토큰 [추정] | 전체 토큰 [추정] | 장단점 |
|---|---|---|---|---|
| J1 리팩터 먼저 | P0 → P1 → P2 → P3 → P4 → P5 → P6(오픈) | 약 240만~335만 | 약 240만~335만 | 오픈 시 코드 구조가 깨끗하다. 오픈이 가장 늦고, 위험이 가장 큰 P3(auth·sensitive 수정)를 오픈 직전에 한다 |
| **J2 오픈 먼저** | P0 → P1 → P4 → P5 → P6(오픈) → P2 → P3(back Wave ∥ front 트랙 R47 → R39 → R71) | **약 100만~140만** | 약 245만~340만(오픈 후 P3 배포·스모크 비용 포함) | 오픈이 가장 빠르다. R11 규약은 P1에 있으므로 오픈 전에 추가되는 새 코드(adapters·jobs CLI·bootstrap)도 처음부터 규약을 따른다. 운영 피드백을 받은 뒤 레이어링한다. 특성화 테스트(R02b)가 오픈 회귀 방지와 P3 안전망을 겸한다. 대신 운영 중인 코드를 리팩터링하게 되어 배포마다 롤백 절차(R61)를 쓴다 |
| J3 병렬 | P0 → P1 → {P2 → P3 ∥ P4 → P5} → P6 | 약 250만~345만(달력 시간만 단축, 충돌 재작업 포함) | 약 250만~345만 | config·server.ts·app.ts를 P3(R30)와 P4(R41~R45)가 동시에 고쳐 공유 파일 충돌이 크다. 동시 실행 3개 제한(AGENTS §10)에도 걸린다 |

**확정: J2(D-037).** 부칙: 오픈 전에 새 front feature를 추가하면 R47(RTK 기반)을 먼저 당긴다. 홈 서버 스테이징(§5 R55~R57, N51)은 이 순서에서 **오픈 전 검증의 무대**다(R54 흐름, R61 배포 → 롤백 → 재배포). 추천 당시 이유는 다음과 같다.
1. 사용자 목표는 "서비스까지"이고 P3는 동작을 바꾸지 않는 개선이다. 오픈 경로에서 P3를 빼면 오픈까지 드는 토큰과 위험이 절반 이하로 준다.
2. P3의 가장 위험한 부분(auth·sensitive·signing)은 오픈 전에 건드리지 않는 편이 안전하다. 오픈 전 보안 반박 검토(TASK-035, R64)가 지금 코드 기준으로 한 번에 끝난다.
3. P2(shared 정리)도 오픈과 무관하다. 오픈 후로 미루면 동결 창 F2를 협업자 일정에 맞춰 잡을 수 있다.
4. J2에서도 P1(디렉터리 분리)은 오픈 전에 한다. 컨테이너 파일 경로(`front/Dockerfile`, `back/Dockerfile`)를 한 번만 정하기 위해서다.

### (k) 차단 결함 #17·#19 수정 담당 — 확정(D-038, K2)

| 선택지 | 내용 | 장단점 |
|---|---|---|
| K1 협업자에게 요청 | review/PR-017·019의 변경 요청 그대로 협업자가 고친다 | 원 작성자가 맥락을 안다. 협업자 일정에 P0 전체가 묶인다 |
| **K2 coder 위임 + 협업자 사전 통보** | coder가 고치고(#19 rbac는 opus) code-reviewer가 판정한다. 협업자에게는 대상 파일과 시점을 미리 알린다(AGENTS §6.1 공유 파일 규칙) | P0 일정을 우리가 통제한다. 협업자 미push 작업과 충돌할 수 있다(사전 통보로 완화) |

**확정: K2(D-038).** 협업자 통보는 2026-11-20에 완료됐다. #19는 tenants PATCH와 web OrganizationPage 연결까지 포함한다. shared 밖의 앱 코드를 함께 고쳐야 해서 앱 쪽 맥락이 있는 coder가 맞다. 협업자가 이미 수정 중이라고 답하면 K1로 바꾼다.

### (a) 분리 방식 — 확정(D-039, A)

| 선택지 | 내용 | 장점 | 비용·위험 |
|---|---|---|---|
| **A. 같은 저장소, 워크스페이스 재배치** | `front/*`, `back/*`, `packages/*`(공용)로 나누고 lint로 경계를 강제한다 | 깊이가 같아 `data/` 경로와 tsconfig가 그대로다. 계약이 자동으로 동기화된다. CI·pre-push가 하나다 | 물리 분리는 디렉터리 수준이다. 이미지 빌드 컨텍스트가 저장소 전체(.dockerignore로 축소) |
| B. 두 저장소 + 사설 패키지 | shared·crypto-core를 GitHub Packages로 배포한다 | 완전 분리 | dist·semver·레지스트리가 필요하다. 봉투 형식 버전 어긋남 위험. 1인 운영에 과하다 |
| C. 재배치 없이 lint만 | 경계 규칙만 추가 | 최소 비용 | "나눈다"는 요구를 구조로 보여 주지 못한다 |

**확정: A(D-039).**

### (b) shared 재배치 규칙, engine 위치, crypto-core·pdf 귀속 — 확정(D-040, B4)

v0.2 추천 B1은 순수 엔진을 **현재 사용처 기준**으로 쪼갰다. coverage-analysis는 front로, audit-chain·seed는 back으로 보냈다. 이번 요청("중추 기능은 engine에 모아 꺼내 쓸 수 있게")과는 두 지점에서 충돌한다.
1. 엔진이 front·back 패키지에 흩어지면, 다른 쪽이 나중에 쓰려 할 때 경계 lint(front↛back)에 막혀 다시 옮겨야 한다. 예: 서버 쪽 보장분석 검증, admin에서 감사 체인 표시.
2. 엔진은 순수 함수와 zod만으로 이루어져 본래 브라우저·서버 공용이다. 사용처로 위치를 정할 이유가 없다.

그래서 엔진은 **한 패키지 안의 `engines/<이름>`**에 두고, 사용처 제한은 위치가 아니라 import로 관리하는 쪽으로 바꾼다.

| 선택지 | 내용 | 비용·위험 |
|---|---|---|
| B1(v0.2 추천) | 계약만 shared에 남기고 한쪽 전용 엔진은 `back/server-core`·`front/web-domain`으로 이동 | 위 충돌. 엔진 위치가 사용처 변화에 따라 계속 바뀐다 |
| **B4. shared를 `contracts`·`engines`·`incubating` 서브패스로 나눈다** | `packages/shared/src/{contracts/, engines/<이름>/, incubating/<이름>/, lib/}`. exports는 `./contracts`, `./engines/*`, `./incubating/*` 와일드카드 3줄. 루트 배럴(`.`)은 전환 기간에만 호환용으로 두고 P2에서 없앤다. I/O 포트(`ports/*`)와 `fakes`만 `back/server-core`로 옮긴다. `front/web-domain`은 만들지 않는다 | 패키지명·경로를 유지한다(협업자 충돌 최소). **엔진을 추가할 때 `index.ts`·exports를 고치지 않아도 된다.** 지금은 병합할 때마다 index.ts export 줄이 충돌한다(progress.md). shared 내부 git mv가 L 규모라 F2 창 안에서 해야 한다 |
| B5. 엔진마다 별도 패키지(`@bozone/engine-<이름>`) | 가장 강한 격리 | package.json 20여 개가 필요하다. 엔진을 추가할 때마다 lockfile을 고쳐야 한다. 1인 운영에 과하다 |
| B2·B3 | v0.2와 같다 | 위와 같다 |

**확정: B4(D-040).** 위치 하나(`@bozone/shared/engines/<이름>`)로 front·back 어디서든 꺼내 쓴다. 번들 크기는 서브패스 import와 `sideEffects:false`, tsup·vite 트리셰이킹으로 관리한다. B1에서 우려한 서버 번들 비대 문제는 서브패스로 해소된다. incubating 격리(M10)와 패키지명 규약(L2)은 그대로 유지한다. 세부 규칙은 §4.5에 있다.

| 항목 | 선택지 | 추천 |
|---|---|---|
| crypto-core | ① `packages/` 중립 유지 ② front로 옮기고 `readEnvelopeHeader`를 shared로 추출 | **①**. 봉투 형식의 원천을 하나로 둔다. api 테스트 7개 파일도 이 패키지를 쓴다. 대신 api tsconfig의 `lib: DOM`이 남는다 |
| pdf | front로 / 그대로 | **front**(`front/pdf`). N28이 B로 바뀌면 다시 본다 |

### (c) API 계약 공유 방식 — 미결(N44)

| 선택지 | 내용 | 비용 |
|---|---|---|
| C1 수기 타입 유지 | 현행 | 드리프트를 컴파일 타임에 못 잡는다 |
| **C2 OpenAPI → 생성 타입** | 스냅샷에서 `openapi-typescript`로 `front/web/src/platform/api/schema.gen.ts`를 만들고, CI에서 생성물 일치를 검사한다 | devDependency 1개. 교체 작업 M. operationId 77개·응답 스키마 76개로 전제가 성립한다 |
| C3 shared에 요청·응답 zod | 런타임 공유 | 스키마 70여 개를 이동해야 하고 협업자와 충돌한다 |

**추천: C2**(R47). 결정 (l)에 따라 생성 도구는 `@rtk-query/codegen-openapi`(엔드포인트·훅·타입)다. J2에서는 오픈 후에 한다.

### (d) 운영 출처 구조 — 미결(N45)

| 선택지 | 내용 | 영향 |
|---|---|---|
| **D1 같은 출처 + 리버스 프록시** | `app.<도메인>`에서 정적 파일과 `/v1` 프록시를 함께 제공 | 쿠키·Origin 검사 코드 변경 0. 개발 환경(vite proxy)과 같다 |
| D2 하위 도메인 + CORS | `app.`/`api.` 분리, credentials CORS | preflight 비용, Safari 실측(103b) 필요 |
| D3 Vercel + rewrite | 브라우저 입장에서는 같은 출처 | 20MB 업로드가 외부 rewrite를 통과하는지 공식 문서로 미확인이라 PoC 필요 |

**추천: D1.** CORS는 "허용 없음"을 테스트로 고정한다. 프록시 뒤 클라이언트 IP 처리는 R45(★)에서 한다.

### (e) 배포 대상과 PG 위치 — 미결(N46)

| 선택지 | 구성 | 월 비용 [추정] | 장단점 |
|---|---|---|---|
| **E1 단일 VM + compose, PG 호스트 설치** | Lightsail 인스턴스 4GB(또는 EC2 t4g.medium). compose(edge·web·api·jobs) + PG17 apt/systemd | $24~35 | D-012 취지와 "DBMS 제외"를 함께 충족한다. 백업·업그레이드는 직접 한다 |
| E2 단일 VM + RDS PG17 | | +$15~30 | 백업이 자동이다. D-012 "RDS 보류"를 뒤집는다 |
| E3 Vercel(web) + VM | SPECS 문구와 일치 | E1 + Vercel Pro [추정] | D3 PoC 필요. 헤더·배포 통제를 두 곳에서 관리 |
| E4 자가 호스팅(집 서버 운영, 검토용) | N51 스테이징 서버를 운영에도 쓴다 | 전기·회선 | 고정 IP·회선 가용성·정전·물리 보안·메일 발신 평판 문제가 있어 실고객 운영에는 비추천 [추정]. 스테이징으로만 쓰는 것은 (e)와 무관하다 |

**추천: E1.** 스테이징을 자가 호스팅(R55~R57)해도 운영 배포 대상은 이 (e)가 정하며, 스테이징은 (e)를 바꾸지 않는다.
- 개정할 문서: D-012 2·4항, N34 A안("PG 동거" → "호스트 설치"), SPECS 47·60행(Vercel을 선택 사항으로).
- 이미지는 호스트에서 빌드하고 git sha로 태그한다. 직전 2개를 보관하고 레지스트리는 두지 않는다.
- 호스트 PG 접속 조건(M7)
  - compose 네트워크 subnet을 고정한다.
  - PG `listen_addresses`는 127.0.0.1과 브리지 게이트웨이로 한정한다.
  - 1차 방화벽은 Lightsail 방화벽이다. Docker 포트 게시는 ufw를 우회하기 때문이다.
  - 포트는 edge만 게시한다.

### (f) 기준 데이터 관리 — 미결(N47)

| 선택지 | 추천 |
|---|---|
| **F1 `data/` + `seed:import` CLI 유지(D-017)** + 운영 데이터 작성 경로(R48) | **추천** |
| F2 최소 admin(TASK-023·053) | 오픈 후 별도 트랙(`front/admin` 예약) |
| F3 범용 CMS | 비추천 |

### (g) 빌드, (h) 파일 저장소, (i) 메일 — 미결(N48·N49·N50)

| 항목 | 선택지 | 추천 |
|---|---|---|
| (g) | G1 tsx 런타임 / **G2 tsup 번들** / G3 tsc project references | **G2.** exports를 바꾸지 않는다. external(`pg`, `@node-rs/argon2`)은 런타임에 필요하며 `pnpm deploy --prod`로 설치한다(dependencies 전체가 설치된다. D-046 개정 R40-R2) |
| (h) | H1 FS 볼륨 / **H2 S3 호환**(로컬 MinIO) | **H2.** 청구당 첨부 50장·파일당 20MB. H1은 베타에서만 |
| (i) | **SMTP 어댑터 하나** / SES SDK / Resend | **SMTP.** 오픈 조건: SES 샌드박스 해제, SPF·DKIM·DMARC |

## 4. 목표 구조

### 4.1 디렉터리 (A·B4 기준, 깊이 2단 유지)

```
front/
  web/            ← apps/web
  ui/             ← packages/ui
  design-tokens/  ← packages/design-tokens
  pdf/            ← packages/pdf
  web/security-headers.json   보안 헤더 단일 원천(TASK-097, 현재 apps/web/). nginx 헤더는 여기서 생성·검사
  Dockerfile, nginx/{default.conf, security-headers.conf(생성물)}   (P5)
back/
  api/            ← apps/api   (내부 구조 §4.4)
  jobs/           ← apps/jobs  (src/cli.ts + src/tasks/*, P4)
  db/             ← packages/db
  server-core/    ← (P2) shared/{ports, fakes}   I/O 포트와 가짜 구현만
  Dockerfile      (P5, target api·jobs)
packages/
  shared/         경로·이름 유지. src/{contracts, engines/<이름>, incubating/<이름>, lib}  (§4.5)
  crypto-core/    중립(브라우저·Node 공용, WebCrypto 사용이라 engine 아님)
ARCHITECTURE.md   (P1 R11) 앱 내부 구조·engine·기능 추가 절차의 단일 원천
data/             그대로(이미지에 복사, BZ_DATA_DIR로 주입)
infra/compose/{compose.yml, compose.prod.yml, compose.staging.yml, .env.example, Caddyfile}   (P5)
infra/staging/        홈 서버 스테이징 스크립트·임시 pm2(R55·R57), runbooks/staging-*.md
infra/runbooks/, infra/scripts/   (P6)
tooling/, test/   그대로
```

### 4.2 패키지 의존 그래프

```
front/web ──► front/{ui, pdf, design-tokens}, @bozone/shared/{contracts, engines/*}, packages/crypto-core
front/ui  ──► front/design-tokens
back/api  ──► back/{server-core, db}, @bozone/shared/{contracts, engines/*}, packages/crypto-core
back/jobs ──► back/{server-core, db}, @bozone/shared/{contracts, engines/*}
back/server-core ──► @bozone/shared/contracts
packages/crypto-core ──► @bozone/shared/contracts
packages/shared ──► (없음, zod만)
금지
- front/* ↛ back/*, back/* ↛ front/*, packages/* ↛ front|back
- 앱 ↛ @bozone/shared/incubating/*
- P2 이후 앱 ↛ @bozone/shared (루트 배럴)
```

### 4.3 back 레이어와 OOP 적용 범위

```
routes.ts    Fastify 플러그인 팩토리(형태 유지): zod · requireAccess/requireTenant/permit · DTO 매핑
   │
service.ts   유스케이스. 트랜잭션을 요청당 한 곳에서 연다:
             db.tenant(ctx, tx => ...).catch(mapPgError)   ← 오류 매핑은 여기(트랜잭션 경계)
   │ tx 전달
repo.ts      SQL 전담. tx를 첫 인자로 받는 모듈 함수(기본) 또는 (tx)=>XxxRepo 팩토리. PG 오류를 매핑하지 않는다
ports        Mailer · ObjectStore · KeyProvider (server-core)
adapters     SmtpMailer · LogMailer · S3ObjectStore · FsObjectStore · LocalKeyProvider (클래스)
container.ts 조립 루트(AuthDeps → AppContainer): config → 어댑터 → 서비스
```

**트랜잭션 규칙** (ARCHITECTURE.md 필수 항목, H1·H2)

| 규칙 | 근거 |
|---|---|
| 트랜잭션은 요청당 한 곳(서비스 메서드 하나)에서만 연다. 서비스는 다른 서비스를 tx 안에서 호출하지 않는다. 예외: 쓰기 없는 사전 검증 tx(예: publicSignSubmit 사전 검사, R03d)는 허용하되 baseline tx 표에 기록한다 | `withTenant`는 컨텍스트 중첩을 거부한다(tenant.ts:36-44). 다른 풀에서 열면 원자성이 깨진다 |
| 모듈 간 협력은 **tx를 인자로 받는 함수 인터페이스**로만 한다(예: `SignatureWriter.insertInPerson(tx, …)`) | claim-files ↔ sensitive(claim-files/routes.ts:254-277) |
| PG 오류는 **트랜잭션 경계**(`.catch(mapPgError)`)에서 매핑한다. repo 안에서는 매핑하지 않는다 | DEFERRABLE INITIALLY DEFERRED 트리거 오류는 COMMIT에서 난다(0003:201-202, 0008:30) |
| 사용 풀(app/crypto)은 서비스가 정하고, 모듈별 전후 표로 고정한다 | `bz_crypto` 경계(R9) |

**적용 대상**

| 적용한다 | 범위 |
|---|---|
| 서비스 클래스 | 분기·반복이 있는 모듈만: auth, signing, sensitive, claims, claim-files, files, tenants, members, devices, customer-records, customers |
| repo(함수 또는 팩토리) | SQL이 있는 모든 모듈. 클래스는 강제하지 않는다 |
| 서비스 단위 테스트(fake repo) | 분기 로직이 큰 auth·signing·claims·files만. 나머지는 PGlite 통합 테스트로 충분하다. 규칙 상당수가 RLS·트리거에 있어 fake로 검증할 수 없다 |
| 어댑터 클래스 | 포트 구현 전부 |
| `AppError`(Error 1단 상속) + `mapPgError` 표 | 기존 모든 오류 코드와 커밋 시점 오류 사례를 표 기반 테스트로 고정 |
| `AuditLog` + `RequestContext` 값 객체 | audit이 Fastify `req`를 직접 받지 않도록. `ip`는 R45가 검증한 값만 담는다 |

| 적용하지 않는다 | 근거 |
|---|---|
| 작은 모듈(insurers·health·consents)의 서비스 계층 | routes + repo로 충분하다. 서비스 계층은 의식(ceremony)일 뿐이다 |
| shared 순수 엔진, `auth/{jwt,totp,crypto}`, `withTenant`·마이그레이션 러너, Config·zod, outbox 핸들러 맵, RateLimitStore | 상태가 없거나 경계 책임이 명료하다. 단일 인스턴스 전제다 |
| 상속 계층, DI 컨테이너 라이브러리, 데코레이터 | 근거가 없다. 인터페이스와 생성자 주입만 쓴다 |

### 4.4 앱 내부 구조와 기능 추가 규약

목적은 기능을 추가할 때 "어디에 무엇을 두는가"를 고민하지 않게 하는 것이다. 이 절은 Master 초안을 바탕으로 했고, 현재 코드와 맞춰 다음을 조정했다.
- web에는 이미 `app/`·`pages/`·`features/`·`platform/`·`state/`가 있다. 바뀌는 것은 feature 내부 템플릿과 공개 면이다.
- api의 `plugins/`·`auth/`·`rate-limit.ts`는 `http/`로 모은다.
- 모듈 테스트는 `test/modules/<기능>/`로 옮긴다.

**back/api/src**

```
app.ts            Fastify 생성·전역 훅·모듈 등록(모듈마다 1줄)
server.ts         프로세스 진입점(설정 로드 → container → listen → 종료 처리)
container.ts      조립 루트: config → adapters → 모듈 서비스 생성
config.ts
core/             errors(AppError·mapPgError) · context(RequestContext) · audit(AuditLog) · db(DbRunner) · logging · keys
http/             공통 플러그인: auth(requireAccess) · tenant(requireTenant·permit·isMfaFresh) · rate-limit · error-handler · openapi
adapters/         mailer/{smtp,log} · object-store/{s3,fs} · key-provider/local
modules/<기능>/
  index.ts        유일한 공개 면: `<기능>Routes(container)` + 다른 모듈용 tx 인자 함수 타입·구현
  routes.ts       HTTP만: schemas 연결 · 인가 · service(또는 repo) 호출 · DTO 매핑
  schemas.ts      zod 요청·응답(OpenAPI 원천)
  service.ts      [분기 있는 모듈만] 유스케이스·tx 시작점·감사·engine 호출
  repo.ts         SQL만, tx 첫 인자, 오류 매핑 안 함
back/api/test/modules/<기능>/*.test.ts   (공용 하네스는 back/api/test/support/)
```

**back/jobs/src**: `cli.ts`(유일한 진입점, 명령 분기와 종료 코드) / `config.ts` / `tasks/<작업>.ts`(migrate·bootstrap·seed-import·audit-verify·outbox). task는 서로 import하지 않는다.

**front/web/src**

```
main.tsx
app/              routes.tsx(라우트 표) · AppLayout · 프로바이더(Redux·Toast) · 가드(RequireAuth 등)
pages/<X>Page.tsx 조합만: feature 공개 면 + @bozone/ui. fetch·도메인 계산 직접 수행 금지
features/<기능>/
  index.ts        유일한 공개 면(컴포넌트·훅·타입)
  api.ts          baseApi.injectEndpoints(또는 생성 엔드포인트의 enhanceEndpoints)로 tags·
                  keepUnusedDataFor를 지정하고 훅을 export. 타입은 codegen 생성물
  model/          이 feature 전용 순수 로직(폼 상태·화면용 변환). 중추 규칙은 engine으로(§4.5 승격 기준)
  components/     *.tsx + *.module.css
platform/
  api/baseApi.ts      createApi(빈 endpoints, tagTypes 목록)
  api/baseQuery.ts    fetchBaseQuery(credentials:'include', Bearer 주입) + reauth 래퍼
                      (401 → refresh 1회 → 재시도, 동시 refresh는 mutex로 1회만)
  api/generated.ts    @rtk-query/codegen-openapi 생성물(수정 금지, CI 일치 검사)
  keystore/           유일한 WebCrypto 진입점(CryptoKey는 store에 넣지 않음)
  env.ts
state/            slice만: sessionSlice(access 토큰은 메모리) 등 소수 전역 상태
  store.ts        configureStore: reducer = baseApi + slices, devTools: import.meta.env.DEV, 영속화 없음(R47: A4상 app이 아닌 state에 둔다)
features/sign/api.ts  예외: 공개 서명은 독립 fetch(credentials:'omit'), RTK Query 미사용
front/web/test/features/<기능>/
```

**모듈·feature 파일 템플릿**은 ARCHITECTURE.md에 넣는다. 작은 모듈(insurers·health·consents)은 `index.ts·routes.ts·schemas.ts·repo.ts`만 둔다. feature도 화면이 하나뿐이면 `model/`·`components/`를 생략하고 파일 하나로 둬도 된다. 디렉터리는 필요할 때 만든다.

**의존 규칙(lint 강제, R11)**

| # | 규칙 | 적용 범위 | 구현 |
|---|---|---|---|
| A1 | 모듈·feature 사이는 상대 모듈의 `index.ts`로만 import한다(내부 파일 직접 금지) | `back/api/src/modules/*`, `front/web/src/features/*` | 로컬 규칙 `tooling/eslint/rules/public-face.mjs`(importer와 target 경로로 소속 모듈 계산, 약 60줄). 기존 R9는 이 규칙의 특수 사례로 흡수 |
| A2 | `service.ts`가 있는 모듈에서는 `routes.ts`가 `repo.ts`를 import하지 않는다 | back modules | 같은 로컬 규칙 |
| A3 | `core/`·`http/`·`adapters/`는 `modules/`를 import하지 않는다. `container.ts`·`app.ts`만 modules를 안다 | back/api | `no-restricted-imports` 영역 규칙 |
| A4 | 방향은 `app → pages → features → platform·state`. 역방향 금지, features ↛ pages·app | front/web | 영역 규칙 |
| A5 | 순수 로직은 engine 공개 면으로만 꺼낸다: `@bozone/shared/engines/<이름>`(서브패스 한 단계까지만, 내부 파일 금지) | front·back 전체 | 영역 규칙 + regex |
| A6 | engine 규약(§4.5) 위반 금지: I/O 전역, `@bozone/*` import, 다른 engine 내부 import | `packages/shared/src/engines/**` | `no-restricted-globals`·`no-restricted-imports` |
| A7 | 모든 영역 glob이 실제 파일 1개 이상에 매치되는지 검사하고, 규칙마다 실제 경로 위반 fixture로 실패를 확인한다(H3) | `boundaries.test.mjs` | 테스트 |

**기능 추가 절차** (ARCHITECTURE.md §"새 기능", 순서 고정)

| 단계 | 할 일 | 산출 위치 | 테스트 |
|---|---|---|---|
| 0 | 중추 규칙·계산이 있으면 engine부터(새 engine은 `incubating/`에서 시작) | `packages/shared/src/{incubating,engines}/<이름>/` | engine 단위 테스트 |
| 1 | 계약: 코드값·권한·필드 ID 추가 | `packages/shared/src/contracts/` | 계약 테스트 |
| 2 | 스키마: 마이그레이션(전진만, expand → contract) | `back/db/migrations/` | db 테스트(격리·RLS 자동 수집) |
| 3 | back 모듈: schemas → repo → (service) → routes → index. `container.ts`·`app.ts`에 등록 | `back/api/src/modules/<기능>/` | `test/modules/<기능>/` PGlite 통합 |
| 4 | 계약 갱신: `openapi:write` → `@rtk-query/codegen-openapi`(엔드포인트·훅·타입 생성) | 스냅샷, `front/web/src/platform/api/generated.ts` | openapi.test, CI 생성물 검사 |
| 5 | front feature: api.ts(R47 전·생성물 없음: injectEndpoints, 생성물(generated.ts) 도입 후: enhanceEndpoints로 tags 지정·훅 export) → model → components → index. `app/routes.tsx`에 라우트, page에서 조합 | `front/web/src/features/<기능>/`, `pages/` | `test/features/<기능>/` |
| 6 | engine 승격: incubating → engines(리뷰 PASS 후 git mv) | shared | 앱 import lint 통과 |
| 7 | 실점검: UI면 web-tester | `test/web/` | - |

**J2와의 관계**: J2(오픈 먼저)를 골라도 **R11 이후 추가·수정되는 코드는 바로 이 규약을 따른다**. 기존 코드가 규약을 어기는 것은 lint 허용 목록(`tooling/eslint/legacy-allowlist.mjs`, 파일 단위)으로 일시 면제한다. 허용 목록은 P2(shared)·P3(back 모듈, front feature)에서 줄여 0으로 만든다. 새 파일은 허용 목록에 넣을 수 없다(테스트로 검사).

### 4.5 engine 계층

**정의**: engine은 제품의 중추 규칙·계산이다. 순수 함수와 zod만으로 구현하고, 어느 앱에서든 공개 면 하나로 꺼내 쓴다. 화면 표시 전용 변환이나 I/O 조합은 engine이 아니다(feature의 `model/` 또는 back의 service 소관).

**위치 규칙 (B4 기준)**

| 종류 | 위치 | import 경로 |
|---|---|---|
| 계약(값·타입·코드표, 로직 없음) | `packages/shared/src/contracts/` | `@bozone/shared/contracts` |
| engine(사용처와 무관하게 전부) | `packages/shared/src/engines/<이름>/index.ts` | `@bozone/shared/engines/<이름>` |
| 미연결·검토 미통과 engine 후보 | `packages/shared/src/incubating/<이름>/index.ts` | `@bozone/shared/incubating/<이름>`(앱 import 금지, test/poc만) |
| engine 사이 공용 헬퍼(비공개) | `packages/shared/src/lib/` | engine 내부에서만 import(exports에 없음) |
| I/O 포트·가짜 구현 | `back/server-core/src/{ports,fakes}/` | `@bozone/server-core` |
| 앱 한 곳 전용 순수 로직 | `front/web/src/features/<기능>/model/`, `back/api/src/modules/<기능>/service.ts` | 해당 모듈·feature 내부 |

front 전용이나 back 전용 engine 디렉터리는 두지 않는다. "지금 front만 쓴다"는 위치를 정하는 기준이 아니다. 실제로 어느 쪽 번들에 들어가는지는 import가 결정한다.

**현재 shared 모듈 분류** (inventory-shared-infra §1의 30개 모듈 기준)

| 분류 | 모듈 | 비고 |
|---|---|---|
| contracts | `roles.ts`, `codes.ts`, `schemas.ts`, `crypto-ports`(ENC_FIELD_TYPE_IDS·FieldCryptoPort), `claim-files`(첨부 상수) | 값·타입만 |
| engines(연결됨) | `templates`(청구 템플릿 DSL·검증·렌더 모델), `claims`(상태 전이·탭·재청구·라벨), `customers`(검증·중복·마스킹·관계), `consents`(동의 판정), `policies`(계약 검증·요약), `rbac`(roleCan·authorizeRole), `audit-chain`(해시 체인 검증), `seed`(시드 검증), `coverage-analysis`(보장분석) | `lib/date.ts`(R20b의 normalizeDate)를 공용으로 쓴다 |
| incubating(12개) | `claim-prefill`, `signing-links`, `retention`, `usage`, `silson`(실손 보상 계산, #15), `messaging`, `schedule`(#12), `consultations`, `insurer-portal`, `performance`, `binder`, `hira-disclosure` | 전부 engine 후보다. 앱에 처음 연결할 때 리뷰 차단 이슈가 0이어야 `engines/`로 승격한다. binder·hira-disclosure는 HTML·CSS 렌더를 포함한다. 승격 전에 렌더 부분이 engine 규약(I/O 없음)에 맞는지 판정하고, 맞지 않으면 front feature로 귀속한다 [추정] |
| server-core로 이동 | `ports/*`(mailer·object-store·key-provider·delivery), `fakes` | I/O 경계라 engine이 아니다 |
| engine 아님(현행 유지) | `packages/crypto-core` | WebCrypto(비동기 I/O 성격)와 `@hpke/*`에 의존한다. 별도 패키지 유지 |

**engine 규약** (ARCHITECTURE.md에 넣고 A5·A6으로 강제)

| 항목 | 규칙 |
|---|---|
| 순수성 | 입력값 → 출력값. 전역 I/O(`fetch`, `window`, `document`, `localStorage`, `indexedDB`, `process`, `crypto`, 파일·DB)를 쓰지 않는다. **현재 시각은 인자(`now`)로 받는다.** `Date.now()`·인자 없는 `new Date()`는 R11에서 warn으로 시작하고, 기존 위반 목록을 받아 P2에서 0으로 만든다(#17 `grantedAt > now`와 같은 부류의 결함을 막는다) |
| 의존 | `zod`, `@bozone/shared/contracts`, `../../lib/*`, 다른 engine의 공개 면(`../<다른 engine>` index만)만 허용. 순환 금지. 다른 `@bozone/*` 금지(R2 유지) |
| 공개 면 | `index.ts` 하나. 그 밖의 파일은 비공개. 공개 심볼마다 JSDoc 한 줄 |
| 상태·형태 | 클래스·싱글턴·모듈 수준 가변 상태를 두지 않는다(§4.3 OOP 비적용과 같다). 큰 정적 데이터(예: coverage master-sample)는 별도 파일로 두고 공개 면에서 지연 export한다 |
| 버전 | 워크스페이스 공유라 semver는 쓰지 않는다. 공개 면 파괴 변경은 소비처 전부를 같은 커밋에서 고치고, 커밋 메시지에 `BREAKING(engine/<이름>)`을 쓴다. 저장되는 형식을 다루는 engine(templates `schemaVersion`, audit-chain `hash_version`)은 형식 버전을 데이터에 넣고 구버전 읽기를 유지한다 |
| 테스트 | `packages/shared/test/engines/<이름>/`. 공개 함수마다 정상·경계·오류 사례를 둔다. 형식을 다루는 engine은 골든 벡터를 둔다. `pnpm --filter @bozone/shared test` 통과 |
| README | engine마다 `README.md`: 목적, 공개 API, 상태(engine/incubating), 알려진 한계, 소비처 |

**승격 기준** (feature·module 내부 로직 → engine): 다음 중 하나라도 맞으면 engine으로 옮긴다.
- ① 서버와 브라우저가 같은 결과를 내야 하는 규칙이다(검증·권한·상태 전이).
- ② 두 곳 이상의 feature·모듈·앱이 쓴다.
- ③ 제품의 중추 계산이다(보장분석·보상 계산·템플릿 렌더 모델).

그 밖의 화면 표시용 변환은 feature `model/`에 남긴다.

**B1(v0.2)과의 관계**: 계약과 로직을 나눈다는 B1의 의도는 `contracts`/`engines` 서브패스로 유지한다. 바뀌는 것은 "한쪽 전용 엔진을 앱 쪽 패키지로 이동"하는 부분뿐이다. 이 부분은 폐기한다(R21 변경).

## 5. 단계 계획

공통 규칙
- 모든 커밋은 AGENTS §6.1 검사를 통과한 뒤 main에 직접 push한다. 되돌릴 때는 `git revert`를 쓴다.
- 코드 TASK는 coder → debugger → code-reviewer → Master 커밋 순서다. ★는 반박 검토 대상이다.
- 공유 파일(루트 package.json, lockfile, pnpm-workspace.yaml, eslint·vitest 설정, CI, `packages/shared/src/index.ts`·package.json exports)을 건드리는 TASK는 직렬로 한다.
- 아래 Phase 번호는 내용 기준이다. 실행 순서는 (j)에 따른다. J2: P0 → P1 → P4 → P5 → P6(오픈) → P2 → P3.

### P0 준비 — 기준선·특성화 테스트·차단 이슈·동결 공지

| ID | 내용 | 파일 영역 | done_when | 담당(모델) | 의존 | 병렬 | 규모 |
|---|---|---|---|---|---|---|---|
| R01 | 작업 트리 정리(미커밋 3건 처리, refactor/·REFACTOR_*.md 커밋) | 해당 파일 | `git status --porcelain`이 비어 있다(env.md 제외) | Master | - | - | S |
| R02 | 기준선 기록: 검사·CI 결과, 테스트 수, OpenAPI 해시, 엔드포인트별 커버 표(상태·오류 코드·audit 행 단언 여부), 핸들러별 tx 개수·풀·순서 표, `pg-real.test.ts` 실행 조건 | `refactor/baseline.md` | 77개 operationId마다 커버 여부와 tx 표가 있다 | debugger(sonnet) | R01 | R03b와 병렬 | S |
| R02b | 특성화 테스트: R02에서 커버가 없거나 부족한 엔드포인트의 상태·오류 코드·audit 행·tx 원자성(실패 시 부분 기록 없음)을 기존 PGlite 하네스로 추가. 1차 대상은 오픈 경로 전부 | `apps/api/test/characterize/<기능>.test.ts`(P1 R10 이후에는 `back/api/test/modules/<기능>/characterize.test.ts`로 이동) | 77개 operationId 전부 성공 1건 + 대표 오류 1건 이상이 커버된다. 현재 코드에서 전부 통과한다 | debugger(sonnet) | R02 | 모듈별로 2개까지 병렬 | M~L |
| R03a | #17·#19 수정(담당은 (k)) | `packages/shared/src/{consents,rbac}/**`, `apps/api/src/modules/tenants/**`, `apps/web/src/features/org/**` | 재현 테스트가 수정 전 실패하고 수정 후 통과한다. code-reviewer(opus)가 해소를 판정한다 | (k)에 따름(#19 opus) | R01 | 협업자 통보 후 | M |
| R03b | #14·#16·#6·#9 재확인 | `review/R03b_recheck.md` | 4건마다 해소 여부와 근거(파일:줄) | code-reviewer(sonnet) | R01 | 병렬 | S |
| R03c | 미연결 모듈 결함 처리 방침(수정 또는 incubating 격리) | `refactor/defects.md` | 결함마다 경로와 오픈 조건이 있다 | Master | R03b | - | S |
| R04 | 동결 창 공지·합의(F1 1일, F2 2~3일). 창 전 협업자의 미push 작업 목록 수집, lockfile 충돌 시 재생성 절차(`pnpm install` 후 lockfile만 커밋) 공지 | `refactor/freeze.md` | 협업자 동의 기록과 미push 목록이 있다 | Master | - | 병렬 | S |
| R05 | 결정 기록(D-번호), D-012·N34·SPECS 개정안 | `plan/decisions.md`(architect), SPECS(Master) | 추천이 결정으로 바뀌었다 | architect(sonnet) | 사용자 답변 | - | S |

상태(2026-11-20): R01 진행 중. **R04 완료**(동결 창·작업 계획을 사용자가 협업자에게 전달. 미push 목록 수집은 동결 창 직전 확인 항목으로 남김, R10 착수 조건). **R05 완료**(D-037~D-041, N44~N51, D-015·D-012·N34 메모. SPECS 47·60행 개정안은 (e) 결정 후 Master). R03a는 협업자 통보 완료로 착수 가능. 상세 상태는 `plan/tasks.md` REFACTOR 절.

**P0 게이트**: R01~R05 완료, (j)(k)(a)(b) 결정, #17·#19 해소, R02b 통과, CI 초록.

### P1 구조 재배치 — 이동만 (동결 창 F1, 1일)

| ID | 내용 | 파일 영역 | done_when | 담당(모델) | 의존 | 병렬 | 규모 |
|---|---|---|---|---|---|---|---|
| R10 | **이동과 경계 lint 갱신을 한 커밋으로**(H3). `git mv`로 §4.1 이동. 함께 갱신: `pnpm-workspace.yaml`, 루트 vitest include, 루트·패키지 scripts(test 경로 인자·openapi:write), CI 경로, `tooling/seed-validate`, `eslint.config.mjs`(keystore 예외·globalIgnores), `.prettierignore`, `tooling/eslint/boundaries.mjs`(AREAS·glob, front↛back·back↛front·packages↛앱, 예약 이름 `front/admin`·`front/mobile`), **TASK-097 산출물(CI의 `node tooling/csp-check/check.mjs apps/web/dist apps/web/security-headers.json` 단계, `security-headers.json`을 읽는 `vite.config.ts`)의 경로**. R9는 경로만 갱신하고 구 식별자 규칙을 제거한다. 재정의(M2: `db.crypto` 접근을 sensitive와 조립 루트로 제한)는 R11b의 public-face 규칙에 흡수한다 | 이동 대상, 루트 설정, `tooling/eslint/**`, CI | ① 검사·CI 초록 ② **경계 테스트에 "각 AREA glob이 실제 파일 1개 이상에 매치" 검사**가 있고 통과 ③ 실제 경로의 위반 fixture(web에서 `crypto` 전역 사용, back에서 front import, sensitive 밖 `db.crypto`)가 lint 실패 ④ 이동 파일 유사도 95% 이상 ⑤ 테스트 수가 기준선과 같다 ⑥ `pnpm dev` 동작 ⑦ 새 경로로 `check.mjs front/web/dist front/web/security-headers.json`이 통과(TASK-097 보존) | coder(sonnet) | P0 | **단독** | 이동 L / 편집 M |
| R11a | `ARCHITECTURE.md` 작성: §4.3 트랜잭션 규칙, §4.4 트리·모듈/feature 템플릿·의존 규칙·기능 추가 절차, §4.5 engine 위치·규약·승격 기준. 템플릿은 실제 파일 골격(빈 모듈 1벌, 빈 feature 1벌, 빈 engine 1벌)으로 `tooling/templates/`에 둔다. feature 템플릿의 `api.ts`는 RTK Query `injectEndpoints` 형태로 쓴다(결정 (l)). R47 전까지는 기존 코드가 허용 목록으로 면제된다 | `ARCHITECTURE.md`, `tooling/templates/**` | 템플릿 3벌을 복사하면 lint·typecheck가 통과한다(R11b 테스트에서 확인) | architect(sonnet) | R10 | R11b와 병렬(파일 분리) | S |
| R11b | **앱 내부·engine 경계 lint**: §4.4 A1~A7. 로컬 규칙 `tooling/eslint/rules/public-face.mjs`(A1·A2, 기존 R9 흡수). 영역 규칙 A3·A4, engine 규칙 A6. A6의 대상은 P2 전까지 현재 경로(`packages/shared/src/{templates,claims,…}/**` 목록)로 두고 R21에서 `engines/**`로 바꾼다. A5(서브패스 강제)는 R23에서 켠다. 기존 위반은 `tooling/eslint/legacy-allowlist.mjs`(파일 단위)로 면제 | `tooling/eslint/**`, `eslint.config.mjs` | ① **모든 영역 glob 실매치 검사**(H3와 같은 방식) 통과 ② A1~A4·A6마다 실제 경로 위반 fixture가 lint 실패 ③ 허용 목록 항목 수가 파일 머리의 상한을 넘으면 테스트 실패(새 위반을 허용 목록에 추가할 수 없음) ④ R11a 템플릿 복사본 lint 통과 ⑤ 4개 검사 초록 | coder(sonnet), 검토 code-reviewer(sonnet) | R10 | 단독(eslint 설정, R13·R14와 순차) | M |
| R13 | SW denylist `/v1`, `front/web/README.md` 갱신 | `front/web/vite.config.ts`, README | `sw.js`에 `/v1` 패턴이 있다. web 테스트 통과 | coder(haiku) | R10 | R14와 병렬 | S |
| R14 | CI 잡 분리(verify-common·verify-front·verify-back·db-postgres), `branch-name` 제거. verify-front가 csp-check 단계(TASK-097)를 유지한다 | `.github/workflows/ci.yml`, `docs/infra/ci-policy.md` | 모든 잡이 초록이다. 고의 실패 커밋에서 해당 잡만 실패한다(확인 후 revert) | devops(sonnet) | R10 | 단독(CI) | S |

**P1 게이트**: 모든 잡 초록. ARCHITECTURE.md와 R11b lint가 main에 들어갔다. **이 시점부터 새로 쓰거나 고치는 코드는 J1·J2 어느 쪽이든 §4.4·§4.5 규약을 따른다.** P4~P6의 새 코드(adapters, jobs `cli.ts`·`tasks/`, bootstrap)도 포함된다. 기존 코드는 허용 목록으로 면제하고 P2·P3에서 옮긴다. Master가 AGENTS.md §6.1 공유 파일 목록을 갱신하고, 협업자 폴더의 AGENTS/CLAUDE.md 경로를 갱신하거나 요청한다(L3). F1 해제 공지 후 협업자 push 1회 확인.

### P2 shared 경계 정리 (동결 창 F2, 2~3일. J2에서는 오픈 후)

| ID | 내용 | 파일 영역 | done_when | 담당(모델) | 의존 | 창 | 규모 |
|---|---|---|---|---|---|---|---|
| R20 | I/O 포트(`ports/*`)와 `fakes`만 `back/server-core`로 옮긴다. audit-chain·seed는 engine이라 shared에 남는다(B4) | `packages/shared/src/{ports,fakes}/**`, shared exports(`./fakes` 제거), `back/server-core/**`, back import | front에서 `@bozone/server-core` import 시 lint 실패. shared에 포트 심볼 0건. 검사 초록 | coder(sonnet) | P1 | 창 안, 단독 | S |
| R20b | coverage-analysis/dates.ts의 공용 함수(`normalizeDate` 등)를 `packages/shared/src/lib/date.ts`로 추출(M1) | `packages/shared/src/{lib,coverage-analysis,customers,schedule}/**` | customers·schedule가 coverage-analysis를 import하지 않는다(grep 0) | coder(sonnet) | R20 | 창 안, 단독 | S |
| R21 | **shared 내부 재배치(§4.5 분류표)**: `git mv`로 `contracts/`·`engines/<이름>/`·`incubating/<이름>/` 이동. exports를 `./contracts`·`./engines/*`·`./incubating/*` 와일드카드로 바꾼다. 루트 배럴은 contracts + engines만 re-export하는 호환용으로 남긴다(incubating 제외 = M10). 테스트를 `test/engines/<이름>/`으로 이동하고 engine마다 README 상태 표기. R11b의 A6 대상을 `engines/**`로 전환 | `packages/shared/**`, `tooling/eslint/**`(A6 glob만) | ① 이동 파일 유사도 95% 이상, 로직 diff 0 ② 앱 코드 수정 0(루트 배럴 호환) ③ incubating 심볼을 루트에서 import하면 typecheck 실패 ④ A6 glob 실매치 ⑤ shared 테스트 수가 이동 전과 같다 | coder(sonnet) | R20b | 창 안, 단독 | 이동 L / 편집 S |
| R23 | 서브패스 전환: 앱 import를 `@bozone/shared/{contracts,engines/<이름>}`로 일괄 변환(codemod), 루트 배럴 삭제, A5(engine 공개 면 서브패스 강제)·루트 import 금지 켜기, shared 관련 허용 목록 항목 0 | front·back의 import 줄, `packages/shared/src/index.ts`(삭제), package.json exports, `tooling/eslint/**` | 앱에서 `@bozone/shared` 루트·incubating·engine 내부 파일 import가 lint 실패. 허용 목록의 shared 항목 0. web build·api 테스트 초록 | coder(sonnet) | R21 | 창 밖(협업자 사전 통보, 공유 파일 index.ts) | M |
| R24 | test/poc import 갱신(서브패스·incubating) 또는 보관 표시 | `test/poc/**` | 각 폴더 README에 상태가 있다. 활성 PoC 명령이 통과한다 | coder(haiku) | R23 | 창 밖 | S |

**P2 게이트**: shared는 contracts·engines·incubating 서브패스만 노출하고 루트 배럴이 없다. 앱이 incubating을 import한 곳이 0이다. 엔진을 추가할 때 index.ts를 고칠 필요가 없다(R11a의 engine 템플릿으로 검증). F2 해제.

### P3 back 레이어링 + front feature 정리 (J2에서는 오픈 후)

모듈 공통 done_when
- ⓐ 모듈 엔드포인트 전부가 기존 테스트 또는 R02b로 커버되고 통과한다.
- ⓑ OpenAPI diff 0.
- ⓒ `routes.ts`에 `sql\`` 0건.
- ⓓ 핸들러별 tx 개수·풀·순서가 R02 표와 같다(H2).
- ⓔ 단언문 변경 0.
- ⓕ 해당 모듈이 §4.4 템플릿을 따르고(`index.ts` 공개 면, `schemas.ts` 분리), 허용 목록 항목이 0이며, 테스트가 `test/modules/<기능>/`에 있다.

v0.1의 "routes 60% 이하"와 "전 모듈 fake 단위 테스트"는 삭제했다(M5).

| ID | 내용 | 파일 영역 | 추가 done_when | 담당(모델) | 의존 | 병렬 | 규모 |
|---|---|---|---|---|---|---|---|
| R30★ | 공통 기반: §4.4 트리로 정리(`plugins/`·`auth/`·`rate-limit.ts` → `http/`, `audit.ts`·`errors.ts`·`db.ts`·`logging.ts`·`keys.ts` → `core/`). `AppError`·`mapPgError`(트랜잭션 경계 적용), `RequestContext`, `AuditLog`, `AuthDeps` → `AppContainer`, test/support.ts 하네스 1회 수정(M3) | `back/api/src/{core,http,adapters,app.ts,server.ts,container.ts}/**`, `back/api/test/support/**` | 매핑 표 테스트에 기존 오류 코드 전부와 **COMMIT 시점 DEFERRED 오류**('not wrapped' 등) 사례가 있다. 하네스 외 테스트 diff 0. core·http·adapters의 허용 목록 항목 0 | coder(opus), 검토 opus | P2 | 단독 | M |
| R31 | **파일럿 = 규약 검증 + 체크리스트 확정**: customers(service 있는 모듈)와 insurers(작은 모듈)를 §4.4 템플릿대로 바꾼다. 그 과정에서 ① 템플릿·의존 규칙(A1~A3)이 실제 코드에서 위반을 잡는지 ② 기능 추가 절차 3~4단계가 그대로 통하는지 확인하고, 마찰을 기록해 ARCHITECTURE.md·R11b 규칙·템플릿을 고친다 | `modules/{customers,insurers}/**`, `ARCHITECTURE.md`, `tooling/templates/**`, `tooling/eslint/**`(규칙 수정 시) | 공통 ⓐ~ⓕ. 규약 변경 목록과 이유가 ARCHITECTURE.md 변경 이력에 있다. 후속 모듈용 체크리스트(10항목 이내)가 있다. code-reviewer(opus)가 패턴을 승인한다 | coder(sonnet), 검토 opus | R30 | 단독 | M |
| R32 | customer-records, consents(routes + repo) | 각 모듈 | 공통 | coder(sonnet) | R31 | R33과 병렬 | M |
| R33 | tenants, members, devices | 각 모듈 | 공통 | coder(sonnet) | R31 | R32와 병렬 | M |
| R34 | claims | `modules/claims/**` | 서비스 fake 테스트(상태 전이·잠금) | coder(sonnet) | R32 | R35와 병렬 | M |
| R35★ | files, claim-files. sensitive와의 협력은 `SignatureWriter.insertInPerson(tx, …)`(tx 인자) | `modules/{files,claim-files}/**`, sensitive의 해당 함수 시그니처만 | R9 lint 초록. 대면 서명 핸들러의 tx가 1개(app 풀)로 유지된다(전후 표) | coder(opus) | R31 | R34와 병렬 | M |
| R36★ | sensitive, signing | 각 모듈 | `db.crypto` 사용이 sensitive뿐. 공개 경로 IP 제한 테스트 통과 | coder(opus) → 반박(opus) | R35 | 단독 | M |
| R37★ | auth | `modules/auth/**`, `auth/**` | 쿠키 문자열 단언(auth.test.ts:57) 통과. refresh 재사용 거부 fake 테스트 | coder(opus) → 반박(opus) | R36 | 단독 | M |
| R47★ | **front 데이터 계층 기반(결정 (c)+(l))**: `@reduxjs/toolkit`·`react-redux`·`@rtk-query/codegen-openapi` 설치. `state/store.ts`(A4상 app 아님), `platform/api/{baseApi,baseQuery,generated}.ts`, codegen 설정과 CI 생성물 일치 검사, `state/sessionSlice.ts`. 전환 기간용 `state/session.ts` 호환 훅(기존 zustand 셀렉터와 같은 시그니처)으로 18개 사용 파일은 이 TASK에서 건드리지 않는다. 기존 `createApiClient`의 401 → refresh → 1회 재시도 동작을 reauth baseQuery로 옮긴다 | `front/web/src/{app/providers*,platform/api/**,state/**}`, `front/web/package.json`(lockfile 단독), CI(생성물 검사 1단계) | ① 동시 401 N건에서 refresh 호출이 1회다(테스트) ② refresh 실패 시 세션이 clear된다 ③ store 상태에 access 토큰 외 비밀이 없고 영속화 코드·의존성이 0이다(grep `redux-persist`·`localStorage`) ④ **운영 빌드 산출물에 DevTools 연결 코드가 없다**(`__REDUX_DEVTOOLS_EXTENSION__` grep 0, 또는 store 테스트에서 `devTools=false`) ⑤ 스냅샷과 생성물이 다르면 CI 실패 ⑥ 기존 web 테스트 단언 변경 0 | coder(opus: reauth·토큰), 검토 code-reviewer(opus) | R11b, R23, (c) | 단독(lockfile·CI) | M |
| R39a | front feature 정리 1 + RTK 이전: customers, claims. §4.4 템플릿(`index.ts`·`api.ts`·`model/`·`components/`)으로 바꾼다. `useQuery`를 생성·주입 훅으로, `invalidateQueries`·`setQueryData`를 tags·`updateQueryData`로 교체한다. 수기 타입을 생성 타입으로 교체하고 세션 접근을 slice 셀렉터로 바꾼다. page는 조합만 하게 한다. 민감 응답 엔드포인트는 `keepUnusedDataFor: 0` | `front/web/src/{features/{customers,claims},pages/{Customer*,Claim*}}/**`, `front/web/test/features/**` | web 테스트 단언 변경 0, build 성공. 해당 파일에서 `@tanstack/react-query`·`zustand` import 0, 허용 목록 0. 민감 엔드포인트 캐시 0 설정 테스트. web-tester 고객·청구 흐름 스모크 통과 | coder(sonnet), web-tester(sonnet) | R47 | back Wave와 병렬, R39b와 병렬(파일 분리) | M |
| R39b | front feature 정리 2 + RTK 이전: auth, security, org, coverage-analysis, 나머지 page·AppLayout. sign은 구조만 정리하고 독립 fetch(`credentials:'omit'`)를 유지한다 | 해당 feature·page, `app/AppLayout.tsx` | 위와 같음. `/sign` 요청이 쿠키 없이 나가고 reauth를 타지 않는다(테스트) | coder(sonnet) | R47 | R39a와 병렬 | M |
| R71 | 정리: `@tanstack/react-query`·`zustand` 의존성 제거, `queryClient.ts`와 session 호환 훅 삭제, D-015 문구(`gcTime: 0` → `keepUnusedDataFor: 0`)에 맞춰 ARCHITECTURE.md 갱신 | `front/web/package.json`(lockfile), `front/web/src/{app/queryClient.ts,state/session.ts}` | 저장소 전체에서 두 패키지 import 0(grep), lockfile에서 제거. R47 ③④ 재확인. web-tester R54 흐름 재통과 | coder(sonnet) | R39a, R39b | 단독(lockfile) | S |
| R38 | 종합 검수(back 레이어링 + front 구조 + 허용 목록 전체 0) | `review/R38_layering.md` | PASS/FAIL과 근거. `legacy-allowlist.mjs`가 비어 있고 삭제됐다 | code-reviewer(opus) | R37, R71 | - | - |

front 트랙 순서는 R47(기반, P3 착수 시 back R30과 병렬) → R39a ∥ R39b → R71이다. R47은 원래 P4에 있던 "계약 타입 생성"을 RTK 기반과 합친 것이다. 수기 타입 교체·Query 이전·템플릿 정리가 모두 `features/*/api.ts`와 page를 건드리므로 같은 파일을 한 번만 고치려고 R39에 묶었다. J2에서는 front 트랙 전체가 오픈 뒤로 간다. 오픈 전에는 TanStack Query·zustand가 그대로 남고, R11 규약의 feature 템플릿(RTK)은 오픈 전에 새로 만드는 feature에만 적용한다. 단 오픈 전 새 feature가 생기면 R47을 먼저 당겨야 한다.

### 5.1 재작성 대상 목록

"고쳐 쓰기"가 아니라 구조를 새로 짜서 다시 써야 하는 대상이다. 줄 수는 [사실](인벤토리·Master 측정), 재작성 비율·토큰은 [추정]이다.

| 대상 | 위치 | 규모(파일·줄) | 이유 | 담당 TASK | 토큰 [추정] |
|---|---|---|---|---|---|
| api 기반 계층 | `app.ts`, `plugins/*`, `auth/config.ts`(AuthDeps), `errors.ts`, `audit.ts`, `db.ts` → `core/`·`http/`·`container.ts` | 약 8파일, 약 350줄 [사실: plugins 81 + audit 50 + errors 71 + db 41 + config 30 + app] | 의존 묶음(AuthDeps) 해체, 오류 매핑을 트랜잭션 경계로, 감사의 HTTP 의존 제거 | R30 | 10만~14만 |
| auth 모듈 | `modules/auth` | 527줄 [사실] | 클로저 `startSession`·`checkTotp`를 서비스로, SQL을 repo로, refresh 회전 로직 분리 | R37 | 9만~12만 |
| sensitive + signing | `modules/{sensitive,signing}` | 496 + 351줄 [사실] | `bz_crypto` 경계, 중복 문지기(dev·MFA), 공개 경로 IP 제한·토큰 로직을 서비스로 | R36 | 10만~14만 |
| claims | `modules/claims` | 481줄 [사실] | 파일 내부 헬퍼(`loadClaim`·`latestTemplate`·`checkValues`)를 repo·서비스로, 상태 전이·잠금 분리 | R34 | 6만~9만 |
| claim-files + files | `modules/{claim-files,files}` | 282 + 188줄 [사실] | 교차 tx(`insertInPersonSignature`)를 tx 인자 인터페이스로 | R35 | 6만~9만 |
| customer-records + consents | `modules/{customer-records,consents}` | 405 + 228줄 [사실] | 관계·계약·동의 SQL을 repo로. consents는 routes + repo만 | R32 | 5만~7만 |
| tenants + members + devices | `modules/{tenants,members,devices}` | 336 + 275 + 231줄 [사실] | 초대·역할·지원 접근·기기 선택을 서비스로 | R33 | 6만~9만 |
| customers + insurers(파일럿) | `modules/{customers,insurers}` | 329 + 62줄 [사실] | 규약 검증 | R31 | 6만~8만 |
| front 상태관리(R2) | TanStack 10파일·zustand 사용 18파일, `state/session.ts` 31줄, `platform/api/client.ts`(401 재시도) | 약 25파일 [사실: 파일 수], 줄 수 [미확인] | 라이브러리 교체. 수동 무효화 13곳·setQueryData 4곳을 tags·updateQueryData로, 재시도 로직을 baseQuery로 | R47, R39a·b, R71 | 18만~28만(R39 구조 정리와 묶은 증분 포함) |
| 수기 API 타입 → 생성 타입 | `features/{claims,customers,org,sign}/api.ts`, `platform/api/auth.ts` | 5파일 [사실: 파일], 줄 수 [미확인] | 서버 스키마와 자동 동기화. 응답 타입 76개 | R47(생성), R39a·b(교체) | 위 행에 포함 |
| front page·feature 구조 | `pages/*` 16개, `features/*` 9개 | 약 40파일 [사실: 파일] | page의 직접 호출·계산을 feature로, 공개 면 도입 | R39a·b | 위 행에 포함 |
| jobs CLI(새로 작성) | `back/jobs/src/{cli,config}.ts`, `tasks/bootstrap.ts` | 새 파일 3~4개, 약 300~450줄 [추정] | 운영 실행 경로가 없다. 명령별 접속 역할과 종료 코드 | R44, R48 | 8만~11만 |
| 경계 lint | `tooling/eslint/boundaries.mjs`(95줄 [사실]) + 새 `rules/public-face.mjs` | 약 200줄 [추정] | 영역 재정의, 앱 내부·engine 규칙, R9 흡수 | R10, R11b | 6만~9만 |
| api config | `config.ts` | 줄 수 [미확인] | 비밀 파일 주입, 메일·저장소 선택, trustProxy CIDR. 부분 재작성 | R42·R43·R45 | P4 내 포함 |
| CI | `.github/workflows/ci.yml` | 1파일 [사실] | 단일 verify 잡을 영역별 잡으로 | R14, R53 | 3만~4만 |
| incubating: schedule | `shared/src/schedule` | 약 650줄 [사실] | #12 `AGE_RE` 파싱 오류. 납입·만기 문법을 다시 정의해야 해 파서 재작성 [추정] | 승격 TASK(오픈 범위 밖) | 5만~8만 |
| incubating: silson | `shared/src/silson` | 약 340줄 [사실] | #15 `?? true` 과대 안내·반올림. 보상 계산 규칙을 다시 정의 [추정] | 승격 TASK | 4만~6만 |
| incubating: retention | `shared/src/retention` | 약 170줄 [사실] | #25 legal hold 없음 + N41 법률 검토 대기. 규칙 모델 재설계 [추정] | N41 결정 후 승격 TASK | 3만~5만 |
| incubating: signing-links | `shared/src/signing-links` | 약 420줄 [사실] | api `signing`이 자체 구현을 쓴다. 승격하려면 둘 중 하나로 통합해야 한다 [추정] | 승격 TASK(R36 뒤) | 4만~6만 |
| incubating: binder | `shared/src/binder` | 약 2,300줄 [사실] | HTML·CSS 렌더가 engine 규약(I/O 없음)과 맞는지 미판정. 맞지 않으면 front feature로 재작성. #6 상태 미확인 | 승격 TASK, R03b | 판정 후 |
| incubating: messaging, insurer-portal | `shared/src/{messaging,insurer-portal}` | 약 490 + 570줄 [사실] | #14·#9 상태 미확인. R03b 결과에 따라 재작성 여부가 갈린다 | R03b → 승격 TASK | 판정 후 |

incubating의 나머지(claim-prefill·usage·consultations·performance·hira-disclosure)는 차단 이슈가 알려진 것이 없어 승격 시 수정 수준으로 본다 [추정]. incubating 재작성은 오픈 범위 밖이라 §11 합계에 넣지 않는다(약 16만~25만 + 판정 대기 3건).

### P4 런타임·운영 어댑터 (J2: P1 직후)

| ID | 내용 | 파일 영역 | done_when | 담당(모델) | 의존 | 병렬 | 규모 |
|---|---|---|---|---|---|---|---|
| R40 | tsup 빌드: api `dist/server.js`, jobs `dist/cli.js`, `start`. `MIGRATIONS_DIR`·`BZ_DATA_DIR` 주입 | `back/{api,jobs,db}/package.json`, `tsup.config.ts`, `back/db/src/paths.ts` | 번들 실행으로 `/v1/health` 200. **직접 실행 판정(`import.meta.url`↔argv)이 번들에서 동작**한다. pglite 정적 포함 0 | coder(sonnet) | P1(J2) / P3(J1) | 단독(lockfile) | S |
| R41 | `S3ObjectStore` + MinIO 테스트, `BZ_OBJECT_STORE` | `back/api/src/adapters/**`, server.ts 조립 | 업로드 → exists → 다운로드 길이·sha256 일치 | coder(sonnet) | R40 | R42·R44와 병렬(config.ts 순차) | S |
| R42 | `SmtpMailer`·`LogMailer`, 운영 모드 허용 | adapters, config.ts | mailpit에서 재설정·초대 메일 수신 | coder(sonnet) | R40 | 위와 같음 | S |
| R43★ | 비밀 파일 주입 `BZ_*_FILE` | api·jobs config | 파일과 env 동시 지정 거부. log-leak 테스트에 파일 사례 | coder(sonnet), 검토 opus | R42 | 단독 | S |
| R44 | jobs CLI: `migrate`, `bootstrap`(R48), `seed:import --dir`, `audit:verify`, `outbox:dispatch --loop`. 명령별 접속 역할(M6): migrate·bootstrap·seed는 마이그레이터 LOGIN 역할(IN ROLE bz_owner, `BZ_DB_URL_MIGRATOR`), audit·outbox는 bz_jobs(`BZ_DB_URL_JOBS`). 비밀 2개 분리. 기존 `outbox.ts`·`audit-verify.ts`·`seed-import.ts`를 `src/tasks/`로 옮긴다(§4.4) | `back/jobs/src/{cli,config}.ts`, `back/jobs/src/tasks/**` | **빈 DB에서** migrate → bootstrap → seed:import 2회(멱등) → audit:verify 0 종료. 변조 시 비0. 실 PG(db-postgres 잡)에서 실행 | coder(sonnet) | R40 | 병렬 | M |
| R45★ | 클라이언트 IP 신뢰 경계(H4): Fastify `trustProxy`를 **고정 내부 CIDR**(compose subnet의 web 컨테이너 대역)로 설정. nginx는 `set_real_ip_from <edge 대역>`, `proxy_set_header X-Forwarded-For $remote_addr`(append 아님, 덮어쓰기). edge만 포트 게시. 소비처 전부 점검: rate-limit, audit.ts:48, auth 세션·재설정(:108·363), 대면 서명(:274). 그 밖에 HOST 문서화, liveness/readiness 분리, CORS 미허용 테스트 | `back/api/src/{app,config}.ts`, health, `front/nginx/default.conf`(R51과 순차) | 비신뢰 출처의 위조 XFF가 **audit·session·signature·rate-limit 네 곳 모두에서 무시**되는 테스트. 신뢰 대역에서 온 XFF는 반영된다. 외부 Origin preflight 허용 0 | coder(opus) → 반박(opus) | R43 | 단독 | S |
| R46 | outbox 생산자 판정(0이면 worker 비활성) | `refactor/outbox-status.md` | 생산자 목록 또는 "없음"과 근거 | debugger(sonnet) | - | 병렬 | S |
| R48★ | 운영 기준 데이터 부트스트랩(H5): ① `ref.kms_key_version`(TOTP 키 버전) 행을 `bootstrap` 명령(값은 `BZ_TOTP_KMS_VERSION`)으로 멱등 생성. server.ts:29-31의 개발 INSERT와 같은 출처로 통일 ② 운영 보험사·양식 데이터(`data/insurers/*.json`, 필요 시 `claim-forms/**`)의 작성 주체·출처 결정과 `validateSeedFiles` 통과 ③ 빈 DB부터의 E2E | `back/jobs/src/bootstrap.ts`, `data/insurers/**`(작성은 researcher/협업자), `test/e2e/bootstrap/**` | 빈 PG → migrate → bootstrap → seed:import 후 TOTP 등록 성공, 청구 대상 보험사 1개 이상 지정 성공(실 PG) | coder(sonnet), 데이터 researcher(sonnet), 검토 opus | R44 | - | M |

**P4 게이트**: 빌드 산출물로 실행된다. 빈 DB부터 부트스트랩 E2E 통과. R45 반박 검토 PASS.

### P5 컨테이너화

| ID | 내용 | 파일 영역 | done_when | 담당(모델) | 의존 | 병렬 | 규모 |
|---|---|---|---|---|---|---|---|
| R50 | `back/Dockerfile` | `back/Dockerfile`, `.dockerignore` | target api·jobs 빌드. 비루트. argon2 로드. 300MB 이하 [목표] | devops(sonnet) | P4 | R51과 병렬 | S |
| R51 | `front/Dockerfile` + nginx 설정. **보안 헤더는 TASK-097의 단일 원천 `front/web/security-headers.json`에서 `security-headers.conf`를 생성**하고(`{API_ORIGIN}`은 같은 출처라 빈 값), 수기 사본을 두지 않는다 | `front/Dockerfile`, `front/nginx/**`, `tooling/csp-check/**`(conf 일치 검사 추가) | SPA 딥링크, `/v1` 프록시, sw.js no-cache, XFF 덮어쓰기. **생성된 conf의 헤더가 json과 일치**하고 csp-check가 통과한다(`style-src 'self'`, `unsafe-*` 0). 응답 헤더 실측에서 CSP·HSTS(prod)·nosniff 확인 | devops(sonnet) | P4, R45 | R50과 병렬 | S |
| R52 | `infra/compose/compose.yml`(로컬) + `compose.prod.yml` + `.env.example`, **고정 subnet** | `infra/compose/**` | 빈 호스트 PG에서 `up` → migrate·bootstrap 완료 → api healthy → 로그인 | devops(sonnet) | R50, R51 | 단독 | S |
| R53 | CI 이미지 빌드 잡 | CI | main push에서 초록 | devops(sonnet) | R52 | 단독 | S |
| R54 | compose 실점검: 가입 → TOTP → 고객(민감) → 청구(보험사 지정) → 첨부 → 대면·비대면 서명 | `test/web/compose/**` | 흐름별 통과, 콘솔·CSP 오류 0 | web-tester(sonnet) | R52 | - | - |
| R55 | **홈 서버 호스트 준비**(N51): PG17 호스트 설치(apt/systemd), 0000(역할·확장)을 슈퍼유저로 1회 적용 → 마이그레이터 LOGIN 역할(IN ROLE bz_owner) 생성(D-029), 앱 역할, listen·pg_hba(고정 subnet만), VPN(Tailscale 또는 WireGuard)으로 협업자만 접근, TLS, 방화벽(외부 포트 공개 0), 비밀을 서버 로컬 0400 파일로 배치, 합성 데이터 정책, 백업(`pg_dump` + 역할 덤프) | `infra/runbooks/staging-host.md`, `infra/staging/**` | ① 협업자 기기에서 VPN + HTTPS 접속, 보안 컨텍스트(`crypto.subtle`·`__Host-rt`) 동작 ② 공용 인터넷에서 포트 스캔 시 열린 포트 0, PG 외부 접속 불가 ③ 비밀이 저장소·이미지에 0건 ④ 합성 데이터 정책 문서화 ⑤ 백업 → 복구 1회 기록 | devops(sonnet) | **N51 결정** | 단독(호스트 작업). R10~R14와 파일 분리 | S~M |
| R56 | **홈 서버 스테이징 배포·절차·스모크**: `compose.staging.yml`(포트는 loopback 또는 VPN 인터페이스에만 게시), 이미지 sha 배포 절차(수동 기록 → R61 입력), 스모크 E2E = R54 재실행, R57 폐기 | `infra/compose/compose.staging.yml`, `infra/runbooks/staging-deploy.md`, `test/web/staging/**` | R54 흐름 통과, 콘솔·CSP 오류 0. **R45의 위조 XFF 테스트를 스테이징 토폴로지(VPN·TLS 종단 경유)에서 재실행해 통과**(trustProxy CIDR이 prod와 다를 수 있음). 배포 → 직전 sha 롤백 → 재배포 1회 기록. pm2 프로세스·설정 폐기 확인 | devops·web-tester(sonnet) | R52, R54, R55 | 단독 | S |
| R57 | (선택) **임시 pm2 공유 환경**: P5 이미지 전에 협업자 공유가 필요할 때만. api는 tsx(R40 이후면 번들도 가능), web은 정적 빌드 + `/v1` 같은 출처 프록시. R56에서 폐기 | `infra/staging/pm2/**` | VPN + HTTPS에서 협업자가 로그인·고객 등록까지 한다. 비밀은 서버 로컬 파일, 합성 데이터만. 폐기 절차가 runbook에 있다 | devops(sonnet) | R44, R48, R55 | R50~R53과 병렬 | S |

**P5 게이트**: R54 통과. N51이 B(compose)로 결정되면 R56(스테이징에서 R54 재통과·XFF 재검증)까지. 스테이징은 J2에서 오픈 전 검증의 무대이므로 R60 이전에 R56이 끝난다.

**홈 서버 스테이징 사양(N51, D-050으로 확정)**

| 항목 | 내용 |
|---|---|
| 형태 | 최종 Docker compose(운영 (e)=E1과 같은 형태). PG17은 호스트 베어메탈(DBMS는 컨테이너 밖). 임시로 pm2 + tsx + web 정적 빌드(R57, P5에서 폐기). 베어메탈 systemd 직접 실행은 운영과 달라 비추천 |
| 접근 | 외부 직접 공개 금지. VPN(Tailscale 또는 WireGuard)으로 협업자만 접근. Tailscale이면 `tailscale cert`/`serve`로 HTTPS 인증서도 해결 [확인필요]. TLS 종단이 prod(Caddy)와 달라 trustProxy 대역을 별도 검증한다(R56) |
| HTTPS 필수 이유 | `__Host-rt` 쿠키(Secure)와 WebCrypto `crypto.subtle`은 보안 컨텍스트(https 또는 localhost)에서만 동작한다 |
| 데이터 | 합성 데이터만. 실제 고객 개인정보 금지. 스테이징 도메인의 RP ID는 폐기 전제(D-012·N21과 같은 취지) |
| 비밀 | 서버 로컬 파일(0400, 저장소·이미지 밖). 운영 비밀과 공유하지 않는다 |
| 포트 | Docker 포트 게시는 ufw를 우회한다. 게시는 loopback 또는 VPN 인터페이스 IP로 한정하고 외부 포트 스캔으로 확인한다 |
| 백업 | `pg_dump` 일 1회 + 역할 덤프, 복구 1회 확인(R55). 운영 백업(R62)과 별개다 |
| 헤더 | `front/web/security-headers.json`에서 생성한 같은 헤더(TASK-097). HSTS max-age는 스테이징에서 짧게 덮어쓸지 R51에서 판정 |
| 용도 | 협업자와 공유하는 통합·E2E 테스트. R54 흐름, R61 배포 → 롤백 → 재배포 연습, R45 XFF 재검증 |

컨테이너 사양(내용은 TASK에서 작성)

| 대상 | 사양 |
|---|---|
| back 이미지 | `deps`(pnpm fetch) → `build`(tsup) → `prod-deps`(`pnpm deploy --prod`: dependencies 전체 설치, 런타임 필수 external은 `pg`, `@node-rs/argon2`. 슬림화는 R50 판정) → `runtime`(node:22-bookworm-slim. alpine 가능 여부는 R50에서 판정). 비루트, `HOST=0.0.0.0`, migrations·`data/` 복사, 읽기 전용 FS + `/tmp` tmpfs. target `api`·`jobs` |
| web 이미지 | vite build → `nginx-unprivileged`. `try_files $uri /index.html`, `/v1/` 프록시(`client_max_body_size 21m`, XFF 덮어쓰기). 해시 자산 immutable, sw·manifest·index no-cache. 보안 헤더(CSP 포함)는 **`front/web/security-headers.json`(TASK-097 단일 원천)에서 생성**한다. v0.4까지 여기에 적었던 수기 CSP(`style-src 'self' 'unsafe-inline'` 등)는 원천과 달라 폐기했다. 원천의 CSP는 `default-src 'none'`에서 필요한 항목만 `'self'`로 열고 `unsafe-*`가 없다 |
| TLS 엣지 | prod에만 Caddy(자동 인증서). 포트를 게시하는 유일한 서비스 |
| compose 서비스 | `migrate`(one-shot, migrator 비밀) → `bootstrap`(one-shot) → `api` / `web` / `edge`(prod) / `jobs-cron`(`audit:verify` 일 1회, bz_jobs 비밀) / `outbox`(R46에 따라 비활성) / 로컬 `minio`·`mailpit`. `seed:import`는 `compose run --rm`으로 수동 |
| 비밀 | compose `secrets:`(0400) → `BZ_*_FILE`. 앱·crypto·jobs·migrator URL을 분리한다 |
| 네트워크 | 고정 subnet. api·jobs → 호스트 PG(`host-gateway`). PG listen은 127.0.0.1과 브리지 게이트웨이, pg_hba는 고정 subnet만 |

### P6 운영 환경·배포·오픈

| ID | 내용 | 파일 영역 | done_when | 담당(모델) | 의존 | 병렬 | 규모 |
|---|---|---|---|---|---|---|---|
| R60 | 호스트 구축 runbook: Lightsail 방화벽(80·443) 1차, PG17 설치, **최초 1회 슈퍼유저로 역할 6개(`bz_migrator` LOGIN, IN ROLE bz_owner 포함)와 DB·`public` `CREATE` 권한만 준비 → 0000부터 모두 `bz_migrator`가 적용**(방식 A, `back/jobs/README.md`, D-029. R44-S6 개정). 앱 역할 비밀번호, listen·pg_hba, docker, 도메인·DNS. **메일: SES 샌드박스 해제, SPF·DKIM·DMARC, 발신 도메인, 실수신 확인**(M9) | `infra/runbooks/host-setup.md` | 새 인스턴스에서 문서만으로 R54가 재현된다. 외부 메일함에서 재설정 메일 수신 | devops(sonnet) | P5, (e), 도메인 | - | S |
| R61 | `deploy.sh <sha>`(checkout → build → migrate → bootstrap → up -d → health), 직전 sha 롤백, 마이그레이션은 전진만 | `infra/scripts/**`, `infra/runbooks/deploy.md` | 스테이징(N51 확정 시 R55·R56의 홈 서버, 아니면 임시 인스턴스)에서 배포 → 롤백 → 재배포를 기록한다. R56의 수동 기록을 스크립트로 옮긴다 | devops(sonnet) | R60 | R62와 병렬 | S |
| R62 | 백업·복구(TASK-092): `pg_dump` 일 1회 + **`pg_dumpall --roles-only`(비밀번호 제외) 또는 역할 재생성 스크립트**(L4) → 암호화 → S3. 스냅샷 주 1회, 버킷 버전 관리. 백업 암호 키 보관 위치(KMS 미결과 연결) | `infra/runbooks/backup.md`, `infra/scripts/backup.sh` | 빈 호스트에 복구한 뒤 `audit:verify` 0 종료, 행 수 일치 | devops(sonnet) | R60 | R61과 병렬 | S |
| R63 | 관측: 로그 회전·보관, 업타임 체크, audit:verify 실패·5xx 알림 | `infra/runbooks/observability.md` | 고의 장애에서 알림 도착 | devops(sonnet) | R61 | - | S |
| R64★ | 운영 보안 반박 검토: 헤더·CSP(TASK-097 단일 원천에서 생성된 nginx 헤더가 json과 일치하는지 포함), 스테이징 노출면(VPN 한정·외부 포트 스캔 0), 비밀, pg_hba·listen, `ss -ltnp`·외부 포트 스캔(M7), 컨테이너 권한, XFF 신뢰 경계, 백업 암호화, 공급망(TASK-099) | `review/R64_ops-security.md` | PASS | code-reviewer(opus, 별도 워커) | R61~R63 | - | - |
| R65 | 오픈 체크리스트(§7) 판정과 오픈 결정 요청 | `refactor/launch-checklist.md` | 전부 ✓ 또는 사용자 승인 예외 | Master | R64 | - | - |

기존 TASK와의 관계(반영은 planner)
- TASK-003 → R52
- TASK-090 → R50~R52
- TASK-092 → R62
- TASK-093 → R60·R61
- TASK-017(CLI 부분) → R44
- TASK-097(완료, 커밋 427f04b) → 단일 원천 `security-headers.json`을 R10이 경로 갱신하고 R51이 nginx 헤더를 생성하며 R64가 검증한다
- 스테이징(N51)은 TASK-090·093의 검증 무대이며 운영 배포 TASK-093(Lightsail)을 대체하지 않는다
- TASK-051(보험사 수집) → R48 ② 입력
- TASK-094는 E3일 때만 유효하다.

## 6. CI·검사·경로 변경 요약

| 항목 | 분리 후 |
|---|---|
| pre-push | 전체 검사 유지(경로만 갱신) |
| 루트 vitest | include `front/*/test`, `back/*/test`, `packages/*/test`, `tooling/**`. `--root ../..`는 그대로, 패키지 test 경로 인자는 R10에서 갱신 |
| eslint | R10(패키지 경계·실파일 매치 검사), R11b(앱 내부 A1~A4, engine A6, 허용 목록, R9 흡수), R21(A6 대상 전환), R23(A5 서브패스 강제·루트 배럴 금지·incubating 금지) |
| 문서 | `ARCHITECTURE.md`가 구조 규약의 단일 원천이다. AGENTS.md(Master)와 협업자 폴더 AGENTS/CLAUDE.md는 이 문서를 참조한다(P1 게이트) |
| CI 잡 | verify-common / verify-front(tokens·web build·생성물·R47) / verify-back / db-postgres(+ R44·R48 빈 DB E2E) / images(R53) |
| data/ | 위치 유지, 이미지 복사, `BZ_DATA_DIR` |
| test/poc | R24 |

## 7. 운영 오픈 체크리스트 (R65)

| 영역 | 항목 |
|---|---|
| 결함 | #17·#19 해소. #12·#15·#25·R03b 미해소 건은 수정 또는 incubating 격리. J2로 P2 전에 오픈하면 해당 모듈이 앱 번들에 미포함인지 산출물 grep으로 확인 |
| 보안 | 반박 검토 PASS: R45·R48·R64, TASK-035(J1이면 R30·R35~R37 추가). 비밀은 파일 주입, CORS 미허용, HSTS·CSP, 비루트·읽기 전용 FS. 위조 XFF가 감사 체인에 들어가지 않음 |
| 데이터 | **빈 DB → migrate → bootstrap → seed:import → TOTP 등록·청구 보험사 지정 E2E 통과**(R48). ref 필수 행 존재 검사. 도메인 확정 후에만 실제 고객 데이터(D-012, N12·N21) |
| 메일 | SES 샌드박스 해제, SPF·DKIM·DMARC, 재설정·초대 실수신 |
| 법·정책 | N41 결정 전에는 retention·파기 비활성. 약관·처리방침(TASK-083)은 사용자가 판단 |
| 백업 | 일일 dump + 역할 덤프 암호화·외부 보관, 복구 훈련 기록 |
| 관측 | 업타임·알림 도착, audit:verify 일일 실행 |
| 롤백 | `git revert` + 직전 이미지. 스키마는 전진만 |
| 네트워크 | 외부 포트 스캔에서 80·443만 열려 있음. PG는 외부에서 접속 불가 |
| 데이터 정정 | R66 `consent:correct` CLI와 runbook이 있고 스테이징에서 리허설을 마쳤다(잘못된 미래 시각 동의 기록이 감사 체인을 깨지 않고 정정됨) |
| 시계 | 호스트 NTP 동기화(chrony 등) 활성·오차 감시(R67). 동의 판정이 서버 `now`에 의존한다(R03a 리뷰 지적 2) |
| 스테이징(N51 결정 시) | 홈 서버 스테이징에서 R54 흐름 통과(합성 데이터, VPN 한정, HTTPS). 배포 → 롤백 → 재배포 기록. 스테이징에 실고객 데이터 0, 비밀은 서버 로컬 파일. 위조 XFF가 스테이징 토폴로지에서도 무시됨 |

## 8. 알려진 결함·부채 처리 위치

| 항목 | 처리 |
|---|---|
| SW denylist `/api` vs `/v1`, web README 낡음 | R13 |
| R9 구 이름·조립 루트 충돌, 예약 앱 이름, 경계 glob 무력화 위험 | R10(경로), R11b(R9 재정의 흡수) |
| shared `index.ts` export 줄이 병합마다 충돌 | R21(와일드카드 exports), R23(루트 배럴 삭제) |
| 앱 내부 구조 규약 부재(page의 직접 호출, 모듈 간 내부 import) | R11a·R11b(규약·lint), R30~R37·R39(이전) |
| engine의 현재 시각 직접 사용(#17 부류) | R11b(warn), R21~R23(0으로) |
| `branch-name` 잡 휴면 | R14 |
| 미연결 모듈 결함 유입 | R03c, R23 |
| coverage-analysis 공용 날짜 함수 역의존 | R20b |
| `AuthDeps` 과적재, `HttpError` 위치, PG 매핑 중복, 커밋 시점 오류 | R30 |
| sensitive ↔ claim-files 교차 tx | R35 |
| 운영 Mailer 없음, 메일 도메인 인증 | R42, R60 |
| ObjectStore가 FS뿐 | R41 |
| 실행기 없음(migrate·seed·verify), migrator 역할 없음 | R44, R60 |
| `ref.kms_key_version`·보험사 데이터 부재 | R48 |
| outbox 생산자 없음 | R46 |
| 프록시 뒤 `req.ip`(감사·세션·서명·제한) | R45 |
| `MIGRATIONS_DIR` 상대경로, 번들 직접 실행 판정 | R40 |
| CSP 없음 | R51, R64 |
| KMS 없음 | R43 파일 주입으로 시작, §10 미결 |
| pg_dump 역할 미포함 | R62 |

## 9. 위험과 완화

| 위험 | 가능성·영향 | 완화 |
|---|---|---|
| 이동 중 협업자 push 충돌·lockfile 충돌 | 중·중 | F1·F2 창, 미push 목록 사전 수집, lockfile 재생성 절차, 원자 커밋 |
| 경계 lint가 조용히 꺼짐 | 중·고 | R10에 이동과 lint를 한 커밋으로 묶고 실파일 매치 검사. R11b·R21에도 같은 검사 적용 |
| 허용 목록이 줄지 않고 굳음 | 중·중 | 항목 수 상한 테스트(증가 불가), P3 게이트에서 0과 파일 삭제(R38) |
| 규약이 실제 코드와 맞지 않음 | 중·중 | R31 파일럿에서 검증한 뒤 규약·lint 수정. 수정 이력을 ARCHITECTURE.md에 남김 |
| 리팩터 중 동작 변경(오류 코드·audit·원자성) | 중·고 | R02b 특성화 테스트, tx 전후 표, 매핑 표 테스트, 모듈 단위 커밋 |
| 위조 IP의 감사 체인 영구 기록 | 중·고 | R45 CIDR 신뢰, XFF 덮어쓰기, edge만 게시, 반박 검토 |
| 운영 DB 기준 데이터 누락으로 TOTP·청구 불가 | 고(현재 확정)·고 | R48 + 빈 DB E2E를 CI와 오픈 조건에 둔다 |
| 운영 보험사 데이터 원천 미정 | 중·고 | R48 ②에서 작성 주체 결정(TASK-051과 연결). 미정이면 오픈 차단 |
| PGlite와 실 PG 차이 | 중·중 | db-postgres 잡에 CLI·부트스트랩 추가, 스테이징에서 R54 재현 |
| 운영 중 리팩터 회귀(J2) | 중·중 | 모듈마다 배포 → 스모크 → 문제 시 revert + 직전 이미지(R61) |
| 단일 VM 장애 | 중·고 | 스냅샷·dump 복구 훈련, 알림. 다중화는 비목표 |
| 홈 서버 스테이징에 실고객 정보 혼입·외부 노출 | 낮음·고 | 합성 데이터 정책, VPN 한정, 로컬 비밀 파일, 외부 포트 스캔(R55·R64) |
| 스테이징 가용성(정전·회선)과 협업자 VPN 가입 부담 | 중·저 | 스테이징은 오픈 게이트 증거이지 운영이 아니다. 로컬 compose(R54)로 대체 가능 |
| 스테이징 토폴로지가 prod(TLS 종단·trustProxy)와 달라 XFF 검증이 어긋남 | 중·중 | R56에서 위조 XFF 테스트 재실행, R64가 prod 토폴로지로 다시 확인 |
| 토큰 초과 | 중·중 | P3는 파일럿 후 재추정, 초과 예상 시 재승인 |

## 10. 미결 (계획 밖이지만 오픈에 영향)

사용자 결정이 필요한 것: **N44~N50**((c)~(i)) — 모두 P4 착수 전(N44는 R47을 당기지 않으면 P3 전). **N51**(공유 테스트 환경)은 D-050으로 종결됐다. 번호와 선택지는 `plan/decisions.md`에 있다.
- (e)(N46) 결정 시 D-012 2·4항, N34, SPECS 47·60행을 개정한다. 스테이징 자가 호스팅의 운영 확장(E4)은 한 줄 검토만 남기고 비추천이다.
- N27 판매 형태. 현 계획은 A를 전제한다.
- KMS 도입 시점. 오픈 시 파일 주입으로 시작할지 사용자 승인이 필요하다.
- N28이 B로 바뀌면 pdf 귀속과 서버 하드닝이 바뀐다.
- 도메인 확정 시점(N12·N21).
- 운영 보험사·양식 데이터의 작성 주체(R48 ②, 협업자 또는 researcher).
- jobs 스케줄러 형태(컨테이너 cron vs systemd timer). R52에서 비교한다.

## 11. 토큰 예산 (재추정, 검수·재작업 포함)

| Phase | 예상(v0.5) | 직전 대비 변화 |
|---|---|---|
| P0 | 22만~33만 | 동일 |
| P1 | 18만~26만 | 동일 |
| P2 | 21만~30만 | 동일 |
| P3 | 117만~163만 | front 트랙: R47(RTK 기반 + codegen, opus) 8만~12만, R39 RTK 이전 증분 8만~13만, R71 2만~3만 → +18만~28만 |
| P4 | 25만~32만 | 구 R47(계약 타입 생성)을 P3로 옮김 −5만~8만 |
| P5 | 21만~30만 | v0.4 대비 +3만~5만: R55 1.5만~2만, R56 1만~1.5만, R57 0.5만~1만(선택), R51 단일 원천 연동 소폭 |
| P6 | 17만~25만 | 동일 |
| **합계** | **약 243만~340만** | v0.3 대비 +16만~25만(R2 +13만~20만, 스테이징 +3만~5만) |
| J2 오픈까지(P0·P1·P4·P5·P6) | **약 103만~145만** | 오픈 후 P2·P3(front 트랙 포함) 약 140만~195만 |
| 범위 밖 | incubating 재작성 약 16만~25만 + 판정 대기 3건 | §5.1 재작성 대상 목록 |
