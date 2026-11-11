# 전체 기술 스택 제안 (v0.3)

| 버전 | 일자 | 변경 요약 | 작성 |
|---|---|---|---|
| v0.1 | 2026-11-04 | 최초 작성: 확정/미결 구분, 영역별 후보·추천·근거, 리포 구조, SPECS 반영안 | 아키텍트 |
| v0.2 | 2026-11-04 | D-009(PostgreSQL)·D-010(컴포넌트 단위 UI) 반영: §0 상태표, §2 스타일·UI 행 개정, §2-1 UI 컴포넌트·디자인 토큰 구조 신설, §5 DB 엔진 확정 표기, §9 `packages/ui` 추가, §12 반영안 갱신 | 아키텍트 |
| v0.4 | 2026-11-11 | (1) `info/2026-11-11_lightsail-checks.md` §5 변경점 8건 반영: §7-2 [확인 대기] 해제, **S2 기본안 = Lightsail 인스턴스 4GB + docker compose [제안]**, 컨테이너 서비스 PG 동거 폐기, 시크릿·KMS 자격(최소 권한 IAM 키)·하드닝·백업 3중·도메인/TLS·PG17 이전 경로·비용표. (2) §2-1 변수 이름을 `design/DESIGN_SPEC.md` v0.3 이름으로 정정, N23 → D-023 표기. (3) D-024 영향 주석(§0, §5, §7-3: 서버 복호화·페퍼 없음, crypto 프로세스 역할 축소). D-012 문구("Lightsail 컨테이너")와 다른 부분은 **사용자 승인 대기 제안**으로 표기 | 아키텍트 |
| v0.5 | 2026-11-11 | Q-P7(N38 미결): §4-3 `crypto` 프로세스 제거 → api 내 `modules/sensitive`(bz_crypto 풀) 축소안 + 서버 렌더·평문 중계 시 분리 복귀 조건, §9 리포 구조에서 `apps/crypto-worker` 제거·`crypto-core` 설명 정정·충돌 영역 갱신, §0 표기 | 아키텍트 |
| v0.3 | 2026-11-04 | 3차 답변 반영: D-008(Fastify), D-010a(Radix + CSS Modules), D-011(Expo 웹뷰 셸, 조건부), D-012(단계별 배포·RDS 보류), D-015(Query + Zustand), D-018(tokens.json 원천). §0 재작성, §2·§2-1 CSS Modules로 전면 개정, §3 웹뷰 셸로 전면 개정, §4-1 확정 표기, §5 호스팅 개정 + **§5-1 DB 분리 대비 규칙** 신설, §6 팩스 행에 D-003 재검토 표기, §7 **단계별 배포 로드맵**으로 재작성(Lightsail 세부는 확인 대기), §8 로컬 docker compose 구체화, §9 리포 구조 갱신, §11·§12 갱신 | 아키텍트 |
| v0.6 | 2026-11-11 | TASK-103 반영: §7-1a 신설(refresh 쿠키 속성 표·CSRF·도메인 확보 전 대안·프리뷰 대책, 도메인은 프로덕션 필수). 불일치 정리: §4-2 멀티파트·해제 세션 행을 D-024·N38 추천안으로 정정, §7-1 `crypto` 표기 제거, §10 PRF PoC를 N32 상태로 정정 | 아키텍트 |

- 상태: **제안서**. "확정" 표기는 `plan/decisions.md`의 D-번호가 있는 항목만이다. 나머지는 **추천안(미확정)**.
- 표기: **[확인 2026-11-04]** 웹으로 확인 / **[추정]** / **[확인필요]** 추가 조사 / **[확인 대기]** 리서처가 현재 조사 중(단정 금지).
- 평가 축: ① 앱(웹뷰 셸) 적합성 ② 암호화·멀티테넌시·PDF·전달 채널 요구 적합성 ③ 1인~소수 팀 생산성 ④ 운영비.

---

## 0. 결정 상태 요약

| 구분 | 항목 | 상태 |
|---|---|---|
| 확정(SPECS) | React SPA + PWA 선행, admin은 웹 | 확정 |
| **확정(D-011, 조건부)** | 앱 = Expo 개발 빌드(prebuild) + react-native-webview 원격 URL 얇은 셸 | 패스키 PRF 실기기 PoC 결과에 따라 후퇴 가능(N20) |
| **확정(D-008)** | 백엔드 | Node.js 22 LTS + TypeScript + **Fastify 5.x** |
| **확정(D-009)** | DB 엔진 | PostgreSQL 17 |
| **확정(D-012)** | 배포 단계·DB 호스팅 | 로컬(docker compose, 도메인 없음) → AWS Lightsail 컨테이너(도메인 연결) → (추후) EC2·DB 분리. RDS 보류, PG는 같은 서버에서 운영. v0.4: 컨테이너 서비스는 영속 볼륨이 없어 PG 불가 확인 → **S2 = Lightsail 인스턴스 + compose 제안(N34, 사용자 승인 대기)** |
| **확정(D-010a)** | UI·스타일 | **Radix UI + CSS Modules + 토큰 CSS 변수**(Tailwind·shadcn 미사용) |
| **확정(D-015)** | 상태관리 | TanStack Query + Zustand |
| **확정(D-018)** | 디자인 토큰 원천 | `packages/design-tokens/tokens.json` |
| **확정(D-023)** | variant 정의 방식 | `data-*` 속성 + CSS Modules 셀렉터 + 의미 토큰 CSS 변수(cva 미사용) |
| **확정(D-024)** | 민감정보 보호 | 기기 보관 WebCrypto 키 + 브라우저 복호화 + `mfa_at` 게이트. 서버는 복호화·PDF 렌더를 하지 않음 → §4-3 crypto 프로세스를 api 내 '민감 경로(bz_crypto 풀)' 모듈로 축소 [제안, **N38 미결**, v0.5에서 §4-3·§9 개정] |
| 재검토(D-003, N19) | 청구서 전달 채널(팩스) | `plan/scope-draft.md` §9 |
| 미결 | 빌드(Vite)·라우터·폼·ORM·큐·미들웨어·외부 벤더 | 추천: §2, §4 표 |

---

## 1. 결정에 영향을 주는 핵심 사실 (웹 확인)

