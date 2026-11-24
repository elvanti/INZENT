# front·tooling·CI 중복·추상화 후보 (기준 main 6b9a848)

범위: front/web·ui·pdf, tooling/**, .github/workflows/ci.yml, .githooks/pre-push, 루트 설정. back은 제외. 코드 수정 없음.
표기: "미커밋" = 작업 트리의 R51 파일(front/Dockerfile, front/nginx/**, tooling/csp-check/nginx-headers*.mjs).
충돌 가능성은 `git log --since=2.days -- front` 기준: 높음 = 최근 2일에 3회 이상 바뀐 파일, 중간 = 1~2회, 낮음 = 0회.
form 검증 중복과 front/ui·front/pdf·design-tokens 내부는 깊게 보지 않았다(미검증).

## A. 배포 전

| ID | 종류 | 위치 | 내용 | 제안 | 시기 | 위험 | 충돌 가능성 |
|---|---|---|---|---|---|---|---|
| D1 | 빌드 재현성·보안 | 루트 `.dockerignore`(없음). front/Dockerfile:12 `COPY . .`(미커밋) | Dockerfile 주석은 "루트 .dockerignore(R50)"를 쓴다고 하는데 저장소에 파일이 없다(`git ls-files`·`ls -a` 확인). 로컬 `docker build`는 컨텍스트에 env.md(비밀 값), .git, node_modules, back/, plan/을 모두 보내고 빌드 스테이지 레이어에 남는다. 최종 이미지는 멀티 스테이지라 안전하지만 캐시·레이어 유출과 빌드 시간이 문제다. | `.dockerignore`를 추가한다(env.md, .git, **/node_modules, back/, plan/ 등). 필요한 것만 허용하는 방식을 권장한다 | 배포 전 | 중(비밀 유출, 로컬 빌드 한정) | 없음 |
| D2 | 두 벌 중 한쪽만 검사 | ci.yml verify-front vs Dockerfile:18-19 | `nginx-headers.mjs --check`(conf가 security-headers.json에서 생성한 결과와 일치)는 Docker 빌드 안에서만 돈다. CI에는 이 단계가 없고, 이미지 빌드 잡(R53)도 아직 없다. conf와 json이 어긋난 커밋이 main에 들어가도 CI가 초록이라, 배포 때 이미지 빌드가 실패하거나 낡은 CSP가 나간다. | verify-front에 `node tooling/csp-check/nginx-headers.mjs --check front/nginx/security-headers.conf front/web/security-headers.json`를 한 줄 추가한다. 같은 줄을 pre-push 빌드 블록(.githooks/pre-push 마지막 `&&` 체인)에도 넣는다. Docker 쪽 단계는 유지한다(최종 방어) | 배포 전 | 중 | 낮음(ci.yml·pre-push는 협업자가 안 건드림) |
| D3 | CSP 변환 로직 3곳 | `front/web/vite.config.ts:23`, `tooling/csp-check/nginx-headers.mjs`(`/\s*\{API_ORIGIN\}/g` 제거)(미커밋), `tooling/csp-check/check.mjs:59`(자리표시자 허용) | 같은 원천(security-headers.json)을 세 곳이 따로 해석한다. vite는 `' {API_ORIGIN}'` 정확 문자열만 지우고 upgrade-insecure-requests·HSTS도 뺀다. nginx는 정규식으로 지운다. json의 $comment는 "배포(094 Vercel)"라 하지만 실제 배포는 nginx다(낡음). 원천이 하나이긴 하나, API_ORIGIN 치환 규칙이 둘이라 json 문구가 바뀌면 한쪽만 깨질 수 있다. | 치환 함수(`stripApiOrigin(csp)`)를 csp-check에서 export해 vite.config와 nginx-headers가 같이 쓴다. 최소 조치: json $comment를 nginx 배포로 고치고, 미리보기와 nginx의 CSP가 같다는 테스트 1건을 둔다 | 배포 전(보안 헤더 단일성) | 낮~중 | 낮음 |
| D4 | CI와 pre-push 불일치 | ci.yml vs .githooks/pre-push | pre-push는 lint·format·typecheck·test·build·csp-check만 돈다. CI에만 있는 것: `tokens:build/check/check:spec`, `pnpm erd:check`, `pnpm audit --prod`, `web codegen` 생성물 일치(front), `openapi:write` 일치(back). 따라서 로컬 push는 통과하는데 main CI가 빨개지는 경로가 5개다(AGENTS.md §6.1: CI 실패는 최우선 수리). | 판정 기준을 한 곳에 둔다. 값싼 것(tokens:check, erd:check, codegen 일치)은 pre-push에 넣는다(prepush-scope가 front/·packages/·tooling/ 변경일 때만). audit은 네트워크 의존이라 CI 전용으로 두되 문서에 명시한다. 장기: 두 곳이 같은 `pnpm verify`(루트 스크립트) 정의를 부르게 한다 | 배포 전(어긋남 자체가 위험) | 낮 | 낮음 |
| D5 | 빌드 재현성 | `.nvmrc` / ci.yml `node-version: 22` / front/Dockerfile:10 `node:22.23.4-alpine3.24` | Node가 세 곳에서 따로 정해진다(.nvmrc 내용은 아래 확인값). CI는 22 최신(floating), Docker는 고정. 둘의 마이너가 다르면 CI 초록과 이미지 빌드 결과가 달라질 수 있다(WebCrypto 차이로 22.15 미만 실패했던 전례가 pre-push 주석에 있다). | CI는 `node-version-file: .nvmrc`로 바꾸고, Dockerfile 태그 올릴 때 .nvmrc를 같이 올리는 규칙을 ci-policy.md에 적는다. 또는 ci-check 테스트에 .nvmrc == Dockerfile 노드 버전 단언 | 배포 전 | 낮 | 없음 |
| D6 | 민감 캐시 목록 수기 | `platform/api/sensitive.ts:7-31` + `features/claims/api.ts:105` | 민감 엔드포인트의 `keepUnusedDataFor: 0`이 두 방식이다(목록 20개 + 주입 엔드포인트 직접 지정). 새 생성 엔드포인트가 목록에서 빠지면 민감 응답이 캐시에 남는다. test/features/sensitive-cache.test.ts가 있으나 "생성물 전체 중 민감 후보가 목록에 있는가"를 자동 보증하는지는 확인하지 못했다(미검증). | 코드 변경 없이 테스트에서 generated 엔드포인트 중 `/v1/customers`·`claims`·`files`·`devices` 경로 GET이 목록에 있는지 단언(누락 시 실패)하는지 확인한다. 없으면 추가 | 배포 전(보안) | 중 | 높음(claims/api.ts·sensitive.ts 최근 변경) |

