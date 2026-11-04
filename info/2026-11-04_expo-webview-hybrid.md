# Expo + WebView 하이브리드 앱 조사 (2026-11-04)

확인일: 전 항목 2026-11-04. 도구: WebSearch/WebFetch만 사용(브라우저 미사용). "[추정]"=근거 없는 판단, "확인 불가"=1차 자료로 못 찾음.

## 1. 목적
SPECS의 "RN 포팅"이 "웹뷰로 React 웹앱을 띄우는 래핑"으로 바뀔 경우의 실현성. 핵심 쟁점은 패스키(WebAuthn) PRF가 웹뷰에서 되는가와 Expo로 충분한가.

## 2. 핵심 발견

### 2-1. Expo + react-native-webview 래퍼
- react-native-webview는 Expo Go에 포함, `npx expo install react-native-webview`, 권장 14.0.1 [Expo docs webview].
- 메시지 브릿지: 웹→앱 `window.ReactNativeWebView.postMessage`(문자열 1개, `onMessage` 필수), 앱→웹 `injectJavaScript`. `injectedJavaScriptObject`가 데이터 전달에 안정적 [RNWV Guide].
- 쿠키: 앱에서 쿠키를 심으려면 `sharedCookiesEnabled` + `@react-native-cookies/cookies`. 웹뷰 쿠키는 Safari/Chrome과 분리됨(재로그인 필요) [RNWV Guide, Corbado]. 세션 유지는 원격 URL 방식이면 일반 웹과 동일하게 동작 [추정].
- 파일 업로드/카메라: iOS는 Info.plist에 카메라·사진·마이크 사용 설명 필요. Android는 `accept`/`capture` 속성에 따라 카메라 호출, 권한 거부 시 파일 선택기로 폴백 [RNWV Guide]. 50장 대량 업로드의 실제 안정성은 확인 불가(실기기 PoC 필요).
- Android 뒤로가기: `BackHandler` + `webview.goBack()` 직접 구현(`canGoBack`은 onLoadProgress) [RNWV Guide].
- 번들(로컬) 방식: 가이드에 "로컬 HTML 로드가 현재 잘 안 됨", Android는 `file:///android_asset/`, 우회로 웹팩 번들/로컬 서버 [RNWV Guide]. → **원격 URL 방식이 현실적**. 단 4.2 리스크와 직결(아래 4).
- 딥링크/유니버설링크: Expo는 `android.intentFilters` + `autoVerify: true` + `/.well-known/assetlinks.json` 지원 [Expo Android App Links]. iOS `associatedDomains`+AASA는 해당 페이지에서 확인 불가(별도 문서). 링크 수신 후 웹뷰 URL로 전달하는 로직은 직접 구현.
- 로딩 실패/오프라인: `onError`/`onHttpError` 처리 방식은 가이드에서 확인 불가. 앱 측 오프라인 화면은 직접 구현 [추정].

### 2-2. 푸시알림
- 구조: Expo Push Service가 FCM(Android)/APNs(iOS)와 통신. 개발 빌드 필요(Expo Go 불가). iOS는 유료 Apple 개발자 계정 + APNs 키, Android는 FCM V1 자격증명 [Expo push overview/setup/what-you-need-to-know].
- 서버 발송: Expo Push API `POST https://exp.host/--/api/v2/push/send`, 요청당 최대 100건, 프로젝트당 600건/초, 영수증은 약 15분 후 조회·24시간 보관, `DeviceNotRegistered` 시 토큰 폐기, 페이로드 4096B. 기본은 토큰만 알면 누구나 발송 가능 → **Enhanced push security(Access Token) 활성화 권장**. FCM/APNs 직접 연동은 "더 복잡하나 세밀한 제어·전 기능 접근" [Expo sending-notifications]. `getDevicePushTokenAsync`는 확인 대상이나 이번 조사에서 해당 페이지 확인 불가.
- 웹뷰 연동 흐름 [추정, 표준 패턴]: 웹앱 로그인 성공 → 웹이 `postMessage({type:'REGISTER_PUSH'})` → 네이티브가 권한 요청·토큰 획득 → 앱이 토큰을 직접 서버 API(인증 쿠키/토큰 포함)로 전송하거나 웹에 되돌려 웹이 전송. 로그아웃 시 토큰 해제.
- iOS 제약: 헤드리스 알림은 시간당 2~3건 권장, 알림 응답 리스너는 모듈 최상위 등록, Android는 강제 종료·Doze 영향 [Expo what-you-need-to-know].
- 개인정보 주의: 푸시 본문에 민감정보를 넣지 않는 설계 필요 [추정].

