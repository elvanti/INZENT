# R47 반박 검토 — front 데이터 계층 기반(D-053 T0-1)

- 대상(미커밋): `front/web/src/state/{sessionSlice,store,session}.ts`, `front/web/src/platform/api/{refresh,baseQuery,baseApi,codegen.config.mjs,generated.ts,index.ts}`, `front/web/src/app/providers.tsx`, `front/web/src/main.tsx`, `front/web/package.json`·`pnpm-lock.yaml`(R47 의존성 부분), `.github/workflows/ci.yml`(codegen 1단계), `tooling/csp-check/check.mjs`, `front/web/test/{data-layer,devtools}.test.ts`, `code/R47.md`
- 제외: 같은 작업 트리의 다른 워커 변경(back/db 0017, data/claim-templates·claim-forms, packages/shared templates, docs/erd, ARCHITECTURE.md·REFACTOR_PLAN.md 문서 갱신)
- 기준: REFACTOR_PLAN.md R47 행(①~⑥, 490행)과 §5.1 보안 제약, ARCHITECTURE.md §4·§5(A4 의존 방향, 보안 제약), plan/decisions.md D-042·D-053(G1~G5), AGENTS.md §8
- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용) / 2026-11-22

## 판정: **PASS** (High 0건)

Medium 1건(M1)은 이전 구현에서 그대로 옮겨 온 동작이라 회귀는 아니다. 다만 refresh 단일 진입점이 새로 생긴 이번 TASK에서 고치는 비용이 가장 작으므로 같은 커밋이나 바로 다음 커밋에서 고칠 것을 권장한다. done_when ①~⑥은 모두 충족한다.

## 실행 검증
- `npx vitest run front/web --testTimeout=60000`: **12/12 파일, 66/66 통과**(133초). 사전 안내된 `claims.test.tsx` 템플릿 목록 실패는 이번 실행에서 재현되지 않았다. 다른 워커(T3-2)의 데이터 갱신이 반영된 것으로 보이며 판정과는 무관하다.
- `pnpm --filter @bozone/web typecheck`: 통과.
- `npx eslint front/web tooling/csp-check`: 0건. A4(`bozone/a4-front-layers`)는 platform과 state를 같은 계층(rank 3)으로 보므로 `state/store.ts → platform/api/baseApi`와 `platform/api/index.ts → state/store`가 모두 허용된다. legacy-allowlist 변경도 0이다.
- `prettier --check`(대상 파일 전부): 통과.
- 운영 빌드(`vite build`, 스크래치 outDir): 성공. 이어서 `node tooling/csp-check/check.mjs <dist> front/web/security-headers.json`: **통과(9개 파일)**.
- 번들 grep: `localStorage`·`sessionStorage`·`redux-persist` 0. `devTools:e.devTools??!1`(운영 기본값 false)를 확인했다. `__REDUX_DEVTOOLS_EXTENSION__`·`_COMPOSE__`는 각 2건 남는다. RTK가 모듈 수준에서 참조하기 때문이고, 아래 Info-1에서 다룬다. `console.log` 1건은 pdf-lib(`FLATE:`) 것으로 기존부터 있었다. `generatedApi`는 import하는 곳이 없어 번들에 들어가지 않는다.
- codegen 재실행(`pnpm --filter @bozone/web codegen`): md5 `cb466bb1…`로 기존과 같다(결정적). 실행 전 백업했고 내용 변화는 없다.
- `CI=true pnpm install --frozen-lockfile --lockfile-only --offline`: "Already up to date". lockfile과 manifest가 일치한다.
- install script: 새 lockfile 패키지 70여 개의 `preinstall`·`install`·`postinstall`·gypfile이 모두 0이다(node_modules/.pnpm 실측). pnpm 11 `allowBuilds` 변경은 필요 없고 CI `ERR_PNPM_IGNORED_BUILDS` 위험도 없다.
- 헤드리스 스모크(운영 빌드 `vite preview` + chromium `--no-sandbox`): `/customers` 진입 → refresh 실패(백엔드 없음, 502) → anonymous → `/login` 렌더링까지 확인했다. pageerror는 0건이고, 콘솔 오류는 예상된 502 1건뿐이다. preview 서버와 브라우저는 종료했다.
- 경합·공격 재현: 스크래치 vitest 4건(아래 M1·L1·L3 재현과 재귀 없음 확인)을 돌렸다. 임시 파일은 모두 삭제했다.