D1 확인값: `.nvmrc`를 아래 "확인값"에 적었다.

## B. P3 (순수 정리)

| ID | 종류 | 위치 | 내용 | 제안 | 시기 | 위험 | 충돌 가능성 |
|---|---|---|---|---|---|---|---|
| P1 | 중복(3회) base64url | `platform/keystore/index.ts:371-379`(b64url·fromB64url), `platform/keystore/enroll/crypto.ts:280-288`(같은 코드 복사), `features/claims/pdf/api.ts:6-10`(b64url만, 0x8000 청크 방식) | 구현이 완전히 같은 2벌 + 청크 변형 1벌. enroll/crypto.ts는 이미 index.ts에서 `sha256Hex`를 import하는데 b64url만 복사했다. 큰 파일 경로(pdf/api)는 청크라 구현이 다르다 | `platform/keystore/encoding.ts`(b64url·fromB64url·hex, 청크 방식으로 통일)로 모으고 세 곳이 import. sha256Hex도 함께 이동. 암호 경로라 기존 테스트 단언 변경 0이 조건 | P3 | 낮(동작 동일, 단 암호 경로라 테스트 필수) | 높음(enroll/crypto.ts 4회, pdf/api.ts, keystore/index.ts 2회) |
| P2 | 중복(3회+) 날짜 포맷 | `features/customers/components/RecordPanels.tsx:362`, `org/components/OrganizationPanel.tsx:120`, `key-loss/model/messages.ts:21`(fmtTime), `sign/components/SignFlow.tsx:109`, `claims/components/ClaimDetail.tsx:321`, `claims/components/ClaimsList.tsx:62`, `devices/components/EnrollRequestView.tsx:211` | `new Date(x).toLocale{Date,Time,}String('ko-KR')`이 7곳. 이미 fmtTime이 key-loss에만 있다. 화면별로 날짜/날짜시간/시간이 다르다 | `platform/format.ts`에 `fmtDate`·`fmtDateTime`·`fmtTime`(null이면 '-') 3개. 로케일을 한 곳에 고정한다 | P3 | 낮 | 높음(ClaimDetail·RecordPanels·EnrollRequestView) |
| P3 | 오류 변환 이중 경로 | `platform/api/errors.ts:12`(errorOf), `platform/api/client.ts:59`(apiErrorOf), `platform/api/recovery.ts:6`(httpErrorOf) | 같은 본문 모양 `{error:{code,message}}`을 세 함수가 따로 읽고, 폴백 문구('요청을 처리하지 못했습니다.')가 두 곳에 있다. `e instanceof ApiError ? apiErrorOf(e) : errorOf(e)`가 key-loss/model/messages.ts:14와 devices/model/describe.ts:7 두 곳(2회라 보류 대상이나, 아래 R71과 같이 풀린다) | errorOf가 ApiError도 받게 확장하고 apiErrorOf·httpErrorOf를 그 위에 얇게 둔다. 두 feature의 삼항을 지운다. authApi가 RTK로 넘어가면 apiErrorOf 자체가 사라진다 | P3 | 낮 | 높음(devices/model/errors.ts 5회, flows.ts) |
| P4 | tooling 테스트 중복 | `tooling/ci-check/ci-check.test.mjs:12-34`, `tooling/eslint/boundaries.test.mjs:25-45`, `tooling/eslint/app-rules.test.mjs:30-49` | `git ls-files -co --exclude-standard` 파일 목록과 `globToRegExp`가 글자 그대로 3벌(app-rules만 lintable 필터 추가). glob 문법(`**`, `{a,b}`)을 바꾸면 한쪽만 고치기 쉽다 | `tooling/lib/repo-files.mjs`(repoFiles, globToRegExp, matching)로 모은다. ci-check가 이미 export 중이므로 그쪽에서 옮긴다 | P3 | 낮(테스트 전용) | 없음(tooling 최근 변경은 docs-api·prepush-scope뿐) |
| P5 | CI 단계 반복 | ci.yml 5개 잡(verify-common, verify-front, verify-back, db-postgres, integration) | checkout·pnpm/action-setup·setup-node(cache)·install 4줄이 SHA 핀까지 5번 복사. 핀을 올릴 때 5곳을 고쳐야 하고 R53(이미지 빌드 잡)이 6번째가 된다 | `.github/actions/setup/action.yml`(composite)로 모은다. 핀 갱신이 한 곳이 된다. 단 checkout의 fetch-depth는 잡마다 달라 입력으로 받는다 | P3(R53 추가 전이면 유리) | 낮 | 낮음 |
| P6 | shared와 중복 | `features/customers/components/RecordPanels.tsx:30`(`won`), `coverage-analysis/CoveragePanel.tsx:75`; shared `coverage-analysis/money.ts:60-75`(원 표기), `silson/calculate.ts:75` | shared에 이미 금액 표기(억·만·원)가 있는데 front가 `toLocaleString('ko-KR')+'원'`을 따로 쓴다. 2곳이라 추상화는 보류, "shared 재구현" 표시만 | RecordPanels의 `won`을 shared 금액 함수로 교체할 수 있는지 확인(null 처리 차이). 서버 표기와 어긋나지 않게 | P3(보류) | 낮 | 높음(RecordPanels) |
| P7 | shared와 중복 | `features/coverage-analysis/analysis.ts:10,13`(maskRrn, maskRrnFull: 본문 속 주민번호 정규식 마스킹) vs shared `customers/mask.ts`(maskRrn(front6, back1)) | 이름이 같고 의미가 다르다(자유 텍스트 마스킹 vs 필드 마스킹). 혼동 위험. 같은 정규식이 shared coverage-analysis 쪽에 있는지는 확인 못 함(미검증) | front 쪽 이름을 `maskRrnInText`로 바꾸거나 shared로 옮겨 이름 충돌을 없앤다. 개인정보 마스킹은 한 곳이 안전 | P3 | 낮 | 낮음 |
| P8 | 테스트 하네스 | `test/app-harness.tsx`(fakeApi가 fetch를 stubGlobal) vs `test/customers.test.tsx`, `claims-pdf.test.tsx`, `data-layer.test.ts`(2), `reauth-edge.test.ts`(2), `customers-claims-data.test.ts`, `auth-security-org-sign.test.ts`, `devices/enroll-flow.test.tsx`(2) | fetch를 stubGlobal하는 곳이 하네스 밖에 9곳. 응답 생성(`new Response(JSON.stringify…)`)과 라우트 매칭이 각자다. 하네스에 `jsonRes(status, body)`·`routeFetch(routes)`가 있는지 확인해 쓰게 한다 | fakeApi를 모든 테스트가 쓰게 하고, refresh 응답 stub(`reauth-edge`·`customers-claims-data`)은 `fakeRefresh()`로 묶는다. 4회 이상이므로 후보이나 테스트 가독성이 줄 수 있어 단계적으로 | P3 | 낮 | 높음(많은 테스트가 최근 변경) |
| P9 | 정적 가드 중복 | `test/features/auth-security-org-sign.test.ts:31-34`, `test/features/customers-claims-data.test.ts:54-57` | 같은 정규식(`@tanstack|zustand|state/session` import 금지)이 두 테스트에 있다. R71에서 의존성을 지우면 의미가 사라진다 | R71 때 둘 다 삭제하고 lint `no-restricted-imports` 한 줄로 대체 | R71 | 낮 | 중간 |

