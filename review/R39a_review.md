# R39a 검토 — front feature 정리 1 + RTK 이전(customers, claims)

- 대상(미커밋): `front/web/src/features/{customers,claims}/**`, `front/web/src/pages/{Customers,CustomerForm,CustomerDetail,Claims,ClaimEdit,ClaimDetail}Page.tsx`, `front/web/src/platform/api/baseQuery.ts`(L3 `NO_REAUTH_URL`만), `front/web/test/{app-harness.tsx,claims.test.tsx,features/customers-claims-data.test.ts}`, `code/R39a.md`
- 제외: 같은 트리의 다른 워커(T1-1) 변경 — `back/api/**`, `docs/api/**`, `tooling/docs-api-check/**`, `generated.ts`의 기기 등록 엔드포인트 추가분. 이번 실행에서 tsc 오류는 없었으므로 원인 구분이 필요한 상황은 생기지 않았다.
- 기준: REFACTOR_PLAN.md R39a 행(491행)·§4.4, ARCHITECTURE.md §4·§5(A4, injectEndpoints·enhanceEndpoints, tagTypes 집약, 보안 제약), plan/decisions.md D-015(→D-041), REFACTOR_PLAN D-053 G3·G5(605·607행), review/R47_review.md L3·L4, code/R39a.md 결정 1~8
- 검토자: code-reviewer(opus, 읽기 전용) / 2026-11-22

## 판정: **FAIL** (High 1, Medium 3, Low 7, Info 5)

FAIL 사유는 H1 하나다. 이 TASK가 파일을 옮기면서 `tooling/eslint/app-rules.test.mjs`(허용 목록 실효성 검사)가 빨갛게 됐고, 그래서 pre-push 전체 검사를 통과할 수 없다. 고칠 범위는 허용 목록 7줄 삭제와 상한 한 줄이다(이 TASK 파일 영역 밖이라 Master 승인이 필요하다). 코드 자체의 설계 품질은 양호하다. G5 ①(평문·DEK·CryptoKey가 store·액션·캐시에 들어가지 않음), ③(테넌트 전환·로그아웃 뒤 캐시 잔존 없음), 기존 테스트 단언 변경 0, 청구 목록 쿼리 키 보존을 실측으로 확인했다. H1을 고치고 M1~M3을 같은 커밋이나 바로 다음 커밋에서 처리하면 PASS로 볼 수 있다.

## 실행 검증
- `npx vitest run front/web --testTimeout=60000`: **13/13 파일, 95/95 통과**(115초).
- `npx vitest run tooling/eslint`: **1 실패 / 136**. `app-rules.test.mjs:189` "허용 목록의 파일은 모두 존재하고 … 아직 그 규칙을 위반한다"에서 `front/web/src/features/customers/RecordPanels.tsx: expected false to be true`가 난다(H1). code/R39a.md의 "tooling 포함 289 통과"는 현재 트리와 맞지 않는다.
- `pnpm --filter @bozone/web typecheck`: 통과. `npx eslint front/web`: 0건. `prettier --check`(대상 파일 전부): 통과.
- `pnpm --filter @bozone/web build`(tsc + vite build, PWA): 성공(500kB 청크 경고는 기존부터 있던 것). `tooling/csp-check/check.mjs dist`: 통과(9개 파일). 번들에서 `localStorage`·`redux-persist` 0건이고, `devTools:e.devTools??!1`을 확인했다.
- 운영 빌드 헤드리스 스모크: `vite preview --configLoader runner`(setsid)와 가짜 API(127.0.0.1:18080, refresh·me·customers·claims 등)를 띄우고 chromium `--no-sandbox` 래퍼로 `/customers`, `/customers/:id`, `/customers/new`, `/claims`, `/claims/:id`, `/claims/new` 6개 경로를 열었다. 모두 기대 텍스트가 보였고 pageerror·console.error는 0건이었다. 가짜 API 로그에서 고객 상세 패널의 청구 요청이 `GET /v1/claims?tab=all&limit=10&offset=0&customerId=…`로, 기존 순서 그대로 나가는 것을 확인했다. preview·가짜 API·브라우저 프로세스는 모두 종료했다(잔존 0).
- 스크래치 RTK 실측 3건(스크래치 디렉터리에 둠, 저장소 파일 변경 없음):
  1. 썽크에서 `dispatch(endpoint.initiate()).unwrap()`로 실행한 mutation은 응답이 `state.api.mutations`에 남는다. `addInPersonSignature` 응답의 `signerName:"홍길동"`이 계속 남는 것을 확인했다(M1).
  2. `readSensitive` 뒤 `api.queries`는 비어 있다(`subscribe:false` + `keepUnusedDataFor:0`). 평문은 썽크의 반환값으로만 나온다.
  3. `updateCustomer`가 진행 중일 때 활성 조직을 전환(setSession → resetApiState)하고 응답을 늦게 풀어도 `getCustomer` 캐시가 다시 생기지 않는다(`updateQueryData`는 없는 항목을 만들지 않음). `recipientKeys`는 `initiate`를 구독 해제하지 않아 항목이 남는다(L1).