## 기준별 확인 (통과 항목)
- **① 동시 401 → refresh 1회**: `refresh.ts:17` 모듈 전역 `inflight ??=`가 처리한다. data-layer 테스트가 3건 동시 401에서 refresh 1회, 각 요청 재시도 1회를 확인한다. RTK reauth와 기존 `createApiClient`(`index.ts` `refreshAccessToken`)도 같은 진행 중 호출을 공유한다(테스트 있음). "요청 뒤 이미 토큰이 바뀌었으면 refresh 없이 재시도"(`baseQuery.ts:65`) 덕분에 한 탭 안에서 1회용 회전이 중복 호출되지 않는다.
- **② refresh 실패 → clear**: `refresh.ts:23-26`. 테스트가 있고 재시도하지 않으며 401을 그대로 돌려준다.
- **재시도 상한·재귀**: reauth는 `raw`를 최대 2회만 부른다. refresh는 RTK baseQuery가 아니라 `authApi.refresh()`(독립 fetch)로 나가므로 구조적으로 재귀할 수 없다. 생성물에서 `/v1/auth/refresh`도 뺐다(`codegen.config.mjs`). 다른 이름으로 refresh 경로를 주입해도 재시도 1회 후 종료됨을 재현으로 확인했다. NO_REAUTH 13개 이름은 모두 generated.ts에 있다(오타 0).
- **401 판정 축소**(`baseQuery.ts:41`, code가 `unauthorized`일 때만): 서버의 access 검증 401은 `plugins/auth.ts:26`·`tenant.ts:30` 두 곳뿐이고 둘 다 `unauthorized`다. `invalid_credentials`·`invalid_code`·`mfa_expired`는 reauth하지 않는다. 기존 "모든 401"보다 보수적이며, 의도된 변경으로 받아들인다.
- **③ 토큰 취급**: store 키는 `session`·`api` 둘뿐이고 session 필드는 status·accessToken·me·endedBy다. src 전체에서 영속화 grep 0, 로그 출력 0. 늦게 끝난 refresh가 로그아웃 뒤 토큰을 되살리지 않도록 `setAccessToken`이 anonymous면 무시한다. 기존 zustand보다 안전하다. 세션 종료나 사용자·조직 변경 시 `resetApiState`로 이전 세션 캐시를 비운다(`store.ts:16`, 테스트 있음).
- **④ DevTools**: `makeStore` 기본값은 `import.meta.env.DEV`이고 운영 번들에서는 `??!1`이다. devtools.test가 가짜 확장 compose의 미호출과 대조군 호출을 함께 단언해 돌연변이에 강하다. REFACTOR_PLAN ④의 "또는" 대안을 충족한다.
- **공개 서명 분리**: generated.ts에 `/v1/public` 0건(OpenAPI 77개 중 public 4개와 refresh 1개 제외 = 72개). `features/sign/api.ts`는 `credentials:'omit'` 독립 fetch를 유지하고 baseApi를 import하지 않는다.
- **호환 훅**: 실제 호출 형태(무인자 구조분해 3곳, 원시값·안정 참조 셀렉터, `getState`, `setState(partial)`)가 모두 유지된다. `subscribe`·함수형 setState·`replace` 사용처는 0이다. 스냅샷은 session 참조가 같으면 같은 객체를 돌려줘 RTK Query 액션으로 인한 불필요한 리렌더가 없다. **기존 테스트 파일 diff는 0**(⑥, `git status` 기준 신규 2파일만 있음).
- **store 위치(`state/store.ts`)**: 타당하다. app에 두면 `platform/api/index.ts`(기존 api 클라이언트)와 `state/session.ts`(호환 훅)가 app을 import하게 되어 A4 역방향이 된다. 허용 목록을 추가하지 않고 해결했다. ARCHITECTURE §4 트리와 REFACTOR_PLAN도 이미 갱신되어 있다(다른 작업의 문서 변경이므로 내용 검토는 하지 않았다).
- **의존성**: `@reduxjs/toolkit` 2.15.0, `react-redux` 9.3.1, `@rtk-query/codegen-openapi` 2.2.0(dev), 모두 정확 버전이다. codegen의 자체 typescript 5.9.3은 dev 전용이다. zustand의 peer 해석 문자열만 바뀌었다(immer·use-sync-external-store 선택 peer). 동작에는 영향이 없다.
- **CI ⑤**: build·CSP 다음, porcelain 검사 앞에 codegen 단계가 있다. 생성물이 결정적이고 prettier까지 거치므로 커밋본과 다르면 실패한다. back 잡은 openapi.json을 재생성해 검사하므로 G4 연결이 성립한다.
- **CSP 허용 문자열 3건**: 번들에 실제로 있는 오류 안내 링크(`redux.js.org/Errors`, `redux-toolkit.js.org/Errors`, immer `bit.ly/3cXEKWf`)이고 fetch 대상이 아니다. prefix가 경로까지 포함해 호스트를 바꿀 수 없다. 타당하다.

