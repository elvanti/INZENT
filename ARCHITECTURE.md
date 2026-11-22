# ARCHITECTURE.md — 구조·기능 추가 규약

> 구조와 기능 추가 규약의 단일 원천이다. 근거와 대안은 `REFACTOR_PLAN.md` §4, 결정은 `plan/decisions.md` D-037~D-041.
> 경로 표기: 이 문서는 **R10(디렉터리 이동) 이후 경로**(`front/`·`back/`·`packages/`) 기준이다. R10 이전에는 `apps/web = front/web`, `apps/api = back/api`, `apps/jobs = back/jobs`, `packages/{ui,design-tokens,pdf} = front/{ui,design-tokens,pdf}`, `packages/db = back/db`다.

## 0. 어디에 두나 (기능 추가 빠른 찾기)

새 코드를 쓰기 전에 이 표에서 위치를 찾는다. 표에 없는 종류면 멈추고 Master에게 묻는다. 템플릿은 `tooling/templates/`에 있다.

**"위치" 열은 적용 시점 이후의 목표 위치다.** 시점 전에는 "지금 위치" 열에 둔다. 목표 위치에 미리 디렉터리를 만들지 않는다(R20·R21·R30 이동 계획과 충돌한다). 시점은 §7, `REFACTOR_PLAN.md` 표, `plan/tasks.md`가 기준이다.

| 만들려는 것 | 위치(목표) | 적용 시점 | 지금 위치(시점 전) | 템플릿 | 하지 않는 것 |
|---|---|---|---|---|---|
| 업무 규칙·계산(검증, 권한, 상태 전이, 보상·보장 계산) | `packages/shared/src/incubating/<이름>/` → 리뷰 PASS 후 `engines/<이름>/` | R21 | `packages/shared/src/<모듈>/`(평면, 예: `claims/`·`rbac/`) | `engine/` | I/O·`Date.now()`·클래스 |
| 코드값·권한 이름·필드 ID 같은 계약 | `packages/shared/src/contracts/` | R21 | `packages/shared/src/{codes,roles,schemas}.ts` | - | 로직 |
| DB 테이블·정책·트리거 | `back/db/migrations/NNNN_*.sql` | 지금 | 같음 | - | 기존 마이그레이션 수정 |
| API 엔드포인트 | `back/api/src/modules/<기능>/` (index·routes·schemas·service·repo) | 지금(service 계층은 R31~R37) | 같음. 기존 모듈은 R31~R37 전까지 현 구조 | `back-module/` | 다른 모듈 내부 파일 import |
| 메일·파일 저장·키 같은 외부 연동 | 포트 `back/server-core/src/ports/`, 구현 `back/api/src/adapters/<종류>/` | 포트: R20 | 포트 `packages/shared/src/ports/`, 구현 `back/api/src/adapters/`(현재 평면 파일, 예: `fs-object-store.ts`)·`back/api/src/auth/key-provider.ts` | - | 모듈에서 SDK 직접 호출 |
| 공통 HTTP 처리(인증·테넌트·속도 제한) | `back/api/src/http/` | R30 | `back/api/src/plugins/`(auth·tenant), `rate-limit.ts` | - | 모듈 import |
| 오류·감사·요청 컨텍스트 | `back/api/src/core/` | R30 | `back/api/src/{errors,audit,db,keys,logging}.ts` | - | 모듈 import |
| 배치·운영 명령 | `back/jobs/src/tasks/<작업>.ts` + `cli.ts` 등록 | R44 | `back/jobs/src/*.ts`(`outbox`·`audit-verify`·`seed-import` 등 평면) | - | api 모듈 import |
| 화면 기능 | `front/web/src/features/<기능>/` (index·api·model·components) | 지금 | 같음 | `front-feature/` | 다른 feature 내부 파일 import |
| 라우트 한 장(조합만) | `front/web/src/pages/` + `app/routes.tsx` | 지금 | 같음 | - | 로직 |
| 공용 UI 컴포넌트 | `front/ui/` | 지금 | 같음 | - | 업무 로직·API 호출 |
| 브라우저 암호화·키 | `front/web/src/platform/keystore/` (유일한 진입점) | 지금 | 같음(이미 존재) | - | 그 밖에서 `crypto` 전역(Web Crypto 전부: `subtle`·`randomUUID`·`getRandomValues` 포함) |
| 서버 호출 기반 | `front/web/src/platform/api/` | R47 | 기존 TanStack Query 파일(§5 전환 기간) | - | feature 밖 fetch |
| 테스트 | 각 패키지 `test/` 아래, 원본과 같은 상대 구조 | 지금 | 같음 | - | 원본 옆 산재 |
| 참조만 하는 옛 코드·문서 | `*.old` 표식(§9) | R12o 이후 | 만들지 않는다 | - | 수정·import·새 작업 |