- 허용 목록 실측(스크래치 스크립트, 테스트와 같은 방식): 없는 파일 3개(a1 `RecordPanels.tsx`·`consents.ts`, a4 `RecordPanels.tsx`), 위반이 사라진 파일 4개(`ClaimEditPage`·`ClaimsPage`·`CustomerFormPage`·`CustomersPage`). 이 7개를 지우면 22개가 남는다.

## 기준별 확인 (통과 항목)
- **① G5 평문 경로**: 진료 메모·주민번호 평문은 `customers/flows.ts`의 썽크 지역 변수와 `CustomerDetail.tsx` `SensitivePanel`의 `useState`에만 있다. 언마운트할 때와 "가리기"를 누를 때 버린다. 요청 본문(`putCustomerSensitive`)에는 봉투와 `dataKey`(`{id, generation, wraps}`, 래핑된 DEK만, `platform/keystore/index.ts:144`)만 들어간다. 원본 DEK와 CryptoKey는 keystore 밖으로 나오지 않는다. 첨부·종이 동의서·서명 PNG 평문 바이트는 썽크 인자로만 전달되고(썽크는 액션 객체가 아니므로 devtools와 serializableCheck를 거치지 않는다), 액션 `meta.arg`에는 암호문(`uploadFileBytes`)만 실린다. 파일 이름은 보내지 않는다.
- **② keepUnusedDataFor 0**: 생성물의 민감 응답 query를 전부 대조했다. 이 feature가 쓰는 민감 query 11개(listCustomers, getCustomer, getCustomerSensitive, listPolicies, listRelations, customerConsents, listClaimsPage, getClaim, listAttachments, listSignatures, listSigningLinks)는 모두 0이다. 생성물에 있지만 쓰지 않는 민감 query(`listClaims`, `getFileKey`, `getSignatureStroke`, `downloadFileContent`)는 기본값이다(L2). 참조 데이터(`listInsurers`, `listConsentDocuments`, `getFeatures`, `recipientKeys`=공개키)는 기본값이 타당하다.
- **③ 캐시 잔존**: `state/store.ts:10-18`의 `resetApiOnSessionChange`가 clear와 사용자·조직 변경 때 `resetApiState`를 부른다. 늦게 도착한 mutation의 `updateQueryData`는 캐시를 되살리지 않는다(실측 3). 하네스의 `renderApp`도 매번 리셋한다.
- **④ G3**: 기존 테스트 파일 diff는 `claims.test.tsx` import 2줄과 `app-harness.tsx`(Provider·리셋·`Request` 보정·`fakeApi` 입력 확장)뿐이다. 단언 변경은 0이다. 하네스는 R39a 파일 영역(`test/features/**`) 밖이지만 테스트 기반 수정이라 수용한다(Info-1).
- **⑤ L3**: `NO_REAUTH_URL`(`baseQuery.ts:44-49`)은 생성물에서 accessToken을 발급하는 응답 6개(login, loginMfa, totpStepUp, switchTenant, registerFirstDevice, useDevice)와 `/v1/auth/*` 전부를 덮는다. 이름 판정과 OR로 묶어 보수적이다. 쿼리스트링과 origin을 떼고 비교하는 것도 맞다. T1-1의 새 enrollment 엔드포인트는 토큰을 발급하지 않으므로 제외 대상이 아니다.
- **⑥ A4·순환**: customers → claims(index) 한 방향이고, claims는 customers를 import하지 않는다. feature 내부도 index를 거치지 않고 상대 경로로 참조해 순환이 없다. 4개 page는 조합만 한다(5~12줄). page 2개(ClaimDetail·CustomerDetail)의 sign·security 깊은 import는 R39b 의존으로 남는다(M3).
- **⑦ 동작**: 청구 목록 키는 보존된다(`listClaimsPage`, 실측). 업로드 바이트는 `uploadFileBytes`(octet-stream, `bytes.slice().buffer`)로 보내고, `claims.test.tsx`가 암호문 복호화로 검증한다. 무효화 대응은 구 `invalidateQueries`·`setQueryData` 전부를 tags와 `updateQueryData`로 1:1로 옮겼다(전이 → Claim LIST로 고객 패널 갱신 포함).