## 지적

### High
없음.

### Medium
**M1. refresh 실패를 한 종류로 보고 무조건 세션을 clear한다. 그래서 다른 탭과 동시에 refresh하면(서버 409 `refresh_superseded`, 세션 유지) 이 탭이 로그아웃된다. 오프라인 같은 네트워크 오류에서도 마찬가지다.** `front/web/src/platform/api/refresh.ts:23-26`
- 서버(`back/api/src/modules/auth/routes.ts` `/refresh`, `0010_m9_auth_functions.sql:68,83`)는 10초 안 동시 회전에 밀린 쪽에 **세션을 유지한 채** 409를 주고 "다시 시도해 주세요"라고 안내한다. 클라이언트의 `.catch(() => clear())`는 이 경우와 `TypeError: Failed to fetch`를 모두 실패로 보고 status=anonymous로 바꾼다. 그러면 RequireAuth가 `/login`으로 보낸다.
- 재현(스크래치 테스트): fetch가 409 `refresh_superseded`를 돌려주면 `refreshSession` 결과는 null, session.status는 `anonymous`다. 네트워크 예외일 때도 `anonymous`다.
- 영향: 여러 탭을 띄운 채 access 만료 시점(15분)이 겹치면 한 탭이 강제로 로그인 화면으로 간다. 서버 세션과 쿠키는 살아 있어 새로고침하면 복구되므로 보안 문제는 아니다. 그러나 "refresh 회전 경합으로 세션이 끊기지 않는다"는 목표가 탭 간에는 성립하지 않는다. 이전 `index.ts`와 같은 동작이라 회귀는 아니다.
- 수정 제안(작음): `refreshSession` 안에서 `ApiError` status 409 + code `refresh_superseded`이면 300~1000ms 뒤 **1회만** 다시 refresh한다(그 사이 다른 탭 응답이 쿠키를 C1로 바꿨다). 네트워크 예외(ApiError가 아님)는 clear하지 않고 null만 돌려준다(요청은 401로 실패하고 세션은 유지). clear는 401(`unauthorized`·`session_revoked`)에서만 한다. 테스트 2건(409 → 재시도 1회 후 성공·세션 유지, 네트워크 오류 → 세션 유지)을 추가한다. 탭 간 완전 직렬화가 필요하면 `navigator.locks.request('bz-refresh', …)`가 표준 수단이다(후속). 같은 이유로 `features/auth/flow.ts:58` `restoreSession`(앱 시작 복원)도 409에서 null이 되어 동시에 연 두 번째 탭이 anonymous가 된다. 이것은 R39b(auth feature 이전) 범위로 넘긴다.