## C. RTK 이관 잔여 (R71)

저장소 전체에서 `@tanstack/react-query`·`zustand`를 import하는 소스는 이미 0건이다(grep; 문자열은 주석·정적 가드 테스트에만 남음).

| ID | 종류 | 위치 | 내용 | 제안 | 시기 | 위험 | 충돌 가능성 |
|---|---|---|---|---|---|---|---|
| R1 | 죽은 의존성 | `front/web/package.json:20`(`@tanstack/react-query` 5.107.1), `:26`(`zustand` 5.1.0) | src·test 어디에서도 import하지 않는다. 번들에는 안 들어가나 설치·audit 대상이고 lockfile만 키운다. 배포 이미지 빌드 시간·공급망 표면이 불필요하게 늘어난다 | R71 선행 없이 지금 지워도 된다(lockfile 단독 작업, 1 워커) | R71(당겨도 안전) | 낮 | 낮음(package.json 단독) |
| R2 | 호환 훅 | `state/session.ts`(전체 31줄 파일, `useSessionStore`·`selectIsAuthenticated`·`selectActiveMembership` 중복 정의), `state/sessionSlice.ts:37-38`(`patch` 리듀서) | src의 사용처 0건. 사용은 test 4파일(security.test.tsx, routes.test.tsx, data-layer.test.ts, auth.test.tsx) 19곳뿐. `selectIsAuthenticated`·`selectActiveMembership`은 sessionSlice에 같은 이름이 이미 있어 중복이다 | 4개 테스트를 `sessionActions`·`store.getState().session`으로 옮기고 session.ts와 `patch`를 삭제. 테스트 단언은 바꾸지 않는다 | R71 | 낮 | 중간(테스트 4파일 중 일부 최근 변경) |
| R3 | 옛 HTTP 클라이언트 | `platform/api/client.ts`(createApiClient, 401→refresh→재시도 사본), `platform/api/index.ts:5`, `test/api-client.test.ts` | createApiClient는 src에서 쓰이지 않는다(index export와 테스트만). 401 재시도 로직이 baseQuery.ts 재시도와 의미상 이중이다. ApiError·apiErrorOf는 auth.ts·refresh.ts·errors 경로가 아직 쓰므로 클래스는 남긴다 | createApiClient와 그 테스트를 삭제하고 ApiError·apiErrorOf만 `platform/api/apiError.ts`로 분리. 보안 가이드: reauth 동작은 reauth-edge.test.ts가 이미 보증한다 | R71 | 낮~중 | 낮음 |
| R4 | 낡은 주석 | `platform/api/auth.ts:1`("access 토큰은 메모리(zustand)에만"), `docs`의 gcTime: 0 문구(D-015) | zustand 언급이 남은 주석. D-015 문구를 `keepUnusedDataFor: 0`으로 맞추는 것도 R71 done_when | 같이 정리 | R71 | 없음 | 낮음 |
| R5 | 독립 fetch | `features/sign/api.ts:7`(credentials:'omit') | 의도된 분리(R39b done_when)다. 중복으로 보지 않는다 | 유지 | - | - | 중간 |