### 2-3. 패스키/WebAuthn/PRF (최중요)
**iOS WKWebView**
- 일반 WebAuthn: Apple 문서상 앱의 associated domain에 RP ID를 `webcredentials`로 등록하면 WKWebView에서 패스키 사용 가능. 등록하지 않은 도메인은 사용 불가 [Apple Supporting passkeys]. 웹 브라우저 entitlement(`com.apple.developer.web-browser`)는 별도 경로(브라우저 앱용, 승인 필요) [Apple forum 글, WebKit bug 250912].
- 알려진 문제: WKWebView에서 `credentials.create()`가 resolve되지 않는 사례, iOS 26.2에서 `isUserVerifyingPlatformAuthenticatorAvailable()`이 false 반환하는 회귀(26.3 정식에서 수정이라는 2차 출처 vs 26.3 베타에서도 재현이라는 포럼 글 상충) [Apple forum, Corbado, WebKit bug 240666].
- **PRF in WKWebView: 확인 불가.** iOS 18 이상 Safari/플랫폼에서 PRF 지원 자체는 보고되나(iOS 18.0~18.3 크로스디바이스 PRF 출력 불일치 버그, 18.4+에서 수정) WKWebView 경유 시 PRF가 전달되는지에 대한 공식 문서·1차 자료는 못 찾음.
**Android WebView**
- 일반 WebAuthn: androidx.webkit 1.12.x 이상 + Credential Manager(androidx.credentials 1.6.0-beta02 예시) + Digital Asset Links. `WebViewFeature.WEB_AUTHENTICATION` 확인 후 `setWebAuthenticationSupport(WEB_AUTHENTICATION_SUPPORT_FOR_APP)` 호출. 앱에 등록된 RP ID만 허용. `mediation:"conditional"` 미지원 [Android Developers]. 시작 버전이 1.12.0(공식) vs 1.12.1(일부 PR/Corbado)로 상충.
- **PRF in Android WebView: 확인 불가.** 공식 가이드에 PRF 언급 없음. 2023 Chromium Intent to Ship은 PRF가 Android WebView 포함 Blink 전 플랫폼에서 동작할 것이라 답했으나 당시 WebView WebAuthn 자체가 미지원이었고, 일부 Android 14 패스키 제공자는 PRF 미지원이라고 명시 [Chromium blink-dev]. Firefox Android는 Play services FIDO2 API에 PRF가 없어 막혔다는 Mozilla 버그(Firefox 149에서 fixed) [Mozilla bug 1958716; 검색요약 기준].
- 중요한 설계 함의 [추정]: 웹뷰 안에서 PRF가 되더라도 OS·패스키 제공자(iCloud Keychain/Google PM/서드파티)·OS 버전 조합에 의존. 현재 설계의 "PRF 필수"는 웹뷰 방식에서 더 취약.
**네이티브 패스키 모듈 브릿지**
- react-native-passkey(f-23): README에 "3.3부터 PRF는 Android와 iOS 18+에서 동작" 명시, iOS 15/Android API 28+. AASA·assetlinks.json 필요. Expo 설정은 README에 없음(개발 빌드 필요는 일반 원리: 네이티브 모듈) [GitHub README]. 별도 패키지 react-native-passkeys(0.4.0에 PRF evalByCredential 추가) [unpkg changelog]. 어느 쪽 Expo config plugin 제공 여부는 확인 불가.
- Capacitor 플러그인(Capawesome Passkeys): PRF 언급 없음(확인 불가), RP ID 도메인 연관 필수(미연관 시 `DOMAIN_NOT_ASSOCIATED`), 조건부 UI 미지원 [Capawesome docs].
- RP ID 요건: 앱이 해당 도메인과 연관(iOS webcredentials+AASA, Android assetlinks `get_login_creds`)되어야 함. 웹(app.<도메인>)과 앱이 같은 RP ID(<도메인>)를 쓰고 양쪽에서 연관되면 같은 패스키 사용 가능 [추정: PRF 출력 동일성도 RP ID·credential 동일이 전제].
- 판단: PRF 의존 암호화(K2)를 웹뷰에서 쓰려면 (a) 웹뷰 내 WebAuthn PRF 실기기 검증 또는 (b) 네이티브 모듈 브릿지(PRF 결과를 네이티브→웹으로 전달) 중 하나가 필요. 어느 쪽이든 **실기기 PoC 전에는 확정 불가**. **보안 암호(N4) 대체 경로는 필수로 유지**할 것을 권고(PRF 미지원 인증기·OS 존재 + 복구 필요).