## 1. 디렉터리

```
front/    web/ · ui/ · design-tokens/ · pdf/        (P5: Dockerfile, nginx/)
back/     api/ · jobs/ · db/ · server-core/         (P5: Dockerfile)   server-core = I/O 포트·fakes (P2)
packages/ shared/ (src/{contracts, engines/<이름>, incubating/<이름>, lib}) · crypto-core/
data/ · infra/ · tooling/(eslint, templates, …) · test/ · docs/ · plan/
```

깊이는 2단을 유지한다. 새 패키지는 만들기 전에 Master에게 보고한다.

## 2. 패키지 의존과 금지

| 패키지 | import 허용 |
|---|---|
| front/web | front/{ui, pdf, design-tokens}, `@bozone/shared/{contracts, engines/*}`, packages/crypto-core |
| front/ui | front/design-tokens |
| back/api | back/{server-core, db}, `@bozone/shared/{contracts, engines/*}`, packages/crypto-core |
| back/jobs | back/{server-core, db}, `@bozone/shared/{contracts, engines/*}` |
| back/server-core, packages/crypto-core | `@bozone/shared/contracts` |
| packages/shared | 없음(zod만) |

금지: front ↛ back, back ↛ front, packages ↛ front·back. 앱 ↛ `@bozone/shared/incubating/*`. P2(R23) 이후 앱 ↛ `@bozone/shared` 루트 배럴.

## 3. back 레이어

```
routes.ts   HTTP만: zod 연결 · requireAccess/requireTenant/permit · DTO 매핑
service.ts  유스케이스. 트랜잭션을 여기서 연다: db.tenant(ctx, tx => ...).catch(mapPgError)
repo.ts     SQL만. tx를 첫 인자로 받는다. PG 오류를 매핑하지 않는다
```

### 3.1 트랜잭션 규칙

| 규칙 | 근거 |
|---|---|
| 트랜잭션은 요청당 한 곳(서비스 메서드 하나)에서만 연다. 서비스는 다른 서비스를 tx 안에서 호출하지 않는다 | `withTenant`는 중첩을 거부한다. 다른 풀에서 열면 원자성이 깨진다 |
| 예외: **쓰기 없는 사전 검증 tx**(예: publicSignSubmit 사전 검사, R03d)는 허용한다. 단 `refactor/baseline.md` §4 tx 표에 기록한다 | 객체 저장 전에 링크를 확인해야 익명 쓰기를 막을 수 있다 |
| 모듈 간 협력은 **tx를 인자로 받는 함수 인터페이스**로만 한다(예: `SignatureWriter.insertInPerson(tx, …)`) | claim-files ↔ sensitive |
| PG 오류는 **트랜잭션 경계**(`.catch(mapPgError)`)에서 매핑한다. repo 안에서는 하지 않는다 | DEFERRABLE 트리거 오류는 COMMIT에서 난다 |
| 사용 풀(app/crypto)은 서비스가 정하고 tx 표에 고정한다. `db.crypto`는 sensitive와 조립 루트만 접근한다 | `bz_crypto` 경계(R9, R11b에서 public-face 규칙에 흡수) |

### 3.2 OOP 적용 범위

