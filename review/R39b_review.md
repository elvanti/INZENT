# R39b 검토 — front feature 정리 2 + RTK 이전 (auth·security·org·coverage-analysis·sign·page·app)

- 일자: 2026-11-22 / 검토: code-reviewer(opus), 독립 판단(이전 단계 통과 여부 미참조)
- 대상(미커밋): `code/R39b.md` 목록. `front/web/src/{features/{auth,security,org,coverage-analysis,sign,claims,customers},pages,app,state,platform/api/{errors,sensitive}}/**`, `front/web/src/main.tsx`, `front/web/test/**`(app-harness·claims·customers·organization·routes, 신규 `features/{auth-security-org-sign,reauth-edge}.test.ts`), `tooling/eslint/legacy-allowlist.mjs`
- 범위 밖: 같은 트리의 `back/**`·`docs/api`·`docs/erd`·`generated.ts`·`tooling/{docs-api-check,erd,form-layout}`(T2-2). 단 R39b가 현재 generated.ts 위에서 tsc 통과하는 것은 확인했다.
- 기준: REFACTOR_PLAN.md 491·492행(R39a·R39b done_when)·§4.4, ARCHITECTURE.md §4·§5, D-015(→D-041), D-053 G3·G5, code/R39a.md "이월"(M3·L4·L5·L7), review/R39a_review.md, review/R47_review.md(L5·L6), code/R39b.md 결정 1~5

## 판정: **PASS** (High 0, Medium 1, Low 5, Info 6)

done_when(R39a와 같음 + `/sign` 쿠키 없음·reauth 없음 테스트)을 모두 충족한다. 대상 파일의 `@tanstack/react-query`·`zustand` import 0(src 전체 0), front 허용 목록 0(실측 7 = MAX 7), 기존 테스트 단언 변경 0, build 성공, 운영 빌드 스모크 통과. R39a 이월 M3·L5·L7과 R47 이월 L5·L6도 처리됐다. L6 테스트 3건, L5, sign 격리 단언은 돌연변이로 실효성을 확인했다.
Medium 1건(M1)은 L7 드리프트 검사가 **union 응답 타입의 토큰 발급 엔드포인트를 놓친다**는 것이다(돌연변이 생존 실측). 지금은 런타임 공백이 없다(`login`은 `/v1/auth/` 규칙이 덮는다). 하지만 이월 요구 "드리프트 검사"의 목적을 절반만 달성하므로 이 커밋이나 바로 다음 커밋에서 정규식을 고치기를 권장한다(차단 사유 아님).

## 실행 검증

| 항목 | 결과 |
|---|---|
| `npx vitest run front/web tooling --testTimeout=60000` | 24 파일 통과, 1 skip(`tooling/form-layout` FORM_PREVIEW env 게이트, T2-2), 307 통과. `claims.test.tsx` 1건은 "Failed to start forks worker"(back 워커 vitest와 부하 겹침)였고, 단독 재실행에서 6/6 통과. 합계 **313 통과, 실패 0**(docs-api 실패는 현재 트리에서 재현되지 않음) |
| `pnpm --filter @bozone/web typecheck` | 통과(test 포함, 현재 T2-2 generated.ts 위에서) |
| `pnpm --filter @bozone/web build` | 통과. 번들 `localStorage`·`sessionStorage`·`redux-persist` 0, `credentials:"omit"` 1(sign), `devTools:e.devTools??!1`. tanstack 문자열 0 |
| `npx eslint front/web tooling` | 0건 |
| `prettier --check front/web/src front/web/test` | 통과. 단 `.prettierignore`의 `test/`가 `front/web/test`까지 제외하므로 test는 실제로 검사되지 않는다(Info-2) |
| 순환·A4 | 스크래치 스크립트(상대 import 그래프 SCC + 계층 역방향): src 85파일 **순환 0, A4 역방향 0**. feature 그래프: auth→security, org→auth, claims→sign, customers→{claims,security}. 비순환 |
| 돌연변이(스크래치 사본 `…/scratchpad/m`, 원본 무수정) | 10건 중 9건 검출, 1건 생존(아래 표) |
| 운영 빌드 헤드리스 스모크 | `vite preview`(4174) + 가짜 API(18081) + Chromium `--no-sandbox`. 익명: /login·/signup·/forgot-password·/reset-password#t·/sign#t 본문 OK. /invite는 /login으로 이동(기존 동작과 같음, InviteView는 이동 전 코드와 import만 다름). 로그인(쿠키 rt=1): / ·/security("2단계 인증")·/organization("이보조")·/coverage OK, **pageerror·console.error 0**. 같은 탭에서 세션이 살아 있는 채로 `/sign#t=`로 pushState 이동 → 화면 OK, 가짜 API 기록상 `/v1/public/sign/open` 2건 모두 **cookie=null, authorization=null**. 익명 console.error는 의도된 refresh 401 리소스 로그뿐 |
| 프로세스 정리 | vite 실제 PID(`vite.js preview`)·npm 래퍼·가짜 API 종료. 4174·18081 응답 없음 확인. 띄운 프로세스 0(남은 vitest는 back 워커 것) |

