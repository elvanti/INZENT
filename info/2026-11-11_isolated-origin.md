# TASK-102 격리 오리진·CSP·공급망 조사 (P-7)

확인일 2026-11-11. 표기: [확인]/[추정]/[불명].

## 목적
scope-draft §5-5의 "암호 모듈 격리 오리진(선택, 비용 M)"의 실효성·비용 판단, Trusted Types·웹 코드 공급망 선택지 정리.

## 핵심 발견

### 1. Trusted Types 지원
- Chrome·Edge 83+, Firefox 148+(145~147은 기본 비활성), Safari·iOS Safari 26.0+ (18.7 이하 미지원). Android WebView는 caniuse에 별도 행 없음 [불명: Chromium 기반이라 Chrome 버전을 따를 것 [추정]]. 출처 https://caniuse.com/trusted-types (2026-11-11).
- 함의: 2026-11 현재 최신 3엔진 모두 지원. 단 iOS 18 이하 기기는 미지원이라 Trusted Types는 심층 방어(미지원 시 무시, 차단 아님)로만 의존. 핵심 방어선은 엄격 CSP(nonce/hash 기반 `script-src`, `object-src 'none'`, `base-uri 'none'`)다. CSP 자체의 버전별 지원 상세는 본 세션 미확인 [불명, 광범위 지원으로 [추정]].