| 적용한다 | 범위 |
|---|---|
| 서비스 클래스 | 분기·반복이 있는 모듈만: auth, signing, sensitive, claims, claim-files, files, tenants, members, devices, customer-records, customers |
| repo | SQL이 있는 모든 모듈. 모듈 함수(기본) 또는 `(tx) => XxxRepo` 팩토리. 클래스 강제 없음 |
| 서비스 단위 테스트(fake repo) | 분기가 큰 auth·signing·claims·files만. 나머지는 PGlite 통합 테스트(RLS·트리거는 fake로 검증 불가) |
| 어댑터 클래스 | 포트 구현 전부(SmtpMailer·LogMailer·S3ObjectStore·FsObjectStore·LocalKeyProvider) |
| `AppError`(Error 1단 상속) + `mapPgError` 표 | 모든 오류 코드와 COMMIT 시점 오류를 표 기반 테스트로 고정 |
| `AuditLog` + `RequestContext` 값 객체 | audit이 Fastify `req`를 직접 받지 않게 한다 |

| 적용하지 않는다 | 근거 |
|---|---|
| 작은 모듈(insurers·health·consents)의 서비스 계층 | routes + repo로 충분하다 |
| shared 순수 engine, `auth/{jwt,totp,crypto}`, `withTenant`·마이그레이션 러너, Config·zod, outbox 핸들러 맵, RateLimitStore | 상태가 없거나 경계 책임이 명료하다 |
| 상속 계층, DI 컨테이너 라이브러리, 데코레이터 | 인터페이스와 생성자 주입만 쓴다 |

## 4. 앱 내부 구조

**back/api/src**

```
app.ts · server.ts · container.ts(조립 루트: config → adapters → 서비스) · config.ts
core/      errors(AppError·mapPgError) · context · audit · db · logging · keys
http/      auth(requireAccess) · tenant(requireTenant·permit) · rate-limit · error-handler · openapi
adapters/  mailer/{smtp,log} · object-store/{s3,fs} · key-provider/local
modules/<기능>/  index.ts · routes.ts · schemas.ts · service.ts(분기 있는 모듈만) · repo.ts
```

테스트: `back/api/test/modules/<기능>/*.test.ts`, 공용 하네스는 `back/api/test/support/`.
**back/jobs/src**: `cli.ts`(유일한 진입점) · `config.ts` · `tasks/<작업>.ts`. task끼리 import하지 않는다.

**front/web/src**

```
main.tsx
app/       routes.tsx · AppLayout · 프로바이더 · 가드
pages/<X>Page.tsx   조합만(feature 공개 면 + @bozone/ui). fetch·도메인 계산 금지
features/<기능>/    index.ts · api.ts · model/ · components/
platform/  api/{baseApi,baseQuery,generated}.ts · keystore/ · env.ts
state/     slice(sessionSlice 등) · store.ts(A4상 platform·features도 store 타입·싱글턴을 써야 해 app이 아닌 여기, R47)
features/sign/api.ts  예외: 공개 서명 독립 fetch
```

테스트: `front/web/test/features/<기능>/`.

### 4.1 파일 템플릿

| 대상 | 파일 | 복사 원본 |
|---|---|---|
| back 모듈 | `index.ts`(유일한 공개 면) · `routes.ts` · `schemas.ts` · `service.ts` · `repo.ts` | `tooling/templates/back-module/` |
| 작은 back 모듈 | `index.ts · routes.ts · schemas.ts · repo.ts`(service 없음) | 같은 템플릿에서 service.ts 삭제 |
| front feature | `index.ts` · `api.ts` · `model/index.ts` · `components/` | `tooling/templates/front-feature/` |
| engine | `index.ts` · `README.md` · 골든 테스트 | `tooling/templates/engine/` |

화면이 하나뿐인 feature는 `model/`·`components/`를 생략하고 파일 하나로 둬도 된다. 디렉터리는 필요할 때 만든다. 복사·치환 방법은 `tooling/templates/README.md`.

### 4.2 의존 규칙(lint 강제, R11b)

