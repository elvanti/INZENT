# TASK-103 refresh 쿠키·하위 도메인 조사 (P-8)

확인일 2026-11-11. 표기: [확인]/[추정]/[불명].

## 목적
웹(Vercel `app.`)과 API(AWS Lightsail `api.`)가 다른 호스트일 때 refresh 토큰 쿠키 설계, Safari ITP 제한 적용 조건, 웹뷰·로컬·프리뷰 처리.

## 핵심 발견

### 1. Safari ITP 규칙
- 서버가 설정한 쿠키는 **서드파티 CNAME 클로킹** 또는 **서드파티 IP 클로킹**으로 탐지되면 만료가 7일로 제한된다. 퍼스트파티 클로킹은 제한 없음 [확인 https://webkit.org/blog/11338/cname-cloaking-and-bounce-tracking-defense/ , https://webkit.org/tracking-prevention/ ]. CNAME 방어는 Safari 14/iOS 14부터 [확인].
- 판정 기준: 하위 도메인이 가리키는 CNAME(또는 IP)이 최상위 프레임 호스트의 CNAME과 다르고 퍼스트파티 도메인과도 다른 경우 [확인 CNAME; IP 세부 규칙은 문서에 상세 없음 → 불명].
- 본 설계: `app.`은 Vercel(CNAME 또는 A), `api.`는 Lightsail 정적 IP(A 레코드). **`api.`가 'IP 클로킹'으로 분류되어 7일 캡이 걸릴지는 [불명]** (문서가 '다른 IP면 캡'인지 '서드파티 IP인 경우만'인지 명시 안 함). scope-draft P-8의 우려와 동일. 실측 필요.
- 영향 범위 [추정]: refresh 쿠키는 회전 시마다 재설정되므로 7일 캡은 **7일 이상 비활성 사용자만** 재로그인시킨다(14일 TTL이 사실상 7일). 허용 가능한 열화.
- 스크립트 기록 쿠키·IndexedDB·localStorage는 7일 무상호작용 삭제, 홈 화면 웹앱은 면제 [확인 tracking-prevention]. → 기기 키(IndexedDB)와 refresh 쿠키의 수명 불일치 주의(P-1·P-2와 연계).
- 서드파티 쿠키는 Safari에서 전면 차단 [확인]. `app.`↔`api.`는 same-site(등록 도메인 동일)라 서드파티가 아님 [추정: 등록 도메인 기준 same-site].

### 2. 쿠키 속성 규칙 (MDN)
- `__Host-`: Secure, Path=/, **Domain 불가**(호스트 한정). `__Secure-`: Secure 필수, Domain 허용 [확인 https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie ].
- `Domain` 지정 시 모든 하위 도메인에 전송(과대 노출). 생략하면 host-only [확인]. 공용 접미사(public suffix)에는 Domain 설정 불가 [확인].
- Secure 쿠키는 localhost에서 http로도 설정 가능(브라우저별 차이 있음 [추정: Safari 동작 불명]).
- SameSite: Strict/Lax/None; None은 Secure 필요 [확인].
- Max-Age는 브라우저가 400일 상한을 둠 [추정, MDN 본문에 없음].

### 3. 권장 쿠키 속성 표 (`api.<도메인>`이 응답에 Set-Cookie, 요청은 `app.`에서 `fetch(..., {credentials:"include"})`)
| 속성 | 권장 | 근거 |
|---|---|---|
| 이름 | `__Host-rt` | Domain 없이 api 호스트 한정, Secure·Path=/ 강제 |
| HttpOnly | 예 | XSS의 토큰 읽기 차단 |
| Secure | 예 | |
| SameSite | **Strict** (same-site 요청이므로 `app.`→`api.` fetch에 전송됨) | CSRF 완화. Lax/None 불필요 [추정: same-site 기준] |
| Domain | 생략(host-only) | 하위 도메인 전체 노출 방지 |
| Path | `/v1/auth/refresh` 로 좁히면 `__Host-`(Path=/ 요구)와 충돌 → 둘 중 선택: `__Host-` 유지(Path=/) 또는 `__Secure-` + Path 좁힘 | MDN 규칙 [확인] |
| Max-Age | 14일 [제안], 회전 시 갱신 | Safari 7일 캡 가능성 [불명] |
| 보조 | 기기 `dev` 바인딩, 회전·재사용 탐지(D-024 유지) | |
- CSRF: (1) SameSite=Strict + (2) refresh 엔드포인트는 `Origin`/`Sec-Fetch-Site` 헤더 검증(허용 `https://app.<도메인>`만), (3) 커스텀 헤더 요구 + CORS preflight 강제(`Content-Type: application/json`), (4) 상태 변경은 access 토큰 Bearer 헤더(쿠키 인증 안 씀)로 CSRF 면역 [추정, 일반 모범 사례].

### 4. Vercel·로컬
- Vercel 프리뷰 URL은 `<project>-<hash>-<scope>.vercel.app`, 브랜치 URL은 `<project>-git-<branch>-<scope>.vercel.app`. Pro·Enterprise는 Preview Deployment Suffix로 `vercel.app`을 자체 도메인으로 교체 가능 [확인 https://vercel.com/docs/deployments/generated-urls ]. `vercel.app`이 Public Suffix List에 있는지 본 세션 [불명](일반적으로 등재 [추정]). 따라서 프리뷰에서 api 도메인과 공유 쿠키 불가 → 프리뷰는 `api.<도메인>`과 **cross-site**.
- 프리뷰 대안 [추정]: (a) Vercel rewrites로 `/api/*`를 API로 프록시해 프리뷰 호스트에서 same-origin 쿠키 사용(호스트 한정 쿠키가 프리뷰 호스트에 설정됨), (b) 프리뷰용 별도 api(예: `api-preview.<도메인>`)와 Preview Suffix `*.preview.<도메인>`(same-site). rewrites 외부 프록시 지원·제약은 본 세션 미확인 [불명].
- localhost: 포트가 달라도 쿠키는 호스트 기준이라 `localhost:5173`↔`localhost:3000`은 same-site [추정]. Secure 쿠키 localhost 예외는 MDN 확인 [확인], Safari 거동은 [불명]. 개발 시 `__Host-` 대신 접두사 없는 쿠키 또는 Vite proxy로 동일 오리진 구성 권장 [추정].

### 5. WKWebView / Android WebView [불명 다수]
- WKWebView: 쿠키는 `WKWebsiteDataStore`(기본 persistent) 소속, ITP 적용 여부는 tracking-prevention 문서에 WKWebView 언급 없음 [불명]. 앱 셸 PoC(P-1)에서 refresh 쿠키 7일·재시작 후 유지 실측 필요.
- Android WebView: CookieManager는 서드파티 쿠키 기본 거부(`setAcceptThirdPartyCookies`), 영속은 flush 타이밍 영향 [추정, 이번 세션 1차 출처 미확인]. same-site 구성이면 서드파티 설정 영향 없음 [추정].
- 대안: 앱 셸에서는 refresh를 네이티브 보안 저장소로 이관하는 안도 가능하나 "웹 위의 얇은 셸"(D-011)과 충돌 → 쿠키 영속성이 확인되면 불필요.

## 결론
- 권장: `app.<도메인>`(Vercel) + `api.<도메인>`(Lightsail), `__Host-rt; Secure; HttpOnly; SameSite=Strict; Path=/`(Domain 생략), refresh 회전, Origin 검증. 7일 캡 가능성은 수용 가능(활성 사용자는 회전으로 연장).
- **도메인 확보 전(S0·S1 및 vercel.app 단계)**: 쿠키 대신 (a) Vercel rewrites 프록시로 same-origin 구성(호스트 한정 쿠키) 또는 (b) 로컬은 Vite proxy. 크로스 사이트(`vercel.app` ↔ `lightsail IP`)에서 SameSite=None 쿠키는 Safari가 서드파티로 차단하므로 **사용 금지**. 마지막 수단: refresh를 메모리 보관(새로고침마다 재로그인, 개발용에 한함).
- architect 반영: stack-proposal §7-1 S2 행에 쿠키 표·프리뷰 대책 추가, 도메인 확보를 "S2 이전 필수"가 아닌 "프로덕션 필수"로 구분, P-8 완료 기준에 "api 하위 도메인 IP 상이 시 Safari refresh 쿠키 수명 실측" 명시.

## 막힌 점
없음. 미확인: IP 클로킹 판정 세부, WebView 쿠키 영속성, vercel.app PSL 등재, rewrites 프록시 제약.

## 권장 다음 조사
1. 실측 PoC: Vercel 호스트 + Lightsail IP 구성에서 iOS/macOS Safari의 Set-Cookie 만료 확인(`document.cookie` 불가이므로 Web Inspector 저장소 탭).
2. WebKit 소스/버그 트래커에서 IP 클로킹 판정 규칙(ITP 'cloaked IP' 조건) 확인.
3. Vercel rewrites 외부 프록시·타임아웃·쿠키 전달 공식 문서.