### 돌연변이 결과

| # | 돌연변이 | 결과 |
|---|---|---|
| M1 | `NO_REAUTH_URL`에서 `/v1/devices/first` 삭제 | 검출(드리프트 테스트) |
| M2 | 생성물에 **union 응답**(`= \n | {accessToken} | {pending}`)의 토큰 발급 엔드포인트 `/v1/devices/:id/promote` 추가, NO_REAUTH 미등록 | **생존** |
| M2b | 같은 엔드포인트를 단일 응답 + 여러 줄 `query` 포맷으로 추가 | 검출("URL을 못 읽음") |
| M3 | `sessionSlice.clear`의 L5 가드 제거 | 검출 |
| M4 | refresh 실패 시 "ApiError면 무조건 clear" | 검출(502 테스트) |
| M5 | 409 재시도를 inflight 밖으로 | 검출(동시 합류 테스트) |
| M6 | `sameOwner`를 `current !== sent` 분기에만 | 검출(refresh 중 조직 변경 테스트) |
| M7 | sign `credentials: 'include'` | 검출 |
| M8 | sign에 Authorization 헤더 주입 | 검출 |
| M9 | sign이 `state/store` import | 검출(L7 정적 단언) |

## 중점 항목 판단

1. **sign 격리**: `features/sign/api.ts`는 `credentials:'omit'` 독립 fetch이고, import는 `platform/api/client`(ApiError)와 `platform/keystore`(타입)뿐이다. 테스트(`auth-security-org-sign.test.ts:103-115`)는 세션이 있는 singleton store에서 401(`unauthorized` 본문, 즉 reauth 조건과 같은 본문)을 돌려도 fetch가 1회이고 omit이며 Authorization이 없음을 단언한다. M7·M8·M9로 실효성을 확인했다. 브라우저 스모크로도 같은 결과를 확인했다.
2. **auth**: 6개 View는 이동 전 page와 import·세션 접근 줄만 다르다(diff 실측). 로그인·가입·재설정·초대·조직 선택 로직은 그대로다. `useFinishLogin`은 `useAppDispatch` + `setSession`, `localDeviceId`는 security index에서 가져온다. 결정 1(authApi 독립 fetch 유지)은 타당하다. 토큰은 명시 인자로만 다니고, refresh.ts와 공유하며, 생성 훅을 쓰면 비밀번호·MFA 코드가 `mutations.originalArgs`에 남기 때문이다. 다만 ARCHITECTURE §5에는 sign만 예외로 적혀 있다(L3).
3. **security**: 결정 5(StepUp·device가 store 싱글턴 직접 사용)는 이전 호환 훅(`state/session.ts`)도 같은 싱글턴을 `useSyncExternalStore`로 읽었으므로 동작이 같다. 테스트 격리도 바뀌지 않는다(app-harness도 같은 싱글턴을 Provider에 넣는다). **G5**: TOTP 시크릿(`totpSetup`)·복구 코드(`totpConfirm`)·step-up 코드·MFA 복구 코드는 모두 authApi 독립 fetch → 컴포넌트 지역 state로만 가고, RTK store·캐시·mutations에는 들어가지 않는다. 그래서 `track:false`는 필요 없다. 생성물에 같은 엔드포인트 훅이 있어 다음 작업자가 쓰면 새는 경로는 L2로 남긴다.
4. **org(결정 2)**: 구성원·배정 응답(직원 이름·이메일·역할)은 D-015의 고객 민감 응답이 아니다. 로그아웃·조직 전환 때 `resetApiOnSessionChange`가 캐시를 비우므로 비민감 기본 수명 60초는 수용한다. hook mutation은 언마운트 때 제거되고, 응답(invitationId·expiresAt)에 비밀이 없다. 다만 react-query의 staleTime 0(재마운트 때 재조회)에서 RTK 기본(60초 안에는 재조회 없음)으로 바뀌었다(L4).
5. **R47 L5·L6**: L5 reducer 1줄과 테스트 2건, L6 3건 모두 M3~M6으로 실효성을 확인했다.
6. **L7 드리프트 검사**: 이름·URL 양쪽 검사와 URL 미파싱 감지는 작동한다(M1·M2b). union 응답은 놓친다(M1 지적).
7. **허용 목록**: `LEGACY` 실측 7(a1: back app.ts 1, a6: 6) = `MAX_ENTRIES` 7. 설정 수정 파일 diff는 setup 줄만 바뀌었다: QueryClientProvider·`queryClient.clear()` 제거, `signedIn/Out`을 slice 액션으로, routes StrictMode 렌더를 redux `Provider`로 감쌈. `expect` 변경은 0이다. src의 react-query·zustand import는 0이다. 남은 사용처는 test 4개 파일의 호환 훅 `useSessionStore`(auth·security·routes·data-layer)와 package.json 의존성이며, R71 대상이다.
8. **A4·순환**: 위 실행 검증 표. page는 전부 feature index만 import한다(정적 단언과 eslint a1 0건).