| # | 규칙 | 범위 |
|---|---|---|
| A1 | 모듈·feature 사이는 상대의 `index.ts`로만 import한다 | back modules, front features |
| A2 | `service.ts`가 있는 모듈에서 `routes.ts`는 `repo.ts`를 import하지 않는다 | back modules |
| A3 | `core/`·`http/`·`adapters/`는 `modules/`를 import하지 않는다. `container.ts`·`app.ts`만 modules를 안다 | back/api |
| A4 | 방향은 `app → pages → features → platform·state`. 역방향 금지 | front/web |
| A5 | engine은 `@bozone/shared/engines/<이름>`(서브패스 한 단계)로만 꺼낸다 | front·back 전체 |
| A6 | engine 규약(§6) 위반 금지: I/O 전역, `@bozone/*` import, 다른 engine 내부 import | `packages/shared/src/engines/**` |
| A7 | 모든 영역 glob이 실제 파일 1개 이상에 매치되는지 검사하고, 규칙마다 위반 fixture로 실패를 확인한다 | `boundaries.test.mjs` |

### 4.3 기능 추가 7단계(순서 고정)

| 단계 | 할 일 | 위치 | 테스트 |
|---|---|---|---|
| 0 | 중추 규칙·계산이 있으면 engine부터(새 engine은 `incubating/`에서 시작) | `packages/shared/src/{incubating,engines}/<이름>/` | engine 단위 |
| 1 | 계약: 코드값·권한·필드 ID | `packages/shared/src/contracts/` | 계약 테스트 |
| 2 | 스키마: 마이그레이션(전진만, expand → contract) | `back/db/migrations/` | db 테스트(격리·RLS) |
| 3 | back 모듈: schemas → repo → (service) → routes → index. `container.ts`·`app.ts`에 등록 | `back/api/src/modules/<기능>/` | `test/modules/<기능>/` PGlite 통합 |
| 4 | 계약 갱신: `openapi:write` → codegen(엔드포인트·훅·타입) | 스냅샷, `front/web/src/platform/api/generated.ts` | openapi.test, CI 생성물 검사 |
| 5 | front feature: api.ts → model → components → index. `app/routes.tsx`에 라우트, page에서 조합 | `front/web/src/features/<기능>/`, `pages/` | `test/features/<기능>/` |
| 6 | engine 승격: incubating → engines(리뷰 PASS 후 `git mv`) | shared | 앱 import lint 통과 |
| 7 | UI면 web-tester 실점검 | `test/web/` | - |

## 5. front 데이터 계층

서버 상태는 RTK Query다(D-041). R47 전까지 `platform/api/baseApi.ts` 등이 없으므로 아래는 R47 이후 상태다.

| 항목 | 규약 |
|---|---|
| 엔드포인트 | feature마다 `baseApi.injectEndpoints`로 정의하고 훅을 export한다. 생성 코드(`generated.ts`)가 생기면 `enhanceEndpoints`로 tags·`keepUnusedDataFor`를 덧붙인다 |
| 무효화 | tags(`providesTags`·`invalidatesTags`)로만 한다. `tagTypes`는 `platform/api/baseApi.ts` 한 곳에 모은다 |
| baseQuery | `fetchBaseQuery`(`credentials: 'include'`, Bearer 주입) + reauth 래퍼. 401 → refresh 1회 → 재시도, 동시 refresh는 mutex로 1회만 |
| 세션 | `state/sessionSlice.ts`. access 토큰은 메모리 store에만 둔다 |
| 민감 응답 | `keepUnusedDataFor: 0`(D-015의 `gcTime: 0` 대체) |
| 타입 | `@rtk-query/codegen-openapi` 생성물. 수기 타입 금지, 생성물은 수정하지 않는다(CI 일치 검사) |

**보안 제약**

- 영속화 금지(redux-persist, localStorage에 토큰 저장 등).
- `devTools: import.meta.env.DEV`. 운영 빌드에 DevTools 연결 코드가 없어야 한다.
- `authApi`(토큰 발급·me·devices·logout)는 독립 fetch 예외다: 비밀번호·MFA 코드가 RTK mutations 상태에 남지 않게 한다(생성 `login`·`loginMfa`·`totp*` 훅은 쓰지 않는다).
- CryptoKey 등 직렬화할 수 없는 값은 store 밖(`platform/keystore`)에 둔다.
- `/sign`은 `credentials: 'omit'` 독립 fetch(`features/sign/api.ts`)이며 RTK Query·reauth를 쓰지 않는다.