## High
- **H1. 허용 목록 검사 실패로 pre-push가 막힌다.** `tooling/eslint/legacy-allowlist.mjs:13,14,17,18,21,22,34`. 재현: `npx vitest run tooling/eslint` → `app-rules.test.mjs:189` 실패. 원인: R39a가 `RecordPanels.tsx`·`consents.ts`를 옮기거나 지웠고, page 4개의 위반을 없앴는데 목록은 그대로다. 같은 파일의 상한 검사(`assertWithinCap(...) === MAX_ENTRIES`)도 정확히 일치해야 한다. 수정: a1에서 `features/customers/RecordPanels.tsx`, `features/customers/consents.ts`, `pages/ClaimEditPage.tsx`, `pages/ClaimsPage.tsx`, `pages/CustomerFormPage.tsx`, `pages/CustomersPage.tsx`를, a4에서 `features/customers/RecordPanels.tsx`를 지우고(a4 키는 빈 배열이나 삭제) `MAX_ENTRIES = 22`로 바꾼다(실측: 남는 22개는 모두 아직 위반). 이 파일은 R39a 파일 영역 밖이므로 Master가 승인하고 같은 커밋에 넣는다. code/R39a.md "검증"의 tooling 통과 문구도 바로잡는다.

## Medium
- **M1. 썽크로 실행한 mutation의 응답이 store에 계속 남는다(D-015·G5 ② 취지 위반).** `claims/flows.ts:30,40,53,82,106`, `customers/flows.ts:62,92`. `dispatch(x.initiate(arg)).unwrap()`은 `reset()`을 부르지 않으므로 `state.api.mutations[requestId].data`가 로그아웃이나 조직 전환 전까지 남는다. 실측으로 `addInPersonSignature` 응답의 `signerName`(서명자 실명)을 확인했다. `addAttachment` 응답(첨부 목록), `putCustomerSensitive`(hasRrn·hasMedicalNote), `recordConsent`·`registerFile` 응답도 같은 경로로 쌓인다. 같은 데이터를 주는 `listSignatures`·`listAttachments`는 0으로 막아 놓았는데 mutation 쪽으로 새는 셈이다. 개발 모드에서는 devtools에도 보인다. 훅 mutation은 언마운트할 때 리셋되고, 구 코드(직접 fetch)는 아예 보관하지 않았으므로 이 TASK에서 생긴 회귀다. 수정: 썽크의 mutation은 `initiate(arg, { track: false })`로 실행한다(결과를 slice에 기록하지 않음, `onQueryStarted`의 `updateQueryData`는 그대로 동작). 아니면 `const p = dispatch(...); try { return await p.unwrap() } finally { p.reset() }`로 감싼다. `customers-claims-data.test.ts`에 "흐름 실행 뒤 `api.mutations`가 비어 있다"는 단언을 1건 추가한다.
- **M2. 민감 캐시 0이 모듈 로드 부수효과에 기대고, 테스트가 이를 가린다.** `claims/components/ClaimEdit.tsx:20`은 `generatedApi.useListCustomersQuery`·`useGetCustomerQuery`를 쓴다. 그런데 이 두 엔드포인트의 `keepUnusedDataFor: 0`은 `customers/api.ts`가 로드되어야 적용된다. claims는 customers를 import하지 않으므로(결정 2) claims만 로드되는 경로(향후 lazy route나 code-split)에서는 고객 응답이 60초 캐시된다. 지금은 `routes.tsx`가 모든 page를 정적으로 import해서 실제로는 적용된다. 하지만 테스트(`customers-claims-data.test.ts:11-13`)가 두 feature를 직접 import하므로 이 의존이 깨져도 잡지 못한다. 수정(택1): (a) 민감 엔드포인트의 `keepUnusedDataFor: 0`을 `platform/api`의 한 모듈(예: `platform/api/sensitive.ts`, baseApi 옆)에서 enhance하고 store가 import하게 한다. 이렇게 하면 결정 1의 tagTypes 집약(L4)과 함께 풀린다. (b) baseApi 기본값을 0으로 두고 참조 데이터만 늘리는 기본 거부 방식으로 바꾼다. 어느 쪽이든 테스트는 feature import 없이 단언하게 한다.
- **M3. done_when "해당 파일 허용 목록 0" 미충족(R39b로 이월).** `pages/ClaimDetailPage.tsx:3-4`(`features/sign/roles`·`SignaturePad`), `pages/CustomerDetailPage.tsx:3`(`features/security/StepUp`)은 아직 a1 위반이라 목록에 남는다. 결정 5(page가 주입)는 R39b가 sign·security index를 만들기 전까지 쓸 수 있는 최선이므로 구조 판단은 수용한다. 다만 R39a 행의 done_when을 그대로 충족하지는 못한다. Master가 "2개는 R39b 완료 시 삭제"로 이월을 기록하고 R39b done_when에 해당 2개 항목과 `SigningUi`·`ensureStepUp` prop 철거를 명시하기를 요청한다.