### Low
- **L1. 401과 재시도 사이에 활성 조직이 바뀌면 원래 요청(쓰기 포함)이 새 조직 토큰으로 다시 나간다.** `baseQuery.ts:58-66`. 재현: tokA(t1)로 `POST /v1/customers` → 401 응답 직전에 setSession(tokB, t2) → 재시도가 `Bearer tokB`로 나가 201. `current !== sent`면 그 토큰을 그대로 쓰기 때문이다. 기존 클라이언트도 refresh가 서버의 현재 active tenant 토큰을 주므로 같은 문제가 있었다. 시간 창이 ms 단위라 위험은 낮다. 수정 제안: 보낼 때 `me.user.id`·`activeTenantId`를 기록하고 재시도 직전 값과 다르면 재시도 없이 401을 돌려준다(1줄 비교 + 테스트 1건).
- **L2. 토큰 없이 보낸 요청의 401(sent === null)도 refresh를 부른다.** `baseQuery.ts:63`. 로그아웃 뒤 남은 컴포넌트가 RTK 질의를 하면 refresh 실패 → `clear()`(인자 없음)가 실행되어 `endedBy:'logout'`이 null로 덮인다. 그러면 다음 로그인 때 홈이 아니라 직전 화면으로 간다. status가 `unknown`이면 `restoreSession`의 직접 refresh와 겹쳐 1회용 회전이 경합할 수 있다(지금은 RequireAuth가 로딩 화면으로 막고 있어 도달할 수 없다). 수정 제안: `sent === null`이면 reauth하지 않는다(토큰이 없으면 갱신할 대상도 없다). 또는 `status !== 'authenticated'`면 건너뛴다.
- **L3. NO_REAUTH가 엔드포인트 이름 기준이다.** `baseQuery.ts:22`. feature가 `injectEndpoints`로 다른 이름의 토큰 발급 호출(예: `/v1/me/active-tenant`)을 만들면 목록을 빠져나간다. `unauthorized` 코드 조건과 재시도 1회 상한 덕분에 재귀나 무한 반복은 없다(재현 확인). 하지만 "재시도로 토큰을 바꿔치기하지 않는다"는 의도는 깨진다. 수정 제안: 이름 대신, 또는 이름과 함께 URL(`/v1/auth/`, `/v1/me/active-tenant`, `/v1/devices/first`, `/v1/devices/*/use`)로 판정한다. 아니면 R39 템플릿 체크리스트에 "토큰 발급 엔드포인트는 생성물 이름을 그대로 쓴다"를 넣는다.
- **L4. `/v1/public/*`가 baseApi에 들어오지 못하게 막는 장치는 codegen 필터 하나뿐이다.** 수정 제안(R39b done_when 보강 가능): data-layer 테스트에 "generated.ts에 `/v1/public` 0건, `features/sign/**`에서 baseApi·generated import 0건" 정적 단언을 추가한다.