## 지적

### High
없음.

### Medium
- **M1. L7 드리프트 검사가 union 응답의 토큰 발급 엔드포인트를 보지 못한다.** `front/web/test/features/auth-security-org-sign.test.ts:75`의 `/export type (\w+)ApiResponse = ([\s\S]*?)(?=\nexport type )/`는 `=` 뒤 공백을 요구한다. codegen+prettier는 union 응답을 `ApiResponse =\n  | {...}`로 쓰므로 매치되지 않는다. 실측 결과 현재 `issuing`은 5개(loginMfa, totpStepUp, switchTenant, registerFirstDevice, useDevice)이고, 응답에 accessToken이 있는 `login`이 빠져 있다(R39a 검토가 센 6개와 다르다). 돌연변이 M2(union 응답 + 미보호 경로)가 생존했다. 지금 `login`은 `/v1/auth/` URL 규칙과 NO_REAUTH 이름에 모두 있어 런타임 공백은 없다. 하지만 "토큰 발급 엔드포인트를 모두 덮는지"라는 이월 목적에는 못 미친다. 수정: 정규식을 `ApiResponse =\s*([\s\S]*?)(?=\nexport type )`로 바꾸고, 센티널 `expect(issuing).toContain('login')`(또는 `toBeGreaterThanOrEqual(6)`)을 추가한다.

### Low
- **L1. URL 표가 엔드포인트 87개 중 76개만 읽는다.** 같은 파일 `:67-72`. 여러 줄 `query:` 포맷 11개(listCustomers, recipientKeys, verifyDeviceEnrollmentCode, confirmDeviceEnrollment 등)가 빠진다. 토큰 발급 엔드포인트라면 `:86`이 크게 실패하므로(M2b) 안전하다. 하지만 `:92`의 "/v1/auth/ 아래 모든 엔드포인트는 NO_REAUTH" 검사는 여러 줄 포맷의 새 auth 엔드포인트를 조용히 건너뛴다. 수정: `expect(urlOf.size).toBe(전체 build.* 개수)`를 추가하거나, 엔드포인트 블록 안의 첫 `url:`을 읽도록 파서를 넓힌다.
- **L2. 생성물의 비밀 취급 엔드포인트 훅이 무방비다.** `generated.ts`의 `useLoginMutation`·`useLoginMfaMutation`(recoveryCode)·`useTotpSetupMutation`(secret)·`useTotpConfirmMutation`(recoveryCodes)·`usePasswordResetConfirmMutation`·`useAcceptInvitationMutation`. 지금 사용처는 0이다(authApi 사용). 누가 쓰면 인자·응답이 `state.api.mutations`에 남는다(G5). 수정: 정적 단언 1건("src에서 위 생성 엔드포인트 이름 참조 0, authApi만 사용")을 `auth-security-org-sign.test.ts`에 추가한다.
- **L3. authApi 독립 fetch(결정 1)가 ARCHITECTURE §5에 예외로 적혀 있지 않다.** §5 보안 제약에는 `/sign`만 예외다. `platform/api/auth.ts`(토큰 발급·me·devices·logout은 명시 토큰 인자, RTK 미사용)를 두 번째 예외로 한 줄 적거나, R71 결정 항목으로 넘긴다(Master/architect 몫).
- **L4. 조직 화면 재방문 때 재조회하지 않는다(동작 변화).** `features/org/api.ts:9-12`. 이전에는 react-query staleTime 0이라 재마운트 때 다시 받았다. 지금은 60초 안에 다시 들어와도 캐시를 쓴다. 다른 관리자가 바꾼 역할이나 수락된 초대가 최대 60초 늦게 보인다. 수정(택1): `listMembers`·`listAssistantAssignments`에 `refetchOnMountOrArgChange: true`를 쓰거나, 수용 사유를 code/R39b.md 결정 2에 적는다.
- **L5. 낡은 주석과 들여쓰기.** `features/customers/components/CustomerDetail.tsx:15` 주석이 "page가 함수로 넘긴다(공개 면 정리 전, R39b)"로 남아 있다. 이제 `useStepUp`을 직접 쓰므로 "재인증은 security 공개 면의 useStepUp으로 확인"으로 고친다. `front/web/test/organization.test.tsx:82` `as('owner');` 들여쓰기가 6칸이다(줄 삭제 뒤 남음, 4칸이어야 함).