### 2-4. 앱스토어 정책
- Apple 4.2: "재포장된 웹사이트 이상"이어야 하며 유용·고유·앱다워야 함. 4.2.2 웹클리핑·링크 모음 금지 [Apple Guidelines]. 4.7(미니앱/HTML5)은 앱 바이너리 밖의 SW가 네이티브 API를 노출하면 Apple 사전 허가 필요(4.7.2) 등 규정 — 단, 자사 웹앱을 자체 앱에서 띄우는 경우 4.7 적용 범위는 확인 불가(보수적으로 "플랫폼 API를 웹에 브릿지로 노출"하는 부분은 주의).
- 최소 기능 수치 기준은 공식 문서에 없음. 2차 출처 권고: 푸시·카메라·오프라인·네이티브 내비게이션 등 웹에 없는 기능 [mobiloud 등, 2차].
- Google Play: 기존 웹사이트의 웹뷰만인 앱을 "webview spam"으로 간주, 최소 기능 정책 위반으로 제거 가능. 웹보다 나은 사용자 가치 필요 [Android Dev Blog 2020]. 현행 Policy Center 문구는 이번에 직접 확인 못함(확인 불가).
- 이 프로젝트: 로그인 필요한 SaaS 업무 앱이고 푸시·카메라(청구 첨부)·생체인증·딥링크를 갖추면 통과 가능성이 높다고 판단 [추정]. 심사용 데모 계정 제공 필요 [추정].

### 2-5. Expo → bare 전환
- 현재 Expo 문서: "eject/managed vs bare" 개념은 deprecated, 모든 프로젝트가 CNG. `npx expo prebuild`로 `android/`·`ios/` 생성, `--clean` 재생성 권장. CNG 중단은 언제든 가능(네이티브 폴더를 커밋하고 직접 수정; 이 절차는 문서가 명시하지 않아 추정). 기존 수동 네이티브 프로젝트에는 prebuild 금지 [Expo CNG docs].
- config plugin으로 해결 가능: 권한 문자열, associatedDomains, intentFilters, entitlement, 서드파티 SDK 설정(커뮤니티 plugin 포함) [Expo CNG docs].
- 커스텀 네이티브 모듈이 필요한 사례 [추정]: config plugin 없는 네이티브 SDK(예: 팩스/보안키보드/특정 SDK), 패스키 모듈이 plugin 미제공이라 직접 작성 시, 비표준 entitlement(웹 브라우저 entitlement 등). 이 경우도 Expo Modules API로 모듈을 작성하면 CNG 유지 가능 [추정].
- 결론: "Expo로 시작해 막히면 bare"가 아니라 **Expo 개발 빌드 + prebuild로 시작하고 필요시 네이티브 폴더 커밋으로 전환**이 비용이 낮음. 전환 비용은 CNG 이점(자동 업그레이드) 상실 정도 [추정].

### 2-6. 아키텍처 비교 및 NativeWind
- 웹뷰 방식이면 UI는 웹앱이 전부 렌더 → **NativeWind/RN UI 라이브러리 불필요**. 네이티브 화면은 스플래시·오류·권한 안내 정도로 제한 [추정]. stack-proposal §3의 "RN은 NativeWind, 로직 공유 80%" 가정과 Expo Router 중심 포팅은 대폭 축소됨(`packages/mobile`은 얇은 셸). 웹앱을 모바일 반응형으로 설계해야 하는 부담이 웹 쪽으로 이동.

| 안 | 패스키 PRF | 푸시 | 카메라/50장 | 스토어 심사 | 개발·유지 | 비고 |
|---|---|---|---|---|---|---|
| PWA만(설치형) | 브라우저 PRF 지원(Chrome/Safari18+ 보고) 그대로, 가장 단순 | iOS는 홈화면 추가 후 웹푸시 [추정] | 브라우저 API | 스토어 불필요 | 최저 | 스토어 노출 없음, 푸시 iOS 제약 [추정] |
| TWA(Android) | Chrome 엔진이라 PRF 브라우저와 동일 [추정] | 웹푸시 | 웹 | Play 등록 가능 | 낮음 | iOS 없음 |
| Expo + RNWebView(원격) | 웹뷰 PRF 확인 불가, 네이티브 브릿지로 보완 가능 | expo-notifications | 웹뷰 파일 입력 | 4.2 위험(기능 보강 필요) | 중 | 사용자 의도에 부합 |
| Capacitor(WebView) | 플러그인 PRF 확인 불가 | 공식 플러그인 [미조사] | 플러그인 | 4.2 동일 | 중 | RN 불필요, 웹 중심 팀에 유리 [추정] |
| 완전 RN(원 SPECS) | react-native-passkey PRF 주장(3.3+) | 동일 | 네이티브 | 안전 | 최고 | UI 이중 개발 |
(Capacitor 푸시·PWA iOS 웹푸시 세부는 이번 조사에서 1차 확인하지 않음 → 확인 불가/추정)