## Low
- **L1. `recipientKeys` 구독 누수.** `claims/flows.ts:30`, `customers/flows.ts:46`. `initiate({ownerUserId}, {forceRefetch:true})`가 구독을 추가하고 해제하지 않아 항목이 세션 동안 남는다(실측). 공개키라 기밀성 영향은 없지만 업로드할 때마다 구독이 쌓인다. 수정: `readSensitive`처럼 `{ subscribe: false, forceRefetch: true }`를 쓴다.
- **L2. 쓰지 않는 생성 민감 query가 기본 60초 캐시.** `generated.ts`의 `listClaims`, `getFileKey`, `getSignatureStroke`, `downloadFileContent`. 지금 사용처는 0이지만 다음 작업자가 `generatedApi.useListClaimsQuery`를 쓰면 그대로 캐시된다. M2의 (a)나 (b)로 함께 막거나, claims api에서 `listClaims: { keepUnusedDataFor: 0 }`이라도 덧붙인다.
- **L3. 고객 삭제 직후 삭제된 고객을 다시 조회.** `customers/api.ts:22-27`. `deleteCustomer`가 `{Customer, id}`를 무효화하므로 아직 마운트된 `CustomerDetail`의 `getCustomer`가 다시 요청되고 404를 받는다(구 코드는 목록만 무효화했다). 화면이 바로 이동해서 사용자 영향은 작지만 요청이 하나 더 나가고, 서버 조회 감사가 붙으면 실패한 조회가 기록된다. 수정: 무효화를 `LIST`로만 하고, 필요하면 `onQueryStarted`에서 해당 상세 캐시를 지운다.
- **L4. tagTypes 분산(결정 1)이 ARCHITECTURE §5 "tagTypes는 baseApi.ts 한 곳"과 다르다.** `claims/api.ts:10`, `customers/api.ts:10`. 충돌 회피라는 이유는 타당하다. R39b 뒤 집약 TASK(R71 또는 architect)를 REFACTOR_PLAN에 한 줄 남겨 추적되게 한다.
- **L5. 공용 오류 변환·Flow 타입이 claims에 있다.** `claims/model/errors.ts`, `claims/flows.ts:15`. customers의 컴포넌트 4개가 오류 문구 하나 때문에 `../../claims`에 의존한다. R39b도 같은 것이 필요하므로 `platform/api`(errorOf)와 `state/store`(AppThunk)로 올린다(code/R39a.md 남은 이슈와 같은 의견).
- **L6. 타입 우회.** `customers/flows.ts:59-65`. `body`를 `Record<string, unknown>`로 만든 뒤 `as { version: number }`로 캐스팅해 생성 타입 검사가 꺼진다. `PutCustomerSensitiveApiArg['body']`로 직접 조립한다. `CustomerFields`(`customers/model/types.ts:20-33`)도 `CreateCustomerApiArg['body']['fields']` 별칭으로 바꿀 수 있는지 확인한다(수기 타입 금지).
- **L7. L4 정적 단언이 좁다.** `customers-claims-data.test.ts:78-82`. sign에서 `baseApi`·`platform/api/generated`·`react-redux` 문자열만 막는다. reauth 래퍼 `api`(`platform/api/index.ts:16`)나 `state/store` import는 통과한다. 현재 sign은 index에서 `ApiError`만 가져오므로 위반은 없다. R39b에서 sign이 `platform/api/client`를 직접 import하게 바꾼 뒤 "sign은 `platform/api/client`·`platform/keystore` 외 platform·state import 0"으로 좁힌다. L3 단언에도 "생성물에서 accessToken을 내는 엔드포인트의 URL이 모두 `NO_REAUTH_URL`에 맞는다"는 드리프트 검사를 하나 추가하기를 권장한다.