### Info
- **Info-1(④ 판정 방식)**: 운영 번들에 `window.__REDUX_DEVTOOLS_EXTENSION__`·`_COMPOSE__` 참조가 각 2건 남는다. RTK `configureStore` 모듈이 최상위에서 평가하기 때문이며, R47.md 결정 4의 설명과 실측이 일치한다. 연결 여부는 `devTools` 옵션이 결정하고 운영 기본값은 false다. done_when ④의 대안 조건(store 테스트 devTools=false)으로 PASS 처리하는 것은 타당하다. R71에서 ④를 재확인할 때도 같은 기준(번들의 `devTools:…??!1` + 테스트)을 쓰도록 REFACTOR_PLAN R71 행에 한 줄 적어 두기를 권장한다(문자열 grep 0은 불가능).
- `sessionActions.patch`는 임의의 session 필드를 덮어쓰는 액션이다. 호환 `setState` 전용이고 운영 코드 사용처는 0이다. R71 삭제 계획 그대로 둔다.
- `features/sign/api.ts:2`가 `platform/api`(index.ts)에서 `ApiError`를 import한다. 이제 index.ts가 `state/store`를 import하므로 `/sign` 진입에서도 store 싱글턴이 만들어진다. 요청이 baseApi를 타지 않아 보안 영향은 없다. R39b에서 sign이 `platform/api/client`를 직접 import하게 하면 결합이 풀린다.
- 민감 엔드포인트(`/v1/customers/{id}/sensitive` 등)의 생성물은 기본 `keepUnusedDataFor`(60초)를 따른다. 현재는 쓰는 곳이 없다. R39a done_when("민감 엔드포인트 캐시 0 설정 테스트")과 G5 ②가 다룬다.
- `refreshSession`은 진행 중 결과를 처음 부른 쪽의 dispatch에만 반영한다. 앱은 store가 하나라 문제가 없고, 테스트에서 store를 여러 개 쓰는 경우에만 의미가 있다.
- R47.md "남은 이슈"의 fetchBaseQuery 상대 URL 제약(테스트에서 절대 baseUrl 필요)은 R39 테스트 하네스에 전달할 사항이다.

## 수정 요청 요약
1. (권장, 이번 또는 바로 다음 커밋) M1: `refreshSession`에서 409 `refresh_superseded`는 1회 지연 재시도, 네트워크 오류는 clear하지 않음, clear는 401일 때만. 테스트 2건을 추가한다. 재검토는 refresh.ts와 해당 테스트만 보면 된다.
2. (권장, 같은 커밋 가능) L1 재시도 전 사용자·조직 동일성 확인, L2 `sent === null`이면 reauth 생략. 각 1~2줄과 테스트 1건씩이다.
3. (후속 TASK에 전달) L3·L4는 R39a·b done_when·체크리스트에 넣는다. `restoreSession`의 409 처리는 R39b에서, R71 ④ 판정 기준 문구는 architect가 맡는다.

## 재검토 — 2026-11-22

- 범위: `front/web/src/platform/api/{refresh,baseQuery}.ts`, `front/web/test/data-layer.test.ts`(새 describe 6건), `code/R47.md` "반박 검토 반영 — 2026-11-22"
- 판정: **PASS**(M1·L1·L2 해소, 새 High·Medium 0건)

### 실행 검증
- `npx vitest run front/web/test/data-layer.test.ts --testTimeout=60000`: **22/22 통과**. `pnpm --filter @bozone/web typecheck` 통과. eslint(대상 3개 파일) 0건, prettier check 통과.
- 스크래치 vitest 6건으로 경계 사례를 직접 확인했다(모두 현재 코드에서 기대대로 동작, 임시 파일 삭제함).
  1. 동시 3건이 각각 다른 시점에 합류해도(1건은 409 재시도 지연 중) refresh는 총 2회(최초 + 재시도 1회)였고 3건 모두 성공했다. **inflight가 재시도까지 하나의 promise**임을 확인했다(`refresh.ts:39`의 `refreshWithRetry()` 전체가 inflight다).
  2. 409 재시도 지연 중에 로그아웃(`clear('logout')`)한 뒤 재시도가 200을 받아도 **토큰이 되살아나지 않는다**(`setAccessToken` anonymous 무시). 원 요청도 다시 나가지 않는다(`sameOwner`가 false라 401을 그대로 돌려준다). `endedBy:'logout'`도 유지된다.
  3. 같은 상황에서 재시도가 401이면 `clear()`가 `endedBy`를 null로 덮는다. coder가 "남은 이슈"에 적은 내용과 같다(아래 L5).
  4. L1의 refresh 경로(`current === sent`에서 refresh하는 도중 조직이 바뀜)에서도 재시도하지 않는다. 비교 위치가 두 경로 공통인 `baseQuery.ts:73-74`이기 때문이다.
  5. **me 미로드**(토큰만 있고 status unknown, me null): `sameOwner`가 `undefined === undefined`로 참이라 정상 재시도한다. before.me가 null이고 now.me가 로드된 경우는 재시도하지 않는 보수적 실패라 안전하다. 세션 clear 뒤에는 `current === null`(69행)이나 `sameOwner` false에서 먼저 반환되므로 오동작 경로가 없다.
  6. 502는 clear하지 않고 null을 돌려준다. 409지만 code가 superseded가 아니면 재시도 없이 clear한다. refresh 라우트에는 그런 409가 없어 실제 영향은 없다.