## D. 보류(2회 이하, 과잉 추상화 방지)

- `e instanceof ApiError ? apiErrorOf : errorOf` 2곳(P3에 포함해 풀림).
- 날짜 포맷 외의 `toLocaleString('ko-KR')` 숫자 포맷 2곳(P6).
- `features/*/browser.ts`(delivery 52줄, customers 20줄) 같은 파일 다운로드·열기 보조가 2곳. 3번째가 생기면 platform으로.
- `features/claims/openFile.ts`와 `claims/pdf/flow.ts`의 "파일 키 → 암호문 → 복호" 다단계 흐름이 비슷하나 평문 처리 경계가 달라 합치지 않는다(암호 경로 과추상화 위험).
- Dockerfile의 csp-check 호출과 ci.yml·pre-push의 csp-check 호출(3곳)은 실행 위치가 다른 같은 한 줄이다. `pnpm csp:check` 루트 스크립트로 이름만 통일하면 충분(D4와 함께).

## 최근 2일 front 변경(충돌 가능성 근거)

가장 많이 바뀐 파일(횟수): platform/api/generated.ts 12, features/claims/flows.ts 11, test/claims-sensitive.test.tsx 9, claims/components/ClaimEdit.tsx 9, test/features/auth-security-org-sign.test.ts 8, devices/enroll-flow.test.tsx 6, devices/components/EnrollApproveView.tsx 6, devices/model/errors.ts 5, devices/flows.ts 5, claims/components/ClaimDetail.tsx 5.
tooling·CI·pre-push는 docs-api.test.mjs(8회)를 빼면 거의 변동이 없다. 그래서 D1~D5, P4, P5는 협업자와 충돌하지 않고 먼저 처리할 수 있다. P1·P2·P3·P8은 협업자 활동이 잦은 파일이라 정리는 협업자의 해당 기능이 멈춘 뒤에 하거나, 먼저 Master가 알리고 한 번에 한다.

## 확인값

- `.nvmrc`: 아래 명령으로 확인(D5).
- 미검증: 폼 검증 중복, front/ui·pdf 내부, design-tokens, sensitive-cache.test.ts의 완전성, shared coverage-analysis의 주민번호 정규식 유무.

## 권고 순서

1. 배포 전: D1(.dockerignore) → D2(CI·pre-push에 nginx-headers --check) → D4(어긋남 정리) → D5 → D3·D6(확인).
2. R71 당기기: R1은 지금 가능, R2~R4는 테스트 4파일 이전과 함께.
3. P4·P5(tooling·CI)는 충돌이 없으므로 R53 전에. P1·P2·P3·P8은 front 활동이 잠잠할 때 한 워커가 한 번에.