## Info
- **Info-1**: `test/app-harness.tsx` 수정은 R39a 파일 영역 밖이지만 G3(단언 변경 0)을 지킨다. `OriginRequest` 보정은 테스트에서만 쓴다.
- **Info-2**: 결정 3(`listClaimsPage`)·4(`uploadFileBytes`)·6(`location.search`)·7(`currentData`)·8(CSS 복사)은 수용한다. `claims.module.css`와 `customers.module.css`는 머리 주석 말고 내용이 같다. 공용 스타일 위치는 R71에서 정리한다.
- **Info-3**: `errorOf`는 `FETCH_ERROR`·`PARSING_ERROR`(문자열 status)를 모두 "네트워크" 문구로 바꾼다. 구 `apiErrorOf`와 문구 수준의 차이일 뿐 판정과는 무관하다.
- **Info-4**: 썽크 흐름이 `selectSession(getState()).me!`로 시작할 때 tenantId를 고정한다. 흐름 도중 조직을 전환하면 뒤 요청은 새 토큰으로 나간다(구 코드와 같은 동작, 서버의 `assert_dek_owner`가 막는다).
- **Info-5**: `issueSigningLink` 응답의 `link`(토큰 URL)는 패널이 마운트된 동안 훅 mutation 상태와 `useState`에 있다. 언마운트하면 리셋된다(구 동작과 같음).

## 수정 요청 요약
1. (H1, Master 승인 필요) `legacy-allowlist.mjs`에서 7개 항목을 지우고 `MAX_ENTRIES = 22`로 바꾼다. code/R39a.md 검증 문구를 고친다. 그 뒤 `npx vitest run tooling/eslint`를 다시 돌린다.
2. (M1) 썽크 mutation을 `track:false`나 `reset()`으로 바꾸고, `api.mutations`가 비어 있다는 단언을 추가한다.
3. (M2·L2) 민감 `keepUnusedDataFor: 0`을 platform 한 곳(또는 기본 거부)으로 옮기고, feature import 없이 테스트한다.
4. (M3) page 2개의 허용 목록 이월을 기록하고 R39b done_when을 보강한다.
5. (L1·L3·L5·L6·L7) 같은 커밋이나 R39b에서 처리한다.

## 재검토 — 2026-11-22

- 범위: code/R39a.md "검토 반영" 표의 항목(H1·M1·M2·L1·L2·L3·L6). 대상 파일은 `tooling/eslint/legacy-allowlist.mjs`, `front/web/src/platform/api/sensitive.ts`(신규), `front/web/src/state/store.ts`(import 1줄), `front/web/src/features/{customers,claims}/{api,flows}.ts`, `front/web/test/features/{sensitive-cache,flows-mutations,customers-claims-data}.test.ts`. 같은 트리의 `generated.ts`·`back/**` 변경은 T1-2 것이라 범위 밖이다. 다만 R39a 코드가 현재 generated.ts 위에서 tsc를 통과하는 것은 확인했다.
- 판정: **PASS** (H1·M1·M2 해소. 새로 나온 High·Medium 0, Low 1, Info 3)

### 실행 검증
- `npx vitest run front/web tooling --testTimeout=60000`: **22 파일 / 295건 통과**. `tooling/eslint`의 허용 목록 검사도 통과했다. 실행 중 `organization.test.tsx`의 worker가 기동 시간 초과로 뜨지 못해("Failed to start forks worker", 다른 워커의 back 테스트와 CPU 경합. 알려진 로컬 현상) EXIT 1이 났고, 이 파일이 skipped 1로 잡혔다. 단독으로 다시 돌려 **4/4 통과**를 확인했다.
- `pnpm --filter @bozone/web typecheck`: 통과(T1-2가 재생성한 현재 generated.ts 기준). `npx eslint front/web`: 0건. `pnpm --filter @bozone/web build`: 성공.
- 운영 빌드 헤드리스 스모크(`vite preview --configLoader runner` + 가짜 API + chromium `--no-sandbox`): 6개 경로(`/customers`, `/customers/:id`, `/customers/new`, `/claims`, `/claims/:id`, `/claims/new`) 모두 기대 텍스트가 보였고 pageerror·console.error는 0건이었다. 청구 목록 요청 순서(`tab=all&limit=10&offset=0&customerId=…`)도 그대로다.
- 프로세스 정리: `setsid`가 fork하면서 기록한 PID와 실제 vite PID가 달랐다. 그래서 실제 PID(`vite.js preview`)로 다시 종료했고, 포트 4173·18080 응답이 없고 해당 프로세스도 0개임을 확인했다. 지난 검토에서 preview가 남은 원인도 이것이다. 그때 확인할 때 grep 패턴을 `vite preview`로 썼는데 실제 argv는 `vite.js preview`라 잡히지 않았다. 검토자 쪽 절차 실수였다.