### 결정 검토
- "5xx·네트워크 오류는 clear하지 않음, clear는 401 또는 재시도 후 409": 타당하다. 서버 `/refresh`는 DB 오류도 401(쿠키 제거)로 돌려주므로 세션이 실제로 끝나는 경우는 모두 401로 잡힌다. 5xx 동안에는 세션이 남지만 요청마다 refresh가 최대 1회 나가고 재시도도 1회로 제한되므로 루프가 생기지 않는다.
- 재시도 지연 300~1000ms 무작위: 탭 간 동시 재시도를 흩어 놓는 효과가 있어 적절하다. `refreshRetry`를 변경 가능한 export로 둔 것은 테스트용 접점이다. 운영 코드 사용처는 0이므로 허용한다.

### 새 테스트의 돌연변이 검출력
- 잡는 것: 재시도 제거(M1 성공 테스트), 재시도 무제한(409 두 번 테스트의 `toHaveBeenCalledTimes(2)`), 네트워크 오류 clear(M1 네트워크), `sameOwner` 삭제(L1), `sent === null` 가드 제거(L2), 지연 범위 이탈.
- 놓치는 것(Low, L6):
  - "ApiError면 무조건 clear"로 바꾸는 돌연변이. 5xx 테스트가 없다.
  - 재시도를 inflight 밖으로 빼는 돌연변이. 409 재시도 중 동시 합류 테스트가 없다.
  - `sameOwner` 비교를 `current !== sent` 분기에만 두는 돌연변이. L1 테스트는 토큰 교체 경로만 다룬다.
  - 위 1·4·6 사례를 각각 1건씩 추가하면 닫힌다.

### 지적
- **L5**(이월, 낮음): refresh 대기·재시도 중 로그아웃한 뒤 refresh가 401이면 `endedBy:'logout'`이 null로 덮인다. 그러면 다음 로그인이 홈 대신 직전 화면으로 간다. 보안 영향은 없다. 수정 제안: `sessionSlice.clear` reducer가 이미 anonymous이고 payload가 없으면 기존 `endedBy`를 유지한다(1줄 + 테스트). R39b로 넘겨도 된다.
- **L6**: 위 돌연변이 공백 3건. 테스트 3건을 추가하자는 제안이다. 차단 사유는 아니다.
- **Info**: 409 재시도 지연(최대 1초)만큼 "refresh와 로그아웃이 서버에서 경합하는 창"이 넓어진다. 원래 있던 경합이고, 클라이언트 상태는 위 2에서 확인했듯 되살아나지 않는다. 서버 측 정합성(logout이 회전된 쿠키 계열을 함께 폐기하는지)은 R37(auth) 반박 검토 범위다.

### 수정 요청 요약(재검토)
- 필수 없음. 권장: L6 테스트 3건, L5 reducer 1줄(이번 커밋 또는 R39b).