### Info
- **Info-1** code/R39b.md "운영 빌드 산출물에 `__REDUX_DEVTOOLS_EXTENSION__` 0"은 사실이 아니다. 실측은 `__REDUX_DEVTOOLS_EXTENSION__`·`_COMPOSE__` 각 2건으로 R47 기준선과 같다(RTK 모듈 최상위 참조, review/R47_review.md Info-1). 연결 여부는 `devTools:e.devTools??!1` + `devtools.test.ts`로 판정하므로 결과는 같다. 보고 문구만 정정한다.
- **Info-2** `.prettierignore:11`의 `test/`는 gitignore 규칙상 하위 `front/web/test/`·`back/*/test/`까지 제외한다. 주석 의도("워크스페이스 밖 코드")가 루트 `test/`라면 `/test/`가 맞다. 그래서 L5의 들여쓰기도 검사에 걸리지 않았다. 범위 밖이므로 Master 판단에 맡긴다.
- **Info-3** §4.4 템플릿 부분 적용: `security/{StepUp.tsx,device.ts}`, `auth/{flow.ts,useFinishLogin.ts}`, `coverage-analysis/*`는 feature 루트에 남아 있다(기존 테스트 deep import 때문, 결정·남은 이슈에 기록). 테스트가 index로 옮겨 가는 R71에서 `components/`·`model/`로 옮기면 된다.
- **Info-4** StepUp·device의 싱글턴 직접 사용(결정 5)은 현재 동작과 같다. R71에서 security 테스트를 Provider로 감싼 뒤 StepUp은 `useStore.withTypes<AppStore>()`로, `registerThisDeviceFirst`는 claims·customers처럼 `Flow` thunk로 바꾸면 store 주입 일관성과 RN 포팅성이 좋아진다.
- **Info-5** tagTypes 분산(`org/api.ts:6` `addTagTypes`)은 R39a L4와 같다. R71 이월이 기록돼 있다.
- **Info-6** 범위: 행 정의(해당 feature·page·AppLayout) 밖의 `state/{store,sessionSlice}.ts`, `platform/api/{errors,sensitive}.ts`, claims·customers, legacy-allowlist 수정은 모두 R39a 이월(M3·L5·L7)과 R47 이월(L5)에서 요구한 것이다. `sensitive.ts`의 `as never` → `satisfies` 변경은 타입 안전성을 높이는 개선이다(오타 엔드포인트 이름이 tsc 오류가 됨).

## 수정 요청 요약
1. (권장, 이 커밋 또는 직후) M1: 드리프트 정규식 `=\s*` + `login` 센티널.
2. (권장) L1·L2: URL 파싱 개수 단언, 생성 auth 비밀 엔드포인트 사용 0 단언.
3. (선택) L4: 조직 조회 재마운트 재조회 또는 수용 기록. L5: 주석 1줄·들여쓰기 1줄.
4. (Master/architect) L3: ARCHITECTURE §5에 authApi 예외 한 줄. Info-1: code/R39b.md 문구 정정. Info-2: `.prettierignore` 범위 확인.