### 항목별 확인
- **H1 해소**: 허용 목록에서 7개 항목을 지웠고(a4 키 삭제 포함) `MAX_ENTRIES = 22`다. 지난 검토의 실측 목록과 일치하고 `app-rules.test.mjs`도 통과한다. `app-rules.mjs:64`가 `LEGACY[rule] ?? []`로 읽으므로 a4 키를 지워도 안전하다.
- **M1 해소**: 썽크 안 mutation 6곳(registerFile, uploadFileBytes, addAttachment, addInPersonSignature, putCustomerSensitive, recordConsent)이 모두 `{ track: false }`로 바뀌었다. `track`은 mutation slice 기록에만 영향을 준다. 그래서 `onQueryStarted`(첨부 `updateQueryData`)와 `invalidatesTags`(서명 목록 갱신)는 그대로 동작하고, `claims.test.tsx` 통과로도 확인된다. `flows-mutations.test.ts`는 대면 서명 흐름 뒤 `api.mutations`가 비어 있고 상태 직렬화에 서명자 이름이 없음을 단언한다.
- **M2·L2 해소**: `platform/api/sensitive.ts`가 생성 민감 query 14개(쓰지 않던 4개 포함)에 `keepUnusedDataFor: 0`을 걸고, `state/store.ts`가 이를 import한다. 훅을 쓰려면 Provider와 store가 있어야 하므로 feature 로드 순서와 무관하게 적용된다. A4(state → platform)도 지킨다. `sensitive-cache.test.ts`는 feature를 import하지 않고 검증한다. 생성 엔드포인트 이름이 바뀌면 `definitionOf`가 undefined를 받아 테스트가 실패하므로 드리프트도 잡힌다. feature 쪽에는 주입 엔드포인트 `listClaimsPage`의 0만 남았다.
- **L1 해소**: `recipientKeys`는 두 흐름 모두 `{ subscribe: false, forceRefetch: true }`를 쓴다.
- **L3 해소**: `deleteCustomer`는 `Customer LIST`만 무효화하고, 단언은 `customers-claims-data.test.ts:40-41`에 있다.
- **L6 해소**: `putCustomerSensitive` 본문을 `PutCustomerSensitiveApiArg['body']`로 조립해 `as` 캐스팅이 없어졌다.
- **이월(M3·L4·L5·L7)**: code/R39a.md "이월" 절에 R39b·R71 대상으로 기록돼 있어 수용한다. M3의 page 2개는 현재 허용 목록 22개 안에 있다.

### 새 지적
- **Low-R1** `platform/api/sensitive.ts:24`: `as never` 때문에 엔드포인트 이름의 타입 검사가 꺼진다. 테스트가 드리프트를 잡기는 하지만, `SENSITIVE_ENDPOINTS`에 `satisfies readonly (keyof typeof generatedApi.endpoints)[]`를 붙이면 tsc 단계에서 잡힌다. R39b나 R71에서 처리해도 된다.
- **Info-R1** `flows-mutations.test.ts:31`: RTK 2는 `state.api.subscriptions`를 지연 동기화하므로 이 단언은 약하다. 테스트 제목의 "queries가 비어 있다"도 실제로는 단언하지 않는다(`recipientKeys`는 공개키라 기본 캐시에 남아도 문제없다). 코드는 `subscribe:false`로 맞게 고쳐져 있으므로 판정에는 영향이 없다.
- **Info-R2** T1-2 생성물의 `listEnrollmentRewrap` 응답에는 `wrappedDek`가 들어 있다. 지금은 사용처가 없다. front에서 쓰기 시작하는 TASK(R39b 또는 기기 등록 화면)에서 `SENSITIVE_ENDPOINTS`에 추가해야 한다. 같은 성격의 `getDeviceEnrollment`도 같이 판단한다.
- **Info-R3** 전체 실행에서 worker 기동 시간 초과가 재현됐다(CPU 경합). pre-push 시점에는 다른 워커의 테스트와 겹치지 않게 돌리기를 권장한다.