### 2. 격리 오리진(별도 하위 도메인) 효과·비용
- 같은 등록 도메인의 하위 도메인(`vault.<도메인>`)은 same-site라 서드파티 취급되지 않는다 [추정: SameSite 정의는 등록 도메인(eTLD+1) 기준]. 웹킷 ITP 문서: 서드파티 iframe의 localStorage·IndexedDB는 최상위 사이트별로 파티셔닝·임시화 [확인 https://webkit.org/tracking-prevention/]. 따라서 **vault가 same-site여야 영속 IndexedDB 키가 유지**될 가능성이 크나 실동작은 [불명 → PoC]. 다른 등록 도메인(예: 별도 도메인)이면 파티셔닝으로 키가 사실상 사라질 위험.
- ITP 7일 규칙은 스크립트 기록 저장소(IndexedDB 포함)를 7일 무상호작용 시 삭제 [확인 같은 문서]. 홈 화면 웹앱은 면제 [확인]. **격리 iframe의 저장소가 '사용자 상호작용 있는 first-party'로 인정되는지 [불명]**: vault가 iframe뿐이면 사용자가 vault 호스트를 직접 방문한 적이 없어 7일 삭제 대상일 위험이 있다 [추정]. 이는 P-1(키 영속성)과 직결 → 최상위 방문이 없는 iframe 전용 오리진은 위험.
- 효과: (a) 앱 오리진 XSS가 vault의 IndexedDB·DOM에 직접 접근 불가(동일 출처 정책). (b) vault는 서드파티 0·최소 코드·엄격 CSP를 별도 적용 가능. 한계: non-extractable 키는 이미 '키 탈취'를 막으므로 격리의 추가 이득은 **'키 사용'을 postMessage 좁은 API로 제한**하는 것이다. XSS가 합법 API를 호출해 복호 결과를 받으면 평문 노출은 남는다(scope-draft §5-5 기술과 동일). 실효를 얻으려면 평문 표시·PDF 생성도 vault 안에서 하고 앱에는 최소 결과만 반환해야 해 비용이 크다.
- 비용 [추정]: iframe UI/레이아웃·접근성, 메시지 프로토콜·origin 검증, 모바일 웹뷰 iframe 저장소 거동 별도 검증, 도메인·인증서 추가, 빌드·배포 분리, PDF 생성 위치(N28)와 충돌.

### 3. Dedicated/Service Worker에서만 non-extractable 키 사용
- Worker는 같은 오리진이라 앱 XSS가 postMessage 또는 같은 IndexedDB에 직접 접근 가능 → 키 사용 차단 효과는 제한적(XSS가 worker API를 호출). Worker 이점은 메인 스레드 비차단·DOM 접근 분리 정도 [추정]. Service Worker는 사용 가능하나 수명·종료 제어 불가로 비권장 [추정]. 출처 미확인 항목 다수 → [추정].
- 격리 효과를 내려면 오리진 분리(하위 도메인) 또는 sandbox iframe(opaque origin은 저장소 없음)이 필요. Worker 단독은 '모듈 경계' 수준.

### 4. 서드파티 스크립트 0 정책 점검법 [추정, 실무 제안]
- CSP `default-src 'self'`로 Report-Only 배포 후 위반 리포트 0 확인, 본 배포는 enforce.
- 빌드 산출물 정적 검사: dist의 모든 `<script src>`·`import()`·`fetch` 외부 호스트 grep, CI에서 허용 목록 diff.
- Playwright 등으로 주요 화면 접속 시 네트워크 요청 호스트 allowlist 검증(우리 오리진만).
- 런타임 의존성 감사: lockfile 고정, `npm ci`, 설치 스크립트 비활성(ignore-scripts), 의존성 변경 PR에 2인 승인.
- 분석·폰트·CDN·에러 수집 SDK 금지 또는 자체 호스팅. 폰트는 번들 포함.

### 5. 웹 코드 공급망 통제
- SRI: 외부 로드 스크립트의 무결성에만 유효. 서드파티 0이면 이득 작음. 운영자가 HTML을 바꾸면 SRI도 무력(D-024 한계와 동일) [추정].
- 배포 통제 선택지: (a) Git 브랜치 보호 + 필수 리뷰 2인 + 서명 커밋, (b) 프로덕션 승격은 별도 승인 단계(Vercel 프로덕션 배포 권한 분리) [추정, Vercel 기능 상세 미확인 [불명]], (c) 빌드 해시(번들 SHA-256) 감사 로그 + 공개, (d) 배포 알림·기기 추가 알림, (e) 웹 버전 해시를 서버가 공개키 목록과 함께 감사(후순위).
- 브라우저 수준에서 '서명된 웹 번들'로 HTML 변조를 막는 표준 수단은 현재 일반 웹에 없음 [추정]. 따라서 절차 통제(2인 승인·감사)가 MVP 한계선.

## 결론 / architect 반영 변경점
1. 엄격 CSP + Trusted Types(지원 브라우저에서) + 서드파티 0 점검(CI)은 **MVP 필수**(비용 S).
2. 격리 오리진은 **MVP 보류, 모듈 경계만**. 근거: (a) non-extractable 키가 이미 탈취 방지, (b) iframe 전용 오리진은 ITP 7일 삭제·파티셔닝 위험 [P-7 PoC 전 확정 불가], (c) 실효를 위해 평문 표시·PDF도 vault에 넣어야 해 N28과 충돌. 도입한다면 vault는 최상위 방문(예: 로그인 후 방문) 포함 + same-site 하위 도메인.
3. scope-draft §5-5 5번 항목에 "Worker 단독은 같은 오리진이라 XSS 방어 효과 제한" 및 "vault 저장소 ITP 7일/파티셔닝 위험" 명기, P-7 완료 기준을 "same-site 하위 도메인 iframe IndexedDB 영속(iOS Safari 18/26, WKWebView, Android WebView)"으로 구체화.
4. 공급망: 배포 2인 승인·번들 해시 감사는 절차 통제로 문서화(SRI는 부차).

## 막힌 점
없음. 미실행: Safari 하위 도메인 iframe IndexedDB 실측, CSP 호환표, Android WebView Trusted Types 버전.

## 권장 다음 조사
1. PoC(실기기): `app.`·`vault.` 같은 등록 도메인으로 iframe IndexedDB 영속(7일 후 포함)과 WKWebView/Android WebView 동작.
2. CSP Level 3 `strict-dynamic`·Trusted Types `require-trusted-types-for` 적용 시 React/Vite 호환 확인.
3. Vercel 프로덕션 배포 승인 흐름(Deployment Protection, 권한 분리) 공식 문서 확인.
