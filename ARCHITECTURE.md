# ARCHITECTURE.md — 구조·기능 추가 규약

> 구조와 기능 추가 규약의 단일 원천이다. 근거와 대안은 `REFACTOR_PLAN.md` §4, 결정은 `plan/decisions.md` D-037~D-041.
> 경로 표기: 이 문서는 **R10(디렉터리 이동) 이후 경로**(`front/`·`back/`·`packages/`) 기준이다. R10 이전에는 `apps/web = front/web`, `apps/api = back/api`, `apps/jobs = back/jobs`, `packages/{ui,design-tokens,pdf} = front/{ui,design-tokens,pdf}`, `packages/db = back/db`다.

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
app/       routes.tsx · AppLayout · 프로바이더 · 가드 · store.ts
pages/<X>Page.tsx   조합만(feature 공개 면 + @bozone/ui). fetch·도메인 계산 금지
features/<기능>/    index.ts · api.ts · model/ · components/
platform/  api/{baseApi,baseQuery,generated}.ts · keystore/ · env.ts
state/     slice만(sessionSlice 등)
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
| 테스트 | `packages/shared/test/engines/<이름>/`. 공개 함수마다 정상·경계·오류. 형식을 다루면 골든 벡터 |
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

## 8. 변경 이력

| 날짜 | 변경 | 이유 |
|---|---|---|
| 2026-11-20 | 최초 작성(R11a). R10 이후 경로 기준 | REFACTOR_PLAN §4.3~4.5, D-037~D-041 |