**전환 기간(R47까지)**: 기존 `@tanstack/react-query`·`zustand` 코드는 `tooling/eslint/legacy-allowlist.mjs`로 면제한다. 새 파일은 허용 목록에 넣을 수 없다. 오픈 전에 새 feature를 만들면 R47을 먼저 당긴다(REFACTOR_PLAN (j) 부칙).

## 6. engine

**정의**: 제품의 중추 규칙·계산. 순수 함수와 zod만으로 구현하고 공개 면 하나로 어디서든 꺼낸다. 화면 표시용 변환·I/O 조합은 engine이 아니다.

| 종류 | 위치 | import |
|---|---|---|
| 계약(값·타입·코드표) | `packages/shared/src/contracts/` | `@bozone/shared/contracts` |
| engine | `packages/shared/src/engines/<이름>/index.ts` | `@bozone/shared/engines/<이름>` |
| 미연결·검토 전 engine 후보 | `packages/shared/src/incubating/<이름>/` | 앱 import 금지(test/poc만) |
| engine 공용 헬퍼(비공개) | `packages/shared/src/lib/` | engine 내부에서만 |
| I/O 포트·fakes | `back/server-core/src/{ports,fakes}/` | `@bozone/server-core` |
| 앱 한 곳 전용 로직 | feature `model/`, 모듈 `service.ts` | 내부 |

front 전용·back 전용 engine 디렉터리는 두지 않는다. 사용처는 위치가 아니라 import가 정한다.

**규약**

| 항목 | 규칙 |
|---|---|
| 순수성 | 전역 I/O(`fetch`, `window`, `document`, `localStorage`, `indexedDB`, `process`, `crypto`, 파일·DB) 금지. 현재 시각은 **인자 `now`**로 받는다. `Date.now()`·인자 없는 `new Date()`는 R11b에서 warn, P2에서 0 |
| 의존 | `zod`, `@bozone/shared/contracts`, `../../lib/*`, 다른 engine의 공개 면만. 순환·다른 `@bozone/*` 금지 |
| 공개 면 | `index.ts` 하나, 공개 심볼마다 JSDoc 한 줄 |
| 형태 | 클래스·싱글턴·모듈 수준 가변 상태 금지. 큰 정적 데이터는 별도 파일에 두고 지연 export |
| 버전 | semver 없음. 파괴 변경은 소비처를 같은 커밋에서 고치고 메시지에 `BREAKING(engine/<이름>)`. 저장 형식(templates `schemaVersion`, audit-chain `hash_version`)은 데이터에 형식 버전을 넣고 구버전 읽기를 유지한다 |
| 테스트 | `packages/shared/test/<이름>/`(`../../src` 상대 경로가 맞는 깊이). 공개 함수마다 정상·경계·오류. 형식을 다루면 골든 벡터 |
| README | 목적·공개 API·상태(engine/incubating)·알려진 한계·소비처 |

**승격 기준**(feature·모듈 내부 로직 → engine): ① 서버와 브라우저가 같은 결과를 내야 하는 규칙(검증·권한·상태 전이) ② 두 곳 이상이 사용 ③ 제품의 중추 계산. 하나라도 맞으면 옮긴다. incubating → engines는 리뷰 차단 이슈 0일 때만.

## 7. 현재 상태와의 차이