### 2-7. Fastify
- 현재: 5.x 최신 v5.12.8(릴리스 목록상 11월 2일, 연도 표기 없음 → 2026년 추정), v6.0.0-alpha.6 진행 중(프리릴리스, 정식 아님) [GitHub releases].
- 릴리스 주기: 5.12.x가 9월 4일·11일·16일, 10월 13일, 11월 2일 등으로 활발 [GitHub releases]. v5.0.0은 2024-09-17, 지원 Node 20·22 [Fastify LTS].
- LTS 정책: 메이저는 최소 6개월 지원, 다음 메이저 출시 후 6개월간 보안 업데이트, 그 후 커뮤니티 기여 보안 수정, HeroDevs 상용 지원 [Fastify LTS]. v4 종료 2025-06-30, v5 End of LTS는 TBD.
- 위치: OpenJS Foundation At Large 프로젝트, 리드 메인테이너 5인, 플러그인 277개, 홈 벤치 5.12.7 약 89.7k req/s로 Express 대비 약 1.3x(자체 "예시" 비교) [fastify.dev]. 채택 조직은 공식 organizations 페이지에 협업·스폰서(Nearform, Platformatic 등)만 나와 **주요 사용 사례 목록은 확인 불가**.
- Express 대비: 최신 Express 버전은 이번에 확인 못함(Express 5는 2024-09 출시로 알려진 바이나 공식 확인 불가). 안정성·생태계 우열은 공식 자료만으로 단정 불가. Fastify 강점은 JSON Schema 검증/직렬화, Pino 로깅, 플러그인 캡슐화, TS 타입 내장(홈페이지 주장). 생태계 규모는 Express가 더 클 것이라는 판단은 [추정].

## 3. 출처 (확인일 2026-11-04)
- Android WebView 패스키: https://developer.android.com/identity/sign-in/credential-manager-webview
- Apple Supporting passkeys: https://developer.apple.com/documentation/authenticationservices/supporting-passkeys
- Apple 가이드라인: https://developer.apple.com/app-store/review/guidelines/
- WebKit bug 250912: https://bugs.webkit.org/show_bug.cgi?id=250912 ; 240666: https://bugs.webkit.org/show_bug.cgi?id=240666
- Apple forum PRF: https://developer.apple.com/forums/thread/733413 ; iOS 26.2 isUVPAA: https://developer.apple.com/forums/thread/808367
- Chromium Intent to Ship PRF: https://groups.google.com/a/chromium.org/g/blink-dev/c/iTNOgLwD2bI/m/Oz1C7oEYAgAJ
- Mozilla bug: https://bugzilla.mozilla.org/show_bug.cgi?id=1958716
- Corbado native passkeys: https://www.corbado.com/blog/native-app-passkeys
- react-native-passkey: https://github.com/f-23/react-native-passkey ; react-native-passkeys changelog: https://app.unpkg.com/react-native-passkeys@0.4.1/files/CHANGELOG.md
- Capawesome Passkeys: https://capawesome.io/docs/sdks/capacitor/passkeys/
- RNWV Guide: https://raw.githubusercontent.com/react-native-webview/react-native-webview/master/docs/Guide.md ; Expo webview: https://docs.expo.dev/versions/latest/sdk/webview/
- Expo push: https://docs.expo.dev/push-notifications/overview/ , /push-notifications-setup.md , /sending-notifications.md , /what-you-need-to-know.md
- Expo CNG: https://docs.expo.dev/workflow/continuous-native-generation/ ; Android App Links: https://docs.expo.dev/linking/android-app-links/
- Google Play webview spam: https://android-developers.googleblog.com/2020/10/developer-tips-and-guides-common-policy.html
- 2차: https://www.mobiloud.com/blog/app-store-review-guidelines-webview-wrapper
- Fastify: https://github.com/fastify/fastify/releases , https://fastify.dev/docs/latest/Reference/LTS/ , https://fastify.dev/ , https://fastify.dev/ecosystem/ , https://fastify.dev/organizations/

## 4. 막힌 점 / 확인 불가
- 웹뷰(WKWebView/Android WebView)에서 PRF 확장 동작: 1차 자료 없음.
- 웹 브라우저 entitlement 승인 요건, Play Policy Center 현행 문구, Expo/iOS Universal Links 세부, Capacitor 푸시, PWA iOS 웹푸시 현황, Express 현행 버전, Fastify 주요 채택 사례: 이번에 확인 못함.
- 블로커 파일(blockers.md) 갱신 없음(로그인/결제 장벽 없음).

## 5. 권장 다음 조사
1. PRF 실기기 PoC(필수): iOS 18.4+ WKWebView(webcredentials 연관), Android WebView(FOR_APP), 네이티브 모듈 브릿지(react-native-passkey 3.3+) 각각 PRF 출력 동일성·재현성.
2. 연관 도메인 구성(AASA/assetlinks)과 RP ID 고정 확정(N12).
3. Apple/Google 현행 정책 원문 재확인 및 심사 사례(웹뷰 SaaS 앱).
4. Capacitor 푸시·패스키 플러그인 PRF 지원, PWA(iOS) 웹푸시 조건.