| 사실 | 내용 | 출처 |
|---|---|---|
| WebAuthn PRF 브라우저 지원 | Android Chrome/Edge·삼성 인터넷(Google 비밀번호 관리자 패스키 기본 지원), macOS 15+ Safari 18+ / iOS·iPadOS 18+(iCloud 키체인, 18.4부터 기기 간(hybrid) 지원, **18.0~18.3은 데이터 손실 버그**), Windows 11은 2026-02 업데이트 이후 Windows Hello PRF 지원(Chrome/Edge 147+는 등록 시에도 PRF). Firefox Android 149+. 일부 서드파티 패스키 관리자는 PRF 미반환 또는 비표준 응답. 데이터는 2026-08 스냅샷 | [확인 2026-11-04] [Corbado PRF 가이드](https://www.corbado.com/blog/passkeys-prf-webauthn), [WebKit bug 311099](https://bugs.webkit.org/show_bug.cgi?id=311099), [1Password 커뮤니티](https://www.1password.community/developers-69/browser-extension-webauthn-prf-extension-not-spec-compliant-24672) |
| 함의 | **PRF는 "등록 시"가 아니라 "인증(get) 시"에만 나오는 인증기가 많다** → 온보딩에서 등록 직후 한 번 더 인증받아 PRF를 얻는 흐름이 필요. 패스키 관리자에 따라 미지원 → 보안 암호 대체 경로(N4) 필수 | 같은 출처 |
| **웹뷰 패스키·PRF** | WKWebView는 앱 associated domain(`webcredentials`)에 RP ID를 등록하면 패스키 사용 가능. Android WebView는 androidx.webkit 1.12.x+ `setWebAuthenticationSupport(FOR_APP)` + Digital Asset Links. **두 웹뷰 모두 PRF 동작은 1차 자료 확인 불가** → 실기기 PoC 필수(D-011 조건) | [확인 2026-11-04] `info/2026-11-04_expo-webview-hybrid.md` §2-3 |
| RN 패스키 PRF(네이티브 브릿지 후보) | `react-native-passkey` 3.3+ 에서 Android·iOS 18+ PRF 지원(README). Expo Go 불가, 개발 빌드 필요. 웹과 앱이 **같은 RP ID** 사용 | [확인 2026-11-04, 버전별 문서 상충] 같은 보고서 |
| 팝빌 SDK 언어 | Node.js `popbill` npm 패키지에 `FaxService.sendFax` 존재. Python 팩스 SDK 미확인 | [확인 2026-11-04] [팝빌 개발자](https://developers.popbill.com/reference/fax/dotnetcore/getting-started/tutorial), [unpkg popbill FaxService.js](https://app.unpkg.com/popbill@1.62.0/files/lib/FaxService.js) |
| AWS KMS HMAC | HMAC KMS 키는 GenerateMac/VerifyMac 전용, 메시지 4,096바이트 이하. **자동 키 회전 미지원** | [확인 2026-11-04] [HMAC keys in AWS KMS](https://docs.aws.eu/kms/latest/developerguide/hmac.html) |
| PostgreSQL RLS 운영 함정 | 풀링 시 `SET LOCAL` 사용, 해제 후 빈 문자열 → `NULLIF`, `FORCE ROW LEVEL SECURITY`, `WITH CHECK` 필수, BYPASSRLS 금지 | [확인 2026-11-04] [Bytebase](https://www.bytebase.com/blog/postgres-row-level-security-footguns/) |
| SimpleWebAuthn PRF | 옵션에 `prf` 확장 지정 가능, 결과는 서버가 `clientExtensionResults.prf`를 직접 처리 | [확인 2026-11-04] [simplewebauthn.dev PRF](https://simplewebauthn.dev/docs/advanced/prf) |
| Fastify 현황 | 5.x 최신 5.12.8, v6는 alpha. LTS: 다음 메이저 후 6개월 보안 지원. OpenJS Foundation | [확인 2026-11-04] 같은 보고서 §2-7 |
| Lightsail 컨테이너 서비스 | 영속 스토리지·볼륨, 컨테이너 수 제한, tmpfs/ulimit/스왑 제어, IAM 역할 연동, 기본 도메인·커스텀 도메인 TLS | **[확인 대기]** 리서처 조사 중. 이 문서는 단정하지 않는다 |

---

## 2. 프론트엔드 (웹 사용자 앱 + admin)

| 영역 | 후보 | 추천 / 확정 | 근거 |
|---|---|---|---|
| 언어 | TypeScript | **TypeScript (strict)** (D-008과 함께 사실상 전제) | 백엔드와 zod 스키마·타입 공유 |
| 빌드 | Vite / Next.js | 추천 **Vite** | SPA+PWA에 정확히 맞음. SSR 불필요. CSS Modules 기본 지원 |
| 라우팅 | React Router v7 / TanStack Router | 추천 **React Router v7** | 자료 많음. 웹뷰 셸이 같은 웹앱을 띄우므로 앱 전용 라우터 불필요 |
| 폼 | react-hook-form + zod | 추천 **react-hook-form + zod** | zod 스키마를 `packages/shared`에 두고 템플릿·API·폼 검증 단일 원천 |
| 서버 상태 | TanStack Query | **확정(D-015)** | 민감 응답은 `gcTime: 0` + 영속 캐시 금지 |
| 클라이언트 상태 | Zustand | **확정(D-015)** | 위자드 단계, UI, 해제 세션 타이머 |
| 스타일 | CSS Modules + CSS 변수 토큰 | **확정(D-010a)** | 컴포넌트별 `*.module.css`, 클래스명 자동 지역화로 파급 차단. 상세 §2-1 |
| UI 프리미티브 | Radix UI | **확정(D-010a)** | 접근성(포커스·키보드·ARIA). 외형은 소유 코드(CSS Modules) |
| variant 방식 | data-* 속성 / cva / 클래스 맵 | 추천 **data-* 속성**(N23) | §2-1 (3) |
| PWA | vite-plugin-pwa(Workbox) | 추천 | 정적 자산만 precache, **`/api/*`·민감 응답은 SW 캐시 제외**. 웹뷰 셸에서 Service Worker 동작 범위는 플랫폼별 차이 가능 [확인필요] → SW 없이도 앱이 동작해야 함 |
| 반응형 | - | **모바일 우선 반응형 필수**(D-011 영향) | 앱이 웹뷰로 같은 화면을 띄움. 안전 영역(`env(safe-area-inset-*)`) 대응 |
| 서명 캔버스 | signature_pad | 추천 | 웹뷰에서도 동일 코드(포인터 이벤트) [추정: 실기기 확인 필요] |
| 이미지 처리 | 업로드 전 클라이언트 리사이즈 + 서버 PDF→이미지 | 추천 | 50장 대역폭 절감 |
| 패스키 클라이언트 | @simplewebauthn/browser + PRF 확장 | 추천 | 웹뷰에서 PRF 실패 시 네이티브 브릿지 경로로 대체(§3) |
| 플랫폼 감지 | `platform/` 어댑터 | 추천 | 웹/웹뷰 셸 구분(`window.ReactNativeWebView` 존재), 브릿지 호출은 이 폴더에서만 |
| admin | 별도 Vite 앱(`apps/admin`) | 추천 | 운영자 권한·번들·도메인 분리 |

### 2-1. UI 컴포넌트·디자인 토큰 구조 (D-010a 확정, D-018 확정, variant 방식 D-023 확정)
> v0.4: 아래 변수 이름은 `design/DESIGN_SPEC.md` v0.3(변수 이름의 정답)을 따른다. 이름이 다르면 DESIGN_SPEC이 우선.

**목표**: "AI가 컴포넌트 하나를 고칠 때 그 폴더만 읽고 고치면 되고, 다른 화면에 의도치 않은 영향이 없다." 전체 색·간격·글꼴 변경은 tokens.json만 고친다.

#### (1) 계층 구조와 수정 위치
| 계층 | 위치 | 내용 | 스타일 규칙 |
|---|---|---|---|
| L1 토큰 | `packages/design-tokens/` | 원천 `tokens.json`(DTCG) → 빌드가 `tokens.css`(`:root` CSS 변수)와 `tokens.ts`(TS 상수: 차트·캔버스 등 JS에서 색이 필요할 때) 생성 | 원시 토큰(`--blue-700`)과 **의미 토큰**(`--color-primary`, `--color-danger-solid`, `--color-surface-muted`, `--space-3`, `--radius-md`) 분리. **컴포넌트 CSS는 의미 토큰만 사용**(원시 토큰·하드코딩 값 금지, stylelint로 검사 [제안]) |
| L2 프리미티브 | `packages/ui/src/components/<name>/` | Button, Input, Select, Dialog, Sheet, Tabs, Toast, Tooltip, Checkbox, RadioGroup, Popover, DropdownMenu 등(Radix 기반 래퍼) | 외형 전부를 그 폴더의 `<name>.module.css`에 정의. 앱 코드에서 외형 덮어쓰기 금지 |
| L3 패턴 | `packages/ui/src/patterns/<name>/` | FormField, DataTable, EmptyState, StepWizard 틀, FileDropzone, **MaskedValue**(마스킹 + "보기" → step-up 콜백), SignaturePad 래퍼 | L2 조합 + 배치용 CSS만, 자체 색 지정 금지 |
| L4 기능 화면 | `apps/web/src/features/<feature>/components/` | 고객 카드, 청구 위자드 단계 등 | **레이아웃 CSS만**(grid·gap·width). 외형이 필요하면 L2에 variant 추가 |

#### (2) 컴포넌트 폴더 규약
```
packages/ui/src/components/button/
├─ button.tsx            # Radix Slot + 마크업. props → data-* 속성 매핑, 로직 최소
├─ button.module.css     # 이 컴포넌트의 모든 외형(variant·size·상태 포함)
├─ button.test.tsx       # 렌더·접근성(role, focus) 스모크
└─ index.ts              # 공개 export만
```
- 레이아웃 조정은 `className` prop 1개만 허용하고, 앱 쪽 CSS에서는 margin·width·grid 배치 속성만 쓴다(lint 규칙 또는 리뷰 체크리스트 [제안]).
- 새 외형은 **새 variant 값 추가**가 원칙(기존 variant 의미 변경 금지).
- 클래스 합성 유틸: `clsx` 1개면 충분(tailwind-merge 불필요).
- CSS Modules 타입: `*.module.css` 클래스명 오타 방지를 위해 `typescript-plugin-css-modules` 또는 생성 `.d.ts` [추천, 미확정].

#### (3) variant 표현 (D-023 확정)
```tsx
// button.tsx (발췌)
<Comp className={clsx(styles.root, className)} data-variant={variant} data-size={size} {...props} />
```
```css
/* button.module.css (발췌) */
.root { border-radius: var(--radius-md); font: var(--font-label-md); }
.root[data-variant='primary'] { background: var(--color-primary); color: var(--color-on-primary); }
.root[data-variant='danger']  { background: var(--color-danger-solid); color: var(--color-danger-on-solid); }
.root[data-size='sm'] { padding: var(--space-1) var(--space-2); }
.root[data-state='open'] { /* Radix가 붙이는 상태 속성과 같은 방식 */ }
```
- 근거: (a) Radix가 `data-state`·`data-disabled`를 쓰므로 상태와 variant가 같은 문법 (b) 한 CSS 파일에서 모든 외형을 확인 가능 → AI 수정 범위가 파일 1~2개로 고정 (c) 의존성 0.
- 대안 B `cva`: 타입 안전한 variant 정의가 장점이나, CSS Modules에서는 클래스명 매핑만 하게 되어 이득이 작다. 대안 C 클래스 맵(`styles[variant]`)은 CSS 쪽에서 variant 목록이 분산된다.
- variant 타입은 TS 유니언으로 props에 선언해 잘못된 값을 컴파일 단계에서 막는다.

#### (4) 디자인 토큰 연동 (designer 에이전트, D-018)
- `design/DESIGN_SPEC.md`(designer 산출, **v0.3 작성됨**)는 의도·사용 규칙(어떤 의미 토큰을 어디에, 상태 색, 포커스 링, 마스킹 표시 규칙)만 쓰고 **값은 tokens.json에만** 둔다. → v0.3은 값이 담긴 CSS 코드블록을 포함하고 있어 D-018 문구와 어긋난다. **D-018 개정 제안 N33(미결)**: 코드블록을 'tokens.json에서 생성된 사본 + CI diff 검사'로 인정할지(`plan/decisions.md`).
- 흐름: designer가 DESIGN_SPEC + tokens.json 변경 제안 → 코더 반영 → `pnpm tokens:build`(CSS·TS 재생성) → 시각 확인.
- 다크모드·테넌트 브랜딩은 지금 구현하지 않되, 의미 토큰을 CSS 변수로만 소비하므로 `[data-theme]` 셀렉터 세트 추가로 확장 가능.

#### (5) 시각 확인 수단
- MVP: `apps/web` dev 전용 `/__ui` 카탈로그(모든 L2·L3 variant 나열) [제안, 1일 내외 추정]. Playwright 스크린샷으로 확인.
- 나중: Storybook/Ladle은 컴포넌트 40개 이상 또는 designer 검수 빈번 시.

#### (6) 상태관리 (D-015)
- TanStack Query(서버 상태, 민감 응답 `gcTime: 0`) + Zustand(위자드 단계·UI·해제 세션 타이머). 웹뷰 셸에서도 웹앱 그대로 동작.

---

## 3. 모바일 앱: Expo 웹뷰 셸 (D-011, 조건부)

| 항목 | 내용 | 상태 |
|---|---|---|
| 구조 | `apps/mobile`: Expo SDK 개발 빌드(CNG, `expo prebuild`) + `react-native-webview`로 `https://app.<도메인>` 원격 URL 로드 | 확정(조건부) |
| UI | 웹앱이 전부 렌더. 네이티브 화면은 스플래시·로드 실패/오프라인·권한 안내만 | 확정 |
| 제외 | NativeWind, RN UI 라이브러리, Expo Router 기반 화면 포팅, "로직 공유 80%" 가정 | 확정(D-011) |
| 네이티브 기능 | 푸시(expo-notifications, Expo Push Service의 Enhanced push security 사용 [추천]), 유니버설 링크/App Links(서명 링크 앱 열기), 카메라·사진 권한 문자열(Info.plist), Android 뒤로가기(BackHandler + goBack), 외부 링크는 시스템 브라우저로 | 추천 |
| 패스키 | 1순위 웹뷰 내 WebAuthn(PRF). 실패 시 2순위 네이티브 브릿지(`react-native-passkey` 3.3+, 같은 RP ID) → PRF 출력을 웹으로 전달 | **PoC 결과로 결정**(D-011 조건 a/b/c) |
| 도메인 연관 | iOS `associatedDomains`(webcredentials, applinks) + AASA, Android `intentFilters autoVerify` + `assetlinks.json` | **도메인 연결(D-012 Lightsail 단계) 이후에만 가능** |
| 쿠키·세션 | 원격 URL이므로 웹과 동일한 쿠키 세션. 웹뷰 쿠키는 시스템 브라우저와 분리(앱에서 재로그인) | [추정] |
| 브릿지 보안 | 메시지는 `{type, payload}` JSON, type 허용 목록, `source` origin이 `app.<도메인>`일 때만 처리, 네이티브→웹 주입은 `injectedJavaScriptObject`. 민감 데이터는 브릿지로 보내지 않는다(PRF 출력 예외: JS 변수에 보관 금지·즉시 서버 전송·로그 금지) | 추천 |
| 스토어 심사 | Apple 4.2(최소 기능), Play webview spam 대응 → 푸시·카메라·딥링크·생체인증 제공, 심사용 데모 계정 | [추정] |
| 레거시 빌드 | prebuild로 생성한 `ios/`·`android/`를 커밋하면 CNG 이탈(bare 전환) 가능 | 확정 방향 |
| 후퇴 경로 | N20(웹뷰+브릿지 / PWA·TWA만 / 앱에서 복호화 기능 차단) | 미결 |

**PoC 체크리스트(D-011 조건 판정, done_when)**: 같은 사용자·credential·salt로 (1) Safari·Chrome 웹 (2) iOS 18.4+ WKWebView (3) Android WebView (4) 네이티브 모듈 각각 PRF 32B 출력을 얻고, (1)과 (2)/(3)/(4)의 출력이 일치하는지 기록. 기기: iPhone(iOS 18.4+) 1대, Android(Google 비밀번호 관리자) 1대 이상. 결과는 `info/` 보고서 + decisions D-011 갱신.

---

## 4. 백엔드 (D-008 확정)

### 4-1. 언어·프레임워크
- **확정: Node.js 22 LTS + TypeScript + Fastify 5.x**(v6 alpha 미사용). 근거: JSON Schema/zod 검증·응답 직렬화(필드 허용 목록 = 평문 유출 방지), pino 경로 redact, 플러그인 캡슐화로 tenant 컨텍스트 주입, 팝빌 Node SDK 존재.
- 비교 기록(당시): Express(스키마·redact 직접 조립 필요), FastAPI(타입 이중 관리, 팝빌 Python 팩스 SDK 미확인).

### 4-2. 미들웨어·라이브러리 묶음 (추천안, 미확정)
| 역할 | 추천 | 비고 |
|---|---|---|
| 입력 검증 | zod + `fastify-type-provider-zod` | `packages/shared` 스키마 재사용 |
| 보안 헤더 | `@fastify/helmet` | CSP는 프론트(Vercel) 헤더에서 |
| CORS | `@fastify/cors` | **허용 origin 목록 명시**, `credentials: true`, 와일드카드 금지. 로컬은 `localhost:5173` |
| 쿠키·세션 | `@fastify/cookie` + 자체 세션(`auth_session`) | HttpOnly·Secure·SameSite=Lax |
| CSRF | `@fastify/csrf-protection` 또는 커스텀 헤더 검사 | |
| 속도 제한 | `@fastify/rate-limit` | 로그인·해제·비대면 링크 2차 확인·복호화 |
| 멀티파트 | `@fastify/multipart`(스트리밍) | 브라우저가 암호화한 파일(D-024)을 수신해 스트리밍으로 객체 저장소에 업로드. 서버는 봉투 헤더만 검사, 서버 암호화 없음 [N38 추천안] |
| 인증·WebAuthn | `@simplewebauthn/server` | PRF 결과는 `clientExtensionResults`에서 직접 |
| 비밀번호·보안 암호 | `@node-rs/argon2`(Argon2id) | 보안 암호 최소 12자 |
| 대칭·KDF·X25519 | Node `crypto` | |
| HPKE | `@hpke/core` [추정: 성숙도 검증 필요] | |
| KMS·객체 저장소 | AWS SDK v3 (`client-kms`, `client-s3`) | Lightsail 단계의 자격 증명 방식은 §7-2 [확인 대기] |
| ORM·쿼리 | **Drizzle ORM** | `SET LOCAL`·트랜잭션 제어 용이 |
| 마이그레이션 | drizzle-kit + **수기 SQL**(RLS·트리거·GRANT) | §5-1 규칙 준수 |
| 큐·워커 | **pg-boss** | Redis 없이 운영. 잡에는 ID만 |
| 해제 세션 | ~~crypto 워커 메모리~~ → 서버 해제 세션 없음. 복호화는 브라우저(D-024), DEK·평문은 브라우저 메모리(Zustand + 타이머) [N38 추천안] | 서버 측 `mfa_at`·`dev` 게이트만 api가 검사 |
| PDF 생성 | pdf-lib + @pdf-lib/fontkit | 한글 서브셋 PoC [확인필요] |
| PDF→이미지 | `pdftoppm`(poppler) [추정] | tmpfs |
| 이미지 | `sharp` | |
| 엑셀 | `exceljs` | |
| 로깅 | pino + redact + 허용 목록 직렬화 | 본문 로깅 금지 |
| 에러 추적 | 초기엔 로그만, Sentry는 스크러빙 테스트 후 | |
| API 문서 | `@fastify/swagger` (zod → OpenAPI) | Doc 에이전트 원천 |
| 전달 채널 | `popbill`(팩스·문자·알림톡) | **팩스는 D-003 재검토(N19)**. 문자·알림톡은 서명 링크 전달용으로 유지 |
| 푸시 | Expo Push API(서버 발송) | D-011 앱 단계에서. 본문에 개인정보 금지 |

### 4-3. 프로세스 구성
> v0.5 개정(Q-P7, **N38 미결**): D-024로 서버 복호화·PDF 렌더·해제 세션이 없어져 `crypto` 프로세스를 **api 안 '민감 경로' 모듈로 축소**하는 안(A)을 추천 기준으로 서술한다. 사용자·Master 승인 전까지 확정 아님. §7-1 표의 `crypto`는 이 모듈(별도 프로세스 아님)로 읽는다.
```
[api]        Fastify. 평문 미취급. 커넥션 풀 2개:
               - 일반 풀 = DB 역할 bz_app (암호문 SELECT 불가, 브라우저가 암호화한 enc_blob INSERT/UPDATE만)
               - 민감 경로 풀 = DB 역할 bz_crypto (modules/sensitive 전용. mfa_at 신선 + dev 일치 게이트 통과 요청만.
                 암호문·data_key_wrap SELECT → 브라우저로 전달, document_ready 전이. 복호화 없음)
               - 서버 측 남는 암호 작업(전부 키 계층 L1~L3과 무관): TOTP 시크릿 KMS 봉투(totp_secret),
                 비밀번호·백업 코드 argon2id(선택 HMAC 페퍼), 토큰 sha256, 봉투 헤더 검사(crypto-core 순수 함수)
[jobs]       pg-boss 소비자: 전달 상태 폴링, 계량 집계, 파기·crypto-shred, 감사 체인 앵커, 백업 암호화(backup_symmetric). DB 역할 bz_jobs
[db]         PostgreSQL 17 (D-012: 같은 서버, 영속 볼륨). 감사 해시 체인은 DB 안 pgcrypto digest
```
- 2개 앱 프로세스(api·jobs)는 같은 이미지·다른 엔트리포인트로 빌드 [추천]. 블라인드 인덱스는 없음(schema §3, 주민번호 블라인드 인덱스 미생성), 첨부·문서 파일은 브라우저가 DEK로 암호화해 올림(서버 암호화 없음).
- **분리 복귀 조건(되돌리기 쉬운 쪽 유지)**: N28이 B/C(서버 PDF 렌더)로 결정되거나 N19 (1) 벤더 API 팩스에서 서버가 평문 PDF를 중계하게 되면, 평문이 서버 메모리를 통과하므로 `modules/sensitive`(+ `adapters/delivery/fax-*`)를 **별도 프로세스(`apps/crypto-worker`)로 다시 떼어** tmpfs·`ulimits core 0`·스왑 off·`mem_limit`을 적용한다. 이를 위해 지금부터 ① `bz_crypto` 역할·`DATABASE_URL_CRYPTO`(§5-1 DB1)를 유지 ② 민감 경로 코드는 `apps/api/src/modules/sensitive/**` 한 폴더에 두고 다른 모듈이 내부를 import하지 않음(lint) ③ 민감 경로 풀은 그 모듈에서만 생성. 그러면 복귀는 엔트리포인트 추가 + compose 서비스 1개 추가로 끝난다 [추정].

---

## 5. DB·캐시

| 항목 | 후보 | 추천 / 확정 | 근거 |
|---|---|---|---|
| DB 엔진 | PostgreSQL | **확정(D-009)** PostgreSQL 17 | RLS, JSONB, 부분 인덱스, pgcrypto, 트리거 |
| 호스팅 | RDS / 같은 서버 / Lightsail 관리형 DB | **확정(D-012): RDS 보류, 같은 서버에서 운영 후 분리** | 비용. 같은 서버의 구체 형태 = **Lightsail 인스턴스 + compose [제안, §7-2]**. Lightsail 관리형 DB는 문서상 PG 12~16만 제공(PG17 없음) → D-009와 충돌해 후속 옵션에서도 제외 |
| 캐시 | Redis / 없음 | 추천 **MVP 없음** | ~~해제 세션은 메모리~~(D-024로 서버 해제 세션 없음), 큐는 pg-boss |
| 검색 | pg_trgm | 추천 | 이름 부분 검색 |

### 5-1. DB 분리를 쉽게 하는 규칙 (D-012, 처음부터 적용)
| # | 규칙 | 이유 |
|---|---|---|
| DB1 | **연결 문자열 외부화**: 프로세스별 `DATABASE_URL_APP`(bz_app), `_CRYPTO`, `_JOBS`, `_OPERATOR`, `_MIGRATOR`(bz_owner)를 환경변수·시크릿으로만 주입. 코드·compose 파일에 호스트·비밀번호 하드코딩 금지. `sslmode`도 URL로 제어 | 분리 시 URL만 바꾸면 끝 |
| DB2 | **호스트 결합 금지**: Unix 소켓·`localhost` 가정, DB 서버 로컬 파일 경로(`COPY ... FROM '/path'`), `ALTER SYSTEM`, 슈퍼유저 전용 기능, 비신뢰 언어 사용 금지. 확장은 `pgcrypto`·`citext`·`pg_trgm`만 | 관리형 DB(RDS 등)는 슈퍼유저가 없음. 세 확장은 RDS에서 제공되는 것으로 알려짐 [추정, 분리 시점에 확인] |
| DB3 | **역할·권한은 마이그레이션 SQL로**: `bz_*` 역할 생성·GRANT·RLS를 SQL 파일로 관리, 수동 psql 변경 금지 | 새 서버에서 재현 가능 |
| DB4 | **영속 볼륨 필수**: PG 데이터 디렉터리는 컨테이너 수명과 분리된 영속 디스크에 둔다. 컨테이너 재배포·재시작에도 유지되는지 배포 전 검증(재시작 후 행 수 일치) | 영속 볼륨이 없으면 데이터 소실. **확인(2026-11-11): Lightsail 컨테이너 서비스는 볼륨 없음 → PG 불가. 인스턴스는 SSD·블록 스토리지 영속** |
| DB5 | **백업**: 일 1회 `pg_dump -Fc`(역할은 `pg_dumpall --roles-only` 별도) → 서버 밖 객체 저장소로 업로드, 백업 파일은 업로드 전 암호화(KMS 대칭 키 또는 age 공개키) [추천]. 보관 7일 일간 + 4주 주간 [제안]. 백업 성공·크기를 감사·모니터링 | RDS 자동 백업·PITR 대체. PITR(WAL 아카이빙, 예: pgBackRest/wal-g)은 실데이터 단계에서 재검토 |
| DB5a | **백업 3중 [제안, v0.4]**: ① WAL 연속 아카이빙(`archive_mode=on`, `archive_timeout`) + 주기 `pg_basebackup` → PITR ② 일일 `pg_dump -Fc` 논리 덤프(이식·버전 이전용) ③ Lightsail 인스턴스 자동 스냅샷(전체 장애 대비, **크래시 일관성 수준으로 가정, 단독 신뢰 금지**). ①②는 암호화 후 **서버 밖(S3 등) 복사 필수**. `postgresql.conf`·`pg_hba.conf`는 별도 백업. 스냅샷은 원본 삭제 시 자동 스냅샷도 삭제되므로 수동 스냅샷 병행 | lightsail-checks §3. 도구(WAL-G/pgBackRest) 선택은 TASK-092 |
| DB6 | **복구 절차 문서화·훈련**: `infra/runbooks/db-restore.md`에 빈 PG에 역할 → 덤프 복원 → 마이그레이션 버전 확인 → RLS 격리 테스트 실행 순서. **월 1회 복구 훈련**(done_when: 복원 DB에서 격리 테스트 통과 + 행 수 검증) [제안] | 복구해 본 적 없는 백업은 백업이 아님 |
| DB7 | **분리 절차(추후)**: 쓰기 중지(점검 모드) → 최종 `pg_dump` → 새 DB(RDS 또는 별도 서버)에 복원 → URL 교체 → 검증 → 재개. 다운타임 허용이 어려워지면 논리 복제 [추정]. **이전 대상 제한(v0.4)**: D-009 PG17 유지 시 Lightsail 관리형 DB(PG 12~16)는 대상이 될 수 없다(메이저 다운그레이드 불가) → 이전 대상은 RDS(PG17 지원 여부는 이전 시점 확인) 또는 별도 자체 호스팅 | 단순·검증 가능 |
| DB8 | **암호화 데이터는 백업에서도 암호문**: ~~K2 설계상~~ D-024 설계상 DB·백업에는 암호문·공개키·기기별 래핑본만 존재(서버에 개인키 없음). 단 이름·연락처 등 평문 컬럼은 백업 파일 암호화(DB5)로 보호 | RDS 저장 암호화 부재 보완 |
| DB9 | **리소스 분리 감시**: 같은 서버에서 PG와 API가 메모리를 공유하므로 `shared_buffers`·`max_connections`를 작게 시작, OOM 시 PG 우선 보호 [추정] | 단일 서버 장애 전파 |

---

## 6. 외부 서비스

| 영역 | 후보 | 추천(미확정) | 근거·확인 상태 |
|---|---|---|---|
| 청구서 전달(팩스) | 팝빌 / 솔라피 / 바로빌 / 비자동 채널 | **D-003 재검토 중(N19)**. 채널 3안 비교는 `plan/scope-draft.md` §9 | 벤더 API 안 채택 시 팝빌 추천 유지(장당 50원, 발신번호 점유인증, Node SDK) [일부 확인필요] |
| 문자·알림톡 | 팝빌 / 솔라피 / NHN Cloud | 팝빌 [추정] | 서명 링크 전달(F17)에 필요. 팩스 벤더 미사용 시 단독 선정 기준 재평가 |
| 푸시 | Expo Push Service / FCM·APNs 직접 | **Expo Push**(Enhanced push security) [추천] | D-011 앱 단계 |
| OCR | CLOVA / Upstage / Textract | 후순위 | |
| 결제(PG) | 토스페이먼츠 / 포트원 | 베타 후 | N6 |
| 이메일 | AWS SES / Resend | AWS SES [추정: Lightsail 단계에서 SES 사용 시 IAM 자격 필요] | 초대·가입 인증 |
| 주소 | 카카오(다음) 우편번호 | [추정] | |

---

## 7. 인프라·배포 (D-012)

### 7-1. 단계별 배포 로드맵
| 단계 | 구성 | 도메인·RP ID | 데이터 | 진입 조건(done_when) |
|---|---|---|---|---|
| **S0 로컬** | docker compose: postgres(영속 named volume) + minio(S3 대체) + mailpit + api(민감 경로 모듈 포함)·jobs(호스트 `pnpm dev` 또는 컨테이너) + web·admin(Vite dev) | 도메인 없음, RP ID `localhost` | **테스트 데이터만**(폐기 전제) | - |
| **S1 컨테이너화** | 3개 앱 프로세스 Dockerfile(같은 이미지·엔트리포인트 분리), `compose.prod.yml`로 로컬에서 운영 구성 재현 | 동일 | 테스트 | S0 핵심 흐름 E2E 통과 |
| **S2 AWS Lightsail** | ~~앱 컨테이너 + PG(같은 서버) + 영속 볼륨~~ → **[제안, 사용자 승인 대기] Lightsail 인스턴스 4GB + docker compose(caddy + api(민감 경로 모듈 포함) + jobs + PG)**, 정적 IP, 백업 3중(DB5a) / 웹은 Vercel(SPECS 전제) | **이 시점에 도메인 연결**: `app.`·`admin.`(Vercel), `api.`(Lightsail). RP ID = 루트 도메인으로 고정. **도메인은 프로덕션(실사용자) 필수**이며 S0·S1·`vercel.app` 단계는 아래 §7-1a 대안 사용. refresh 쿠키·CSRF·프리뷰 대책은 §7-1a | N22에 따라 데모 또는 베타 | 이미지 빌드·배포 스크립트, 복구 훈련 1회 통과, CORS 확정 |
| **S2-앱** | Expo 셸 스토어 빌드 | AASA·assetlinks를 도메인에 게시 | - | D-011 PoC 통과, 도메인 고정 |
| **S3 (추후) EC2 / DB 분리** | 트리거: 메모리·CPU 한계, 동시 사용자 증가, 실데이터 규모 증가, PITR 필요 | 도메인 유지(RP ID 불변) | 실데이터 | §5-1 DB7 절차 |

- **RP ID 불변 원칙**: S2에서 정한 루트 도메인은 이후 단계에서도 바꾸지 않는다(바꾸면 모든 키 래핑 무효). Lightsail·Vercel 기본 도메인으로 패스키를 등록하지 않는다.
- CORS는 S2 배포 직전에 설정(SPECS): `api`가 `https://app.<도메인>`, `https://admin.<도메인>`만 허용, credentials 허용.

#### 7-1a. S2 refresh 쿠키·도메인 대안 (TASK-103, `info/2026-11-11_cookies-subdomains.md`) [제안]
| 속성 | 값 | 비고 |
|---|---|---|
| 이름·속성 | `__Host-rt; Secure; HttpOnly; SameSite=Strict; Path=/` | `__Host-` 접두사는 Domain 속성 금지 → api 호스트 한정 쿠키 |
| Domain | 생략 | 하위 도메인 공유 금지 |
| Max-Age | 14일 [제안] | Safari가 서버 설정 쿠키 수명을 7일로 캡할 수 있음 [추정, P-8 실측]. 활성 사용자는 회전으로 연장되어 수용 가능 |
| 회전 | 1회용 refresh 회전, 재사용 탐지 시 계열 폐기 | scope-draft §5-3 |

- **CSRF 대책**: SameSite=Strict + `Origin` 헤더 검증(허용 목록: `app.`·`admin.`) + 상태 변경 엔드포인트에 커스텀 헤더 요구. refresh 엔드포인트는 쿠키만으로 동작하므로 Origin 검증 필수.
- **도메인 확보 전 대안**: (a) Vercel `rewrites`로 `/api/*`를 백엔드로 프록시해 same-origin 구성(호스트 한정 쿠키). Vercel 프록시의 타임아웃·쿠키 전달 제약은 공식 문서 확인 필요 [확인필요]. (b) 로컬은 Vite `server.proxy`. **금지**: `vercel.app` ↔ Lightsail IP 크로스 사이트 `SameSite=None` 쿠키(Safari가 서드파티로 차단). 마지막 수단: refresh를 메모리에만 보관(새로고침마다 재로그인, 개발용 한정).
- **Vercel 프리뷰 도메인 대책**: 프리뷰(`*.vercel.app`)는 쿠키·CORS 허용 목록·RP ID 대상이 아니다. 프리뷰는 rewrites 프록시로 same-origin 구성하거나 로그인 없는 화면 확인용으로만 쓰고, api CORS 허용 목록에 프리뷰 와일드카드를 넣지 않는다.
- 같은 등록 도메인의 하위 도메인이라도 `api.` IP가 `app.`(Vercel)과 다르면 Safari ITP가 쿠키 수명을 제한할 수 있다 → P-8 실측 전까지 [확인필요].

### 7-2. Lightsail 단계 세부 — **[확인 대기] 해제(2026-11-11, `info/2026-11-11_lightsail-checks.md`)**
> D-012 원문은 "Lightsail 컨테이너"였다. 컨테이너 서비스에 영속 볼륨이 없어 PG 동거가 불가능하므로 **기본안을 인스턴스 + compose로 바꾸는 것은 D-012 문구 변경**이다 → 사용자 승인 대기 제안(N34). D-012의 취지(같은 서버 운영, RDS 보류, 추후 분리)는 그대로 지킨다.

| 쟁점 | 확인 결과 | 반영(제안) |
|---|---|---|
| 컨테이너 서비스 영속 스토리지 | **없음**(볼륨·마운트 파라미터 부재, 배포 수정 시 컨테이너 재생성) | **컨테이너 서비스에 PG 동거 폐기**. S2 기본안 = **Lightsail 인스턴스 4GB(2vCPU, 80GB SSD) + docker compose** [제안]. 앱=컨테이너 서비스 + 관리형 DB 안은 PG17 미제공·공개 엔드포인트 연결뿐이라 제외 |
| 하드닝(tmpfs·ulimit·읽기 전용·스왑) | 컨테이너 서비스: 설정 수단 없음 / 인스턴스: 표준 Docker·Linux로 가능 [추정] | compose에 `tmpfs`, `ulimits: core 0`, `read_only`, `mem_limit`. 호스트 스왑 비활성 또는 암호화 스왑. **TASK-093 done_when에 `swapon --show`·`sysctl` 검증 추가 제안**. D-024로 서버가 평문을 다루지 않아 우선순위는 낮아졌으나, 벤더 팩스 중계(N19 (1)) 채택 시 다시 중요 |
| IAM 역할 연동 | **미지원**(Lightsail 서비스 역할·인스턴스 프로파일 없음) | **최소 권한 IAM 사용자 액세스 키**를 해당 프로세스에만 주입, 정기 회전 절차, CloudTrail 알림 [제안]. D-024 이후 KMS 사용처는 `totp_secret`(api)·백업 암호화(jobs)·(선택) 백업 코드 페퍼뿐이므로 키를 용도별로 분리. IAM Roles Anywhere는 장기 옵션(Lightsail 적용성 미확인) |
| 시크릿 | 컨테이너 서비스 시크릿 저장소 없음(환경변수만) | 인스턴스에서 **파일 시크릿(권한 600, compose `secrets`)** 주입. SSM은 IAM 키 문제로 보류 |
| 객체 저장소 | Lightsail 객체 스토리지($1/5GB~) 또는 S3 | `ObjectStore` 포트 뒤. KMS용 IAM 키가 어차피 필요하므로 S3가 자격 면에서 단순 [추정] |
| 도메인·TLS | 인스턴스는 정적 IP + A 레코드, TLS 직접 | `api.<도메인>` A 레코드 → 정적 IP, caddy 자동 인증서, **방화벽 443 수동 개방**, SSH(22)는 관리자 IP로 제한. 정적 IPv6 없음. RP ID·오리진 불변 원칙과 충돌 없음 |
| 사설망 주의 | 같은 리전 Lightsail 리소스는 사설 IP로 방화벽 우회 도달 가능 | 인스턴스 추가 시 PG 포트는 compose 내부 네트워크에만 바인딩 |
| PG 버전 | 관리형 DB PG17 미제공 | §5-1 DB7 이전 대상 제한 명기 |

### 7-2a. 비용 비교 (USD/월, 리전별 상이, lightsail-checks §2)
| 구성 | 월 합계 [추정 포함] |
|---|---|
| **A. 인스턴스 4GB + compose(PG 동거)** — 기본안 [제안] | 약 $29~35($24 + 스냅샷 + 객체 저장소 + KMS 미조사) |
| A'. 인스턴스 2GB | 약 $16~20(프로세스 + PG에 빠듯, 비권장) |
| A''. 인스턴스 8GB | 약 $50~55 |
| B/C. 컨테이너 서비스 + 관리형 DB | $45~75(PG17 미제공으로 제외) |

### 7-3. 공통
| 항목 | 추천(미확정) |
|---|---|
| Vercel 역할 | 정적 SPA 2개(app·admin), 보안 헤더(CSP·HSTS). API 프록시 미사용. 프리뷰 배포는 스테이징 API + 별도 RP ID만 |
| KMS | ~~HMAC 키(페퍼, 수동 버전) +~~ 대칭 키(`totp_secret`, 백업 암호화). D-024로 사용자 키 래핑용 페퍼 불필요(백업 코드 해시용 HMAC은 선택). 자격 = 용도별 최소 권한 IAM 사용자 키 + 회전 + CloudTrail 알림 [제안]. S0는 `KeyProvider` 로컬 목 키 |
| 시크릿 | S0 `.env`(커밋 금지) / S2 인스턴스: 파일 시크릿(600, compose secrets) [제안]. SSM 보류 |
| 로그·모니터링 | pino → 표준 출력 → 플랫폼 로그(보존 기간 설정), 업타임 체크, 백업 실패 알림. 평문 방지(redact + 로그 누출 테스트) |
| 쿠키 | `api` 발급, `Domain` 미지정, SameSite=Lax. D-024 refresh 쿠키는 `app.`·`api.`가 같은 등록 도메인이어야 함. Vercel·AWS의 IP 대역이 달라 Safari가 서버 설정 쿠키 수명을 제한할 수 있음 [확인필요, scope-draft §5-11 P-8] |
| 비용 감 | §7-2a(기본안 약 $29~35/월) |

---

## 8. 테스트·CI·개발환경

| 항목 | 추천(미확정) |
|---|---|
| 단위·통합 | Vitest |
| DB 통합 | docker compose PG 또는 Testcontainers — **RLS 격리 테스트** |
| E2E | Playwright + Chrome 가상 인증기(PRF 지원 여부 [확인필요]) |
| 보안 테스트 | 로그 누출, 암호화 왕복·변조, 감사 체인 검증 |
| 백업 테스트 | 덤프 → 복원 → 격리 테스트(DB6), CI 또는 수동 월 1회 |
| 린트·포맷 | ESLint + Prettier(또는 Biome), **stylelint**(CSS Modules: 의미 토큰 외 색·간격 값 금지 [제안]) |
| 커밋 훅 | lefthook: lint-staged, gitleaks |
| 로컬 개발환경 | Node 22 LTS, pnpm, **docker compose**: `postgres:17`(named volume), `minio`, `mailpit`. `KeyProvider`는 로컬 목 HMAC 키. 앱 프로세스는 호스트에서 실행(빠른 리로드)하고 S1에서 컨테이너 실행도 검증 |
| 외부 벤더 | 테스트베드·Fake 어댑터, 실제 발송 차단 플래그 |

---

## 9. 리포 구조 제안 (v0.3)

```
bozone/
├─ SPECS.md
├─ plan/  info/
├─ apps/
│  ├─ web/                           # 사용자 PWA (Vite + React, CSS Modules) → Vercel. 모바일 반응형
│  │  └─ src/{routes,features/{customers,claims,auth,unlock},platform,api}
│  ├─ admin/                         # 운영자 콘솔 → Vercel
│  ├─ api/                           # Fastify (bz_app 풀 + modules/sensitive 전용 bz_crypto 풀, §4-3)
│  │  └─ src/{plugins/{tenant,auth,audit},modules/{customers,claims,policies,consents,delivery,billing,sensitive},db}
│  │                                 # (v0.5, N38 미결) apps/crypto-worker 제거. 서버 렌더·평문 중계 채택 시 sensitive를 별도 앱으로 분리
│  ├─ jobs/                          # pg-boss 소비자 (bz_jobs)
│  └─ mobile/                        # (D-011, PoC 후) Expo 웹뷰 셸: 브릿지·푸시·딥링크만
├─ packages/
│  ├─ shared/                        # zod 스키마, 타입, 템플릿 엔진, 코드값, 포트 인터페이스, API 클라이언트
│  ├─ query/                         # TanStack Query 훅 (web·admin 공유. admin이 안 쓰면 apps/web으로 이동)
│  ├─ ui/                            # Radix + CSS Modules 컴포넌트(L2)·패턴(L3)
│  ├─ design-tokens/                 # tokens.json(원천) → tokens.css / tokens.ts
│  ├─ crypto-core/                   # 봉투 형식·AAD·HPKE 래퍼. 브라우저(apps/web) 암복호화 + 서버는 헤더 검사 순수 함수만 (D-024, extensibility §8 R4)
│  └─ db/                            # Drizzle 스키마, SQL 마이그레이션, 시드
├─ infra/
│  ├─ docker/                        # compose.yml(로컬), compose.prod.yml(S1·S2), Dockerfile
│  ├─ runbooks/                      # db-backup.md, db-restore.md, deploy.md
│  └─ aws/                           # IAM·KMS·버킷 정책 (Lightsail 결과 후)
├─ data/{insurers,claim-forms}/
└─ tooling/
```
- v0.2 대비: `apps/mobile`을 얇은 셸로 축소, `modules/fax` → `modules/delivery`(N19 대비, 이름만), `infra/runbooks` 추가.
- 파일 충돌 영역: `packages/crypto-core` + `apps/api/src/modules/sensitive`(트랙 2) / `apps/api/src/modules/customers`(트랙 3) / `packages/shared/templates` + `apps/web/src/features/claims`(트랙 4, 브라우저 PDF 생성 포함) / `apps/api/src/modules/delivery`(트랙 5) / `packages/ui` + `packages/design-tokens`(UI 트랙) / `infra/*`(데브옵스) / `packages/db`는 **단일 소유자**로 직렬화.

---

## 10. 리스크와 PoC 우선순위
1. ~~**PRF 실기기 PoC**(D-011 조건)~~ → D-024로 PRF 의존 소멸, **목적 소멸(N32)**. 대체 PoC(웹뷰 WebCrypto 키 영속성 + 브라우저 PDF 생성·내보내기, scope-draft §5-11 P-1·P-3·P-4·P-6)로 교체하는 안은 **N32 미결**. 신규 확인 항목: P-5(X25519/P-256 IndexedDB 왕복·HPKE decap), P-7(하위 도메인 iframe 저장소), P-8(api 하위 도메인 쿠키 수명).
2. **pdf-lib 한글 서브셋 + 보험사 PDF 오버레이 PoC**.
3. **Lightsail 영속 스토리지·하드닝** [확인 대기] → 결과에 따라 §7-2 분기.
4. RLS + Drizzle `SET LOCAL` 트랜잭션 래퍼 PoC.
5. 백업·복구 훈련(DB6) 1회.
6. 전달 채널(N19) 결정 후 해당 어댑터 PoC(팝빌 테스트베드 또는 대행자 인계 흐름).

---

## 11. 사용자 결정 질문 현황
- 결정: N8(D-008), N9 호스팅·N12(D-012), N11(D-011 조건부), N14(D-010a), N15(D-015), N18(D-018)
- 미결: N1~N7, N16, N17, 신규 N19(전달 채널), N20(PoC 실패 시 후퇴), N21(도메인 전 데이터), N22(Lightsail 단계 위상), N23(variant 방식)

---

## 12. SPECS.md '기술스택' 반영 상태 (2026-11-04 반영)

| # | SPECS 항목 | 반영 내용 | 상태 |
|---|---|---|---|
| 1 | react | SPA·PWA, admin 웹 (기존 문구 유지) | 반영됨 |
| 2 | 앱 | Expo 개발 빌드(prebuild) + react-native-webview 원격 URL 셸(PoC 조건부, D-011) | 반영됨 |
| 3 | backend | Node.js + TypeScript + Fastify | 반영됨 |
| 4 | DB | PostgreSQL. 같은 서버 운영 후 분리(RDS 보류) | 반영됨 |
| 5 | 스타일 | Radix UI + CSS Modules, 토큰 원천 tokens.json | 반영됨 |
| 6 | 상태관리 | TanStack Query + Zustand | 반영됨 |
| 7 | middlewares | 미결(§4-2 추천) | 미반영 |
| 8 | 배포 단계 | 로컬 docker compose → Lightsail(도메인 연결) → 추후 EC2·DB 분리 | 반영됨 |
| - | 빌드(Vite)·라우터·폼·ORM·큐·외부 벤더 | 추천(미확정) | 미반영 |