| 규약 | 현재 | 강제 시작 |
|---|---|---|
| 이 문서의 경로(`front/`·`back/`) | `apps/*`, `packages/{ui,pdf,db,…}` | R10 |
| A1~A4·A6 lint, 허용 목록, A7 | 없음(R9 `db.crypto` 규칙만) | R11b(A6 대상은 P2까지 현재 shared 경로 목록) |
| `tooling/templates/` 복사본 lint·typecheck 통과 | 템플릿은 `.ts.tpl`이라 검사 대상 아님 | R11b에서 복사본으로 확인 |
| shared `contracts/engines/incubating` 서브패스, A5 | 평면 `src/<모듈>/` + 루트 배럴 | R21(이동), R23(A5·루트 import 금지) |
| back `core/`·`http/`·`AppError`·`mapPgError`·`container.ts`, service 계층 | `plugins/`·`auth/`·`errors.ts`·`audit.ts` 등 평면 | R30(기반), R31~R37(모듈별) |
| 템플릿의 `AppError`·`mapPgError` import | 대상 파일 없음(TODO 주석) | R30 |
| front RTK Query·reauth·sessionSlice | TanStack Query 10개 파일 + zustand | R47(기반), R39a·b(이전), R71(제거) |
| 쓰기 없는 사전 검증 tx 예외 | publicSignSubmit(R03d)에 이미 있음 | 지금 |
| 새로 쓰거나 고치는 코드 | - | P1 게이트부터 규약 적용(J2에서도 동일) |

## 9. `.old` 표식 (참조 전용)

쓰지 않지만 참고 가치가 있는 파일은 지우지 않고 `.old` 표식으로 격리한다.

| 항목 | 규칙 |
|---|---|
| 선행 조건 | **old-guard TASK(R12o) 전까지 `.old`를 만들지 않는다.** 아래 "검사 대상"·수정 차단은 아직 구현되지 않았다. 지금 만들면 lint·typecheck·vitest가 잡고, 옛 코드의 깨진 import가 검사를 실패시킨다 |
| 표식 | 디렉터리는 `<이름>.old/`, 단일 파일은 `<이름>.old.<확장자>`(예: `plan.old.md`). 표식 안의 파일은 모두 참조 전용이다 |
| 테스트 파일 | `foo.old.test.ts`는 vitest의 `*.test.ts` 패턴에 계속 걸린다. 테스트는 **디렉터리 표식을 우선**한다(`x.old/foo.test.ts`). 단일 파일 표식이 필요하면 확장자 앞이 아니라 `foo.test.old.ts`로 쓰고 R12o 제외 glob(`**/*.old.*`)으로 거른다 |
| 금지 | 표식 경로 안의 파일 수정, 표식 경로를 import·참조하는 활성 코드, 표식 경로에서 새 작업 시작 |
| 허용 | 읽기, 인용, 활성 위치로 **복사**해서 새로 작업하는 것(원본은 그대로 둔다) |
| 검사 대상 | R12o에서 lint·typecheck·test·format·pnpm workspace·템플릿 glob·시드 로더에서 제외하고, 표식 경로 수정을 push 검사로 차단한다 |
| 위험(`refactor/old-candidates.md` §5) | `data/claim-templates` 시드 로더(`back/api/src/server.ts` devSeed)와 web `import.meta.glob`, pnpm-workspace `front/*`가 `.old`를 그대로 읽는다(`@bozone/web` 이름 중복 포함). R12o 전에는 이들이 낡은 데이터·패키지를 잡는다 |
| 넣기·빼기 | Master만 한다. 커밋 하나에 이동(rename)만 담고, 메시지에 이유를 적는다. 되살릴 때도 TASK로 한다. old-guard는 **순수 rename(넣기·빼기)만 담은 커밋은 허용**하고 내용 수정은 차단한다 |
| 목록 | `refactor/old-candidates.md`에서 관리한다(무엇을, 왜, 무엇으로 대체됐는지) |

## 10. 변경 이력

| 날짜 | 변경 | 이유 |
|---|---|---|
| 2026-11-20 | 최초 작성(R11a). R10 이후 경로 기준 | REFACTOR_PLAN §4.3~4.5, D-037~D-041 |
| 2026-11-20 | §0 위치표, §9 `.old` 표식 추가 | 사용자 지시: 기능 추가 시 위치를 바로 찾고, 안 쓰는 파일은 참조만 |
| 2026-11-20 | §0에 적용 시점·지금 위치 열, `crypto` 전역 금지로 확대. §9 R12o 선행 조건·테스트 파일 표식·rename 허용·로더 위험. 변경 이력을 §10으로 이동 | review/R10_review.md B-1·B-2·B-4·B-5·B-6 |
