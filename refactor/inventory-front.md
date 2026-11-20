# 프론트엔드 기능 전수 조사 (apps/web + packages/ui + packages/design-tokens)

조사일 2026-11-20. 사실 조사만(계획 아님). 근거는 `apps/web/src/**` 직접 열람. "미확인"은 열어 보지 못한 것.
조사 방식 제약: 실행·빌드는 하지 않음(읽기 전용). 페이지 내부 JSX 전체를 정독하지는 않았고 import·api 호출 grep과 핵심 파일 정독으로 확인함.

## 1. 화면·기능 목록

라우터: react-router 8.5.1 `BrowserRouter` + `<Routes>`(`apps/web/src/app/routes.tsx`). 가드는 `RequireAuth`(미인증 -> /login, 활성 조직 없음 -> /select-tenant), `PublicOnly`(세션 확인 중 대기만).
API 경로는 모두 `/v1` 아래(`authApi`는 `${base}/v1${path}`, `api`는 baseUrl=`${VITE_API_BASE_URL}/v1`).

| 라우트 | 페이지 | feature 폴더 | 호출 API (메서드 경로) | 사용 심볼 |
|---|---|---|---|---|
| `/sign` (공개, 로그인·세션 복원과 무관) | SignPage | features/sign | POST `/v1/public/sign/{open,verify,keys,submit}` (토큰은 본문, `credentials:'omit'`) | shared `ENC_FIELD_TYPE_IDS`; ui `Button, Notice, TextField`; keystore `encryptBytesForRecipients, sha256Hex, envelopeBytes`; SignaturePad |
| `/login` | LoginPage | features/auth | POST `/auth/login`, `/auth/login/mfa` | ui; flow `completeLogin`; localDeviceId |
| `/signup` | SignupPage | - | POST `/auth/signup` 후 `/auth/login` | ui |
| `/forgot-password` | ForgotPasswordPage | - | POST `/auth/password-reset/request` | ui |
| `/reset-password` (#token= fragment) | ResetPasswordPage | - | POST `/auth/password-reset/confirm` | ui; `fragmentToken` |
| `/invite` (#token= fragment) | InvitePage | - | POST `/auth/invitations/accept` (Bearer) | ui `Notice` |
| `/select-tenant` | SelectTenantPage | - | POST `/me/active-tenant`, GET `/me` | ui; `ROLE_LABELS` |
| `/` | HomePage | - | 없음(roleCan으로 메뉴 가림) | shared `roleCan`; ui `Notice` |
| `/customers` | CustomersPage | features/customers | GET `/customers?...` | shared `maskPhone`; ui |
| `/customers/new`, `/customers/:id/edit` | CustomerFormPage | features/customers | POST `/customers`, PATCH `/customers/:id`, PUT/POST `/customers/:id/sensitive` (암호문), GET `/recipient-keys` | shared `validateCustomerInput, ENC_FIELD_TYPE_IDS`; keystore `encryptFieldsForRecipients` |
| `/customers/:id` | CustomerDetailPage | features/customers | GET `/customers/:id`, DELETE, GET `/customers/:id/sensitive`(복호화용 wraps), `/customers/:id/policies`(GET/POST), DELETE `/policies/:id`, `/customers/:id/relations`(GET/POST), DELETE `/customers/:id/relations/:rid`, GET `/me/features` | shared `maskPhone, CLAIM_*_LABELS`; ui `MaskedText, SensitiveField, Dialog`; keystore `decryptEnvelopes`; StepUp |
| `/claims` | ClaimsPage | features/claims | GET `/claims?tab&customerId&limit&offset` | shared `CLAIM_LINE_LABELS, CLAIM_STATUS_LABELS, CLAIM_TAB_LABELS, CLAIM_TABS` |
| `/claims/new`, `/claims/:id/edit` | ClaimEditPage | features/claims | POST `/claims`, PATCH `/claims/:id`, PUT `/claims/:id/targets`, GET `/insurers?line=` | shared `CLAIM_ACCIDENT_TYPE_LABELS, CLAIM_LINE_LABELS`, 템플릿 엔진 `buildRenderModel/parseTemplate`; ui 폼 컴포넌트 |
| `/claims/:id` | ClaimDetailPage | features/claims, features/sign | GET `/claims/:id`, POST `/claims/:id/status`, GET/POST `/claims/:id/signatures`, POST `/files` + PUT `/files/:id/content`(암호문 바이너리), GET `/recipient-keys`, 첨부 GET/POST/PUT order/DELETE `/claims/:id/attachments[...]`, 비대면 링크 POST/GET `/claims/:id/signing-links`, POST `/signing-links/:id/revoke` | shared `CLAIM_*`/`SIGNING_LINK_STATUS_LABELS`; `@bozone/pdf countPdfPages`; keystore 암호화; SignaturePad; 대면 서명 `inPersonSign.ts` |
| `/coverage` | CoveragePage | features/coverage-analysis | 없음(브라우저 내 계산, 메모리 상태만) | shared `analyzeCoverage, parseAndNormalizePolicy, SAMPLE_COVERAGE_MASTER, formatKoreanWon`; ui `MaskedText` |
| `/security` | SecurityPage | features/security | POST `/auth/totp/{setup,confirm,verify}`, GET `/devices`, POST `/devices/first`, POST `/devices/:id/use`, POST `/me/key-setup-ack` | ui |
| `/organization` | OrganizationPage | features/org | GET `/tenant/members`, PATCH `/tenant/members/:uid`, POST `/tenant/invitations`, GET/POST `/tenant/assistant-assignments`, POST `/tenant/assistant-assignments/revoke` | shared `roleCan`; ui |
| `*` (앱 레이아웃 안) | NotFoundPage | - | 없음 | - |

공통: AppLayout(헤더·로그아웃 -> POST `/auth/logout`), StepUp(TOTP 재인증 다이얼로그 -> POST `/auth/totp/verify`), ToastProvider(ui).

### 인증 흐름 (사실)
- access 토큰: zustand 메모리에만(`state/session.ts`), 저장소에 쓰지 않음. 새로고침 시 refresh로 복원.
- refresh 토큰: 서버가 심는 `__Host-rt` httpOnly 쿠키(JS 접근 불가). 모든 요청 `credentials:'include'`(공개 /sign만 `omit`). `__Host-` 접두사는 Secure·Path=/·Domain 없음 필요 -> 웹과 API가 **같은 출처**여야 동작(vite proxy 주석이 이를 명시).
- 부팅: `bootstrapSession()`이 POST `/auth/refresh` -> GET `/me` -> 기기 연결(`/devices/:id/use`). refresh는 1회용 회전이라 진행 중 요청을 공유(동시 호출 시 409 superseded).
- 401 처리: `createApiClient`가 1회 refresh 후 재시도, 실패 시 세션 clear.
- 로그인: password -> (mfaRequired이면 `/auth/login/mfa` code 또는 recoveryCode) -> `completeLogin`(me -> 조직 1개면 자동 전환, 여럿이면 선택, 선호 조직 우선) -> 로컬 기기 키 있으면 `useDevice`.
- 가입: signup 후 즉시 login. 재설정·초대 토큰은 URL fragment(`#token=`)로 받음(서버 로그 비노출 의도).
- TOTP: 설정(secret, otpauthUri)·확인(복구 코드 발급)·verify(step-up, 민감 읽기는 5분 내 mfaAt 필요).
- 로그아웃: `authApi.logout()` 후 session.clear('logout').

### 브라우저 암호화
- `platform/keystore/index.ts`가 유일한 암호 진입점(eslint로 다른 곳의 WebCrypto 직접 사용 금지 - 파일 주석 근거, 룰 자체는 미열람).
- 기기 키쌍: `extractable:false` CryptoKey를 IndexedDB(DB `bozone-keystore`, store `device`, keyPath userId)에 structured clone으로 보관. `navigator.storage.persist()` 요청. 브라우저가 지우면 키 분실(복구는 미결 N29·N31).
- 암호: `@bozone/crypto-core`(HPKE 기반, DEK 생성·wrap/unwrap, field envelope). 고객 주민번호·의료메모, 파일(첨부·서명 이미지)은 클라이언트에서 암호화 후 업로드. 서버는 암호문·wraps만 다룸.
- 고객 비대면 서명(/sign): 기기 키 없이 서버가 준 수신자 공개키들로 서명 이미지를 암호화 제출.
- 두 번째 기기 승인 흐름은 "준비 중"(`none_other` 상태).
- 서명 미리보기 증빙: `sha256Hex`(crypto.subtle 직접 사용 - keystore 파일 내).

## 2. CMS성 화면
**없다.** 관리자·콘텐츠 편집 라우트·컴포넌트 없음(src에서 admin/cms 검색 시 조직 역할 라벨 `admin`만 나옴). 조직 관리(/organization: 구성원 역할·초대·보조자 배정)가 가장 가까운 관리 기능이나 테넌트 내 권한 관리이지 CMS가 아님. SPECS.md는 "admin페이지는 web으로 완료될 예정"이라 명시하나 현재 구현 없음(미구현). 청구 템플릿은 CMS가 아니라 repo 루트 `data/claim-templates/*/v*.json`을 빌드 시 번들.

## 3. API 클라이언트 구조
- fetch 래퍼: `apps/web/src/platform/api/{client.ts,auth.ts,index.ts}`. React 비의존(RN 포팅 의도). 도메인별 호출 객체는 `features/*/api.ts`(claimsApi, customersApi 등), 공개 서명은 `features/sign/api.ts`가 자체 fetch.
- 래퍼가 3종: `api`(Bearer + 401 재시도), `authApi`(재시도 없음), `signApi`(공개, 무인증).
- **타입 출처: 직접 손으로 작성**. OpenAPI 생성 없음(검색한 범위에서 openapi/codegen 흔적 미발견). 요청·응답 타입(`ClaimDetail`, `Me`, `CustomerDetail` 등)은 `features/*/api.ts`·`platform/api/auth.ts`에 수기 인터페이스. `@bozone/shared`는 enum·라벨·검증·템플릿 엔진·RBAC 등 **런타임 값 + 일부 타입**을 공급(서버도 같은 패키지 import). 즉 응답 스키마가 서버 코드와 자동 동기화되지 않음.
- 베이스 URL: `import.meta.env.VITE_API_BASE_URL ?? ''`(빈 값 = 같은 출처 상대경로). 개발은 vite `server.proxy`: `/v1` -> `BZ_DEV_API ?? http://127.0.0.1:8080`, `changeOrigin:false`(Origin 유지로 서버 Origin 검사가 운영과 같게 동작).
- 인증: `Authorization: Bearer <access>` + refresh 쿠키(`credentials:'include'`). CORS 가정: 같은 출처 전제로 설계. 다른 출처(Vercel 웹 + 별도 API 도메인)로 갈 경우 `Access-Control-Allow-Credentials`와 정확한 Origin 허용이 필요하고, `__Host-rt` 쿠키는 크로스 사이트에서 SameSite 때문에 막힐 가능성 높음(추정; 서버 쿠키 SameSite 값은 미확인).
- 오류: `{ error: { code, message } }` 본문 규약(`apiErrorOf`).
- 단위 테스트 `apps/web/test/api-client.test.ts` 등 존재(fetchImpl 주입).

## 4. 워크스페이스 결합

web이 import하는 패키지(src 기준, 파일 수):

| 패키지 | src 사용 파일 | 비고 |
|---|---|---|
| `@bozone/ui` | 23 | 컴포넌트: AppHeader, Button, Badge, Checkbox, Dialog, Field, MaskedText, Notice, RadioGroup, Select, SensitiveField, TextField, Textarea, ToastProvider/useToast. 의존: design-tokens, Radix 4종, react peer |
| `@bozone/shared` | 19 (+ test 1) | 라벨·상수, `roleCan`, 청구 템플릿 엔진(`parseTemplate, buildRenderModel`), 고객 검증·`maskPhone`, `ENC_FIELD_TYPE_IDS`, 보장분석(`analyzeCoverage` 등), `formatKoreanWon`. 의존: zod 4.6.7. **api·jobs·crypto-core도 공유**(api 26파일 import) |
| `@bozone/crypto-core` | 1 (platform/keystore) | 의존: shared, @hpke/*. api도 사용 |
| `@bozone/pdf` | 1 (attachments.ts, `countPdfPages`) | 의존: pdf-lib, fontkit. 웹에서 쓰는 건 페이지 수 계산뿐 |
| `@bozone/design-tokens` | 2 (main.tsx의 `tokens.css`, vite.config.ts의 `tokens`) + ui 경유 | 생성물(tokens.css/json/ts) 커밋 방식, CI가 생성물 일치 검사 |
| `@bozone/db` | 0 | web 무관 |

워크스페이스 밖 결합: `features/claims/templates.ts`가 `import.meta.glob('../../../../../data/claim-templates/*/v*.json')`로 **repo 루트 `data/`를 직접 번들** (분리 시 가장 눈에 띄는 숨은 결합). `tsconfig.json`이 `../../tsconfig.base.json` 상속. 루트 eslint/prettier/vitest 설정 공유(루트 `vitest run`으로 web test 실행, 파일 미열람).

모든 워크스페이스 패키지는 `exports`가 `./src/index.ts`(TS 소스 직접 노출, 빌드 단계 없음). 따라서 front 저장소가 독립 빌드하려면 아래 중 하나가 필요(사실 기반 선택지, 결정 아님):
1. shared·crypto-core·pdf·ui·design-tokens를 제3의 패키지 저장소/레지스트리로 분리해 버전 배포(현재 컴파일 산출물 없음 -> dist 빌드 스크립트 신설 필요; 서버와 shared를 공유하므로 shared·crypto-core는 양쪽 의존).
2. 소스 복사(vendoring) - 서버와 shared 로직(RBAC, enum, 암호 envelope 포맷) 드리프트 위험. crypto-core는 서버-클라 envelope 호환이 필수라 복사에 가장 위험.
3. 모노레포 유지하되 web·api를 별도 패키지 그룹으로 분리(저장소 분리 요건을 충족하는지는 사용자 의도 확인 필요).
- 응답 타입은 수기라 분리 후에도 현상 유지는 가능. OpenAPI 생성 클라이언트 도입은 별도 작업(현재 없음).
- `data/claim-templates` JSON 공급 방식(복사/패키지 포함/API 제공) 결정 필요.
- `@bozone/ui`와 `design-tokens`는 front 전용으로 보임(api 의존 없음, 위 grep 기준) -> front 저장소로 이동 용이.

## 5. 빌드·배포
- 스크립트: `build` = `tsc --noEmit` + `vite build`(vite 8.3.8, rolldown 계열). 산출물 `apps/web/dist/`(index.html, assets/*.js·css, manifest.webmanifest, registerSW.js, sw.js, workbox-*.js, icon.svg). 순수 정적 파일, SSR 없음.
- 환경변수(VITE_*): `VITE_API_BASE_URL` 하나만 `vite-env.d.ts`에 선언·사용. 비-VITE: 빌드 설정의 `BZ_DEV_API`(dev 프록시 대상 전용, 번들 미포함).
- 정적 호스팅: 가능(Vercel/nginx/S3 등). 단 SPA 이므로 `/*` -> `index.html` fallback 필요(BrowserRouter, 딥링크 `/claims/:id`, `/sign`, `/invite#token`). `vercel.json`·Dockerfile·nginx 설정은 apps/web에 **없음**(루트 glob에서도 미발견; infra/ 디렉터리 내용은 `ls` 불가로 **미확인**).
- PWA: vite-plugin-pwa 2.0.0, `registerType:'autoUpdate'`, precache `**/*.{js,css,html,svg,woff2}`, `runtimeCaching: []`(API 응답 비캐시), `navigateFallbackDenylist: [/^\/api\//]`. 주의: 실제 API 경로는 `/v1`이라 denylist의 `/api/`는 API를 제외하지 못함(탐색 요청만 대상이라 실영향은 낮을 수 있으나 `/v1/...` 직접 탐색이 index.html로 응답될 여지 - 추정). manifest: start_url `/`, display standalone, 아이콘 svg 1종(PNG 없음).
- 서비스워커 스코프: 기본값(배포 루트 `/`). 서브패스 배포 시 start_url·base 조정 필요. sw.js·registerSW.js·manifest는 캐시 헤더를 no-cache(또는 짧게) 해야 autoUpdate가 동작(일반 지식).
- CSP: index.html에 CSP meta 없음, 헤더 설정도 web 쪽에 없음 -> 서버/호스팅이 부여해야 함. 컨테이너화 시 필요 허용: `connect-src`(API 출처, 같은 출처면 'self'), `script-src 'self'`(인라인 스크립트: vite-plugin-pwa가 registerSW.js를 외부 파일로 주입, index.html은 inline 없음), 스타일은 CSS Modules 번들 + 일부 JSX `style={}` 사용(예 routes.tsx Loading) -> `style-src` 에 'unsafe-inline' 또는 nonce 필요 가능(미검증), `worker-src 'self'`, `manifest-src 'self'`, `img-src 'self' blob: data:`(서명 이미지·첨부 미리보기 추정), WebCrypto·IndexedDB는 CSP 무관.
- 컨테이너화 시 고려: (a) 같은 출처 유지를 위해 nginx가 `/v1`을 api 컨테이너로 reverse proxy(쿠키 `__Host-rt`와 서버 Origin 검사 때문에 사실상 권장 구조), (b) 별도 도메인 분리 시 CORS·쿠키 SameSite·`__Host-` 재검토, (c) 빌드타임 상수라 `VITE_API_BASE_URL`은 이미지 빌드 시 고정 -> 런타임 주입 불가(기본 빈 값이면 불필요), (d) HTTPS 필수(WebCrypto·서비스워커·`__Host-` 쿠키 Secure 모두 secure context 요구; localhost 예외), (e) SPEC 배포 단계: 로컬 docker compose -> Lightsail 컨테이너 -> EC2·DB 분리. SPECS.md는 "vercel + EC2" 도 언급하므로 최종 호스팅이 Vercel이면 `/v1` rewrite(프록시)로 같은 출처 유지 가능한지가 쟁점.
- CI(`.github/workflows/ci.yml`): 단일 verify 잡이 lint/format/typecheck/test/tokens:build·check/`pnpm --filter @bozone/web build`/생성물 일치 검사를 모노레포 루트에서 수행. 분리 시 CI도 분할 필요.

## 6. 위험·미결
1. 서버와 shared·crypto-core 공유 계약이 소스 레벨 결합. 분리 후 버전 불일치 시 envelope/RBAC/enum 깨짐(특히 crypto-core). 계약 테스트 부재 여부는 미확인.
2. 응답 타입 수기 작성 -> 분리 후 api 변경이 컴파일 타임에 front로 전파되지 않음(현재도 마찬가지, shared 외 서버 타입을 import하는지 front 쪽은 없음).
3. `data/claim-templates` 루트 상대경로 glob 결합.
4. 쿠키(`__Host-rt`)·Origin 검사 때문에 front/api 출처 분리 시 인증 구조 영향. 서버 쿠키 SameSite·CORS 설정은 apps/api 소관이라 미확인.
5. SW `navigateFallbackDenylist: [/^\/api\//]`가 실제 경로 `/v1`과 불일치(위 추정).
6. `apps/web/README.md`가 낡음("개발 모드에서만 가짜 로그인", "/customers 준비 중" - 현재 구현과 불일치). 분리 시 문서 갱신 필요.
7. 두 번째 기기 승인·키 복구(N29·N31·N32) 미구현/미결 - 기능 범위 경계.
8. admin/CMS 미구현(SPECS는 web에 완성 예정이라 하나 아직 없음). 분리 시 admin을 front에 둘지 별도 앱으로 둘지 결정 필요.
9. 미확인: apps/web/test 전체 내용과 루트 vitest/eslint 설정, infra/·docs/infra 내용, 페이지별 JSX 세부, 서버 쿠키 속성, 테스트가 `data/` 또는 `@bozone/shared/fakes`에 의존하는지(web test grep 결과 shared 1건만 확인).
10. 도구 제한으로 `ls`·빌드·테스트 실행 불가였음 -> 모든 서술은 정적 열람 기준.
