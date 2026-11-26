# UI 스택 조사 (주소 검색 · 첨부 한도 · shadcn/CSP)

확인일: 2026-11-26. 표기: [확인] = 출처 페이지에서 직접 확인, [추정] = 근거로 미루어 판단, [미확인].
기존 info/ 보고서와 겹치는 주제 없음(claim-forms-and-fax는 양식·팩스 업체 중심이라 첨부 한도는 새로 조사).
대상 CSP(front/nginx/security-headers.conf): `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'` (frame-src 지정 없음 → default-src 'none' 상속).

## 1. 한국 주소 검색 (도로명 + 지번)

### 1.1 행안부 도로명주소 검색 API (juso.go.kr)
- [확인] 공공데이터포털 "실시간 주소정보 조회(검색API)": 무료, 시스템당 승인키 1개, 신청 즉시 이용, JSON/XML, 이용허락범위 제한 없음. 일일 트래픽 수치는 페이지에 없음. https://www.data.go.kr/data/15057017/openapi.do
- [확인] 주소기반산업협회 도움센터 답변(검색 발췌): 호출 건수 제한은 없고 DDoS 수준 과다 호출 시 IP 차단. 개발·운영 호출 도메인은 같고 망(인터넷망/행정망) IP가 달라 방화벽 허용 필요. 게시 일자는 열람 실패로 미확인. https://eng.juso.go.kr/addrlink/qna/qnaDetail.do?bulletinRefSn=129004 (직접 열람 실패, 검색 발췌 기준)
- [확인, 2022-01 기준 2차 자료] 일일 제한 없음, 5초당 10건 제한, 운영키 무기한/개발키 7·30·90일, 승인키는 서버 IP(URL) 단위로 서버마다 신청. 현재도 같은지 [미확인]. https://abruption.github.io/posts/Address-API-Technical-review/
- [확인] 오류 코드 22(일일 허용량 초과), 23(초당 초과), 29(차단 IP), 30/31(키 미등록/만료) 존재(검색 발췌).
- [추정] 승인키가 서버 IP 단위이고 가이드가 서버 언어(JSP/ASP/PHP) 기준이라 브라우저 직접 호출은 부적합. 블로그 사례도 서버 경유(https://wslee94.github.io/posts/Juso). CORS 허용 여부는 [미확인].
- 응답 필드(roadAddr, jibunAddr, zipNo 등)는 공식 가이드 페이지(business.juso.go.kr/addrlink/openApi/apiExprn.do 등 URL 추정)가 404/내용 없음으로 직접 확인 못 함 → [미확인]. 구현 전 사람이 승인키 신청 화면에서 확인 필요.

### 1.2 카카오(다음) 우편번호 서비스
- [확인] 스크립트 `//t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js`, popup(.open) 또는 embed(.embed, iframe), 키 불필요, "사용량 제한 없음", 기업·상업 무료. 데이터는 행안부 도로명주소 DB. 하단 로고 숨김·스크립트 수정 시 이용 제한 가능. 인트라넷 비공식 지원. 참조 도메인·검색결과 로그 수집. https://postcode.map.kakao.com/guide
- CSP 영향 [추정, CSP 규칙 기반]: script-src에 t1.kakaocdn.net 추가 필요(외부 스크립트가 앱 출처에서 실행 → 키를 브라우저에 두는 이 앱에서는 공급망 위험이 큼). embed/layer 모드는 frame-src 추가, popup 모드는 별도 창이라 frame-src 불필요하나 외부 스크립트는 여전히 필요. style-src/connect-src 영향은 [미확인]. 현 정책의 핵심(script-src 'self')을 깨므로 비추천.
- 검색어는 사용자 브라우저 → 카카오로 직접 전송(우리 서버 경유 아님).

### 1.3 그 밖의 선택지
- 카카오 로컬 API(REST 키 필요, 서버 호출 가능, 일일 쿼터 있음 — devtalk 사례로만 확인, 수치 미확인): https://devtalk.kakao.com/t/faq-api/60356 . 키·약관 부담이 juso API보다 큼. [추정]
- 공공데이터 파일 내려받아 자체 색인(도로명주소 DB 전체): 검색어 외부 유출 0, 대신 월 갱신·검색엔진 운영 부담 [추정]. 후속 단계 후보.

### 1.4 추천: api 서버가 juso API를 프록시
- 장점 [추정]: script-src/frame-src 변경 없음(connect-src 'self' 유지) · 승인키가 서버에만 있어 브라우저 노출 없음(키가 서버 IP 단위라 오히려 필수) · 호출 한도·캐시·레이트리밋을 서버에서 통제 · 외부로 나가는 출처 IP가 사용자가 아니라 서버 1개(사용자 IP 비노출).
- 단점 [추정]: 서버가 검색어를 평문으로 본다(주소는 DB에는 암호화 저장하지만 검색어는 서버 메모리·로그에 노출 가능 → 로그에 쿼리 기록 금지 필요) · 서버 IP 단위 키라 스테이징/운영 IP별 신청 · 다수 설계사 동시 자동완성 시 5초당 10건 제한(2차 자료)에 걸릴 수 있어 디바운스+서버 큐/캐시 필요 · juso 장애 시 입력 불가(수기 입력 폴백 필요).
- 개인정보 관점 정리: 검색어는 "주소 일부"이며 특정 고객과 연결되려면 서버가 인증된 사용자와 묶어 로그를 남길 때뿐. 서버는 검색 요청을 설계사 계정과 연결해 저장하지 않고 승인키 계정 단위로만 juso에 전달하면 juso는 서버 IP만 본다. 단, 검색 중 입력되는 상세 주소(동·호수)는 검색어에 넣지 않고 로컬 입력으로 분리하는 것을 권장 [추정].

## 2. 보험금 청구 첨부 한도

공개 자료가 매우 적다. 확인된 것만 기록한다.
- [확인] KB손해보험: 팩스는 청구 1건당 최대 100장(페이지), 초과 시 홈페이지 업로드·방문·우편. 팩스 100만원 이하만, 5천만원 이상·사망보험금·위임 청구는 원본 우편/방문. 모바일/PC 업로드의 장수·용량·형식은 페이지에 명시 없음. 이메일 청구 접수는 안내 없음. (페이지 본문이 깨져 일부는 추정 해석) https://www.kbinsure.co.kr/CG205010001.ec
- [확인] 실손24: 병원 전자전송은 계산서·영수증, 세부산정내역서, 처방전 3종. 진단서·입퇴원확인서 등은 가입자가 사진으로 실손24 앱·웹에서 첨부. 파일 장수·용량·형식 기준은 공개 안내에 없음. 전송대행기관 1811-3000. https://korea.legal/wiki/실손24-전산청구-서류와-추가서류-안내 , https://www.korea.kr/news/policyNewsView.do?newsId=148972935
- [확인] NH농협손해보험 양식: 청구금액 200만원 이하는 사본 제출 가능(원본/사본 규정이 보험사별로 다름). 삼성화재: 100만원 이하 모바일 촬영 청구 가능. https://samsungfire.com/m2/customer/paper/paper01_m05.html
- [확인(2차 블로그, 신뢰 낮음)] 장수·MB 통일 기준 없음, 앱별로 상이. 교보생명 앱 형식 TIF/TIFF/JPEG/PNG(출처: reconlab 블로그). https://issuespot.co.kr/articles/mobile-claim-photo-check
- [미확인] 삼성화재·현대해상·DB·메리츠·한화 등 앱·이메일의 장수/용량 한도는 공개 페이지에서 찾지 못함(앱 접수 화면 내부).

### 50장 상한 평가 (추정)
- 근거: 확인된 유일한 수치가 KB 팩스 100페이지/건이고, 일반 실손 청구(영수증+세부내역서+진단서 등)는 보통 한 자리~십수 장. 장당 크기는 보험사 앱 한도 미공개라 압축 후 장당 1~2MB 수준으로 맞추는 것이 안전(근거는 일반 업로드 관행, 확인 아님).
- 권장: 청구 1건당 최대 50장은 팩스 100페이지의 절반이라 합리적. 코드에서는 상수(설정값)로 두고, 보험사별 한도 테이블을 나중에 얹는 구조 권장. 팩스 채널은 보험사별 장수 한도(KB 100)를 초과하면 분할 전송 또는 업로드 안내. 총 용량 상한(예: 건당 합계 50MB)과 장당 상한(예: 10MB, 업로드 전 리사이즈)을 별도 설정 권장.

## 3. shadcn/ui + Tailwind 4 + React 19 + Vite, CSP

### 3.1 버전·설치
- [확인] npm `shadcn` 최신 4.23.1(2026-11-26 레지스트리 조회). `pnpm dlx shadcn@latest init`. https://registry.npmjs.org/shadcn/latest
- [확인] 변경이력: 2026-07부터 신규 init 기본이 Base UI(Radix 선택 가능), 7월 Toast 컴포넌트(Base UI 기반) 추가, 9월 `cn` 패키지로 이전(`shadcn migrate cn`, clsx·tailwind-merge 제거 가능). https://ui.shadcn.com/docs/changelog
- [확인] Vite 수동 설치: `tailwindcss`+`@tailwindcss/vite` 설치, CSS에 `@import "tailwindcss"`, tsconfig `@/*` alias, vite.config에 플러그인과 alias, `shadcn@latest init`. https://ui.shadcn.com/docs/installation/vite
- [확인] Tailwind v4는 components.json `tailwind.config`를 빈 문자열로. 모노레포는 각 워크스페이스에 components.json 필요, `style`·`iconLibrary`·`baseColor` 동일, 앱 쪽 alias는 `@workspace/ui/...`(패키지 exports에 노출). https://ui.shadcn.com/docs/monorepo
- 현재 repo(front/ui/components.json): style new-york, tailwind.config "", css는 `../web/src/app/global.css`, alias가 `@/shadcn`, 의존성은 radix-ui 1.8.1, sonner 2.0.8, cmdk 1.1.1, react-day-picker 10.0.2. 공식 모노레포 예시는 css를 packages/ui 쪽에 두는 구조(앱 쪽 css 참조는 반대) — 현재 구조와 다르므로 `shadcn add`가 CSS 변수를 web 쪽 global.css에 쓰는지 확인 필요 [추정].

### 3.2 CSP style-src 'self' 영향
규칙 [확인, MDN]: `<style>` 요소·HTML의 style 속성·`setAttribute('style')`·`cssText`는 차단. `el.style.prop = v`는 차단 안 됨. `setProperty`·`insertRule`은 MDN 페이지가 불명확 → 실측 필요. https://developer.mozilla.org/docs/Web/HTTP/Headers/Content-Security-Policy/style-src
- React의 style prop: 개별 프로퍼티 대입 방식이라 SPA(CSR)에서는 통과 [추정, React 구현 지식]. 같은 이유로 Radix의 위치 계산 인라인 스타일(Popper 등), cmdk의 `style.setProperty("--cmdk-list-height")`는 통과 가능성이 높으나 setProperty는 위 MDN 불명확 항목 → 실측 필수.
- 차단되는 것(확인):
  1. **sonner 2.0.8**: dist/index.mjs 첫머리의 `__insertCSS`가 `document.createElement('style')`로 `<head>`에 주입, nonce 없음 → style-src 'self'에서 차단되어 토스트 스타일이 사라진다. 우회: `sonner/dist/styles.css`를 직접 import(번들 CSS로 빌드)해도 JS 주입은 남아 콘솔 위반만 발생(차단돼도 직접 import가 있으면 외관은 정상) [추정], 또는 pnpm patch로 주입 제거, 또는 대체(Radix Toast는 이미 repo 의존성에 있음, Base UI Toast). 근거: https://unpkg.com/sonner@latest/dist/index.mjs , https://registry.npmjs.org/sonner/latest , 이슈 https://github.com/emilkowalski/sonner/issues/394 (닫힘, 수정 내용·버전 미확인).
  2. **Radix ScrollArea**: Viewport가 `<style dangerouslySetInnerHTML>`로 스크롤바 숨김 CSS를 렌더, `nonce` prop은 받음(정적 nginx는 요청별 nonce 불가). 우회: ScrollArea 미사용(overflow-auto+Tailwind) 또는 해당 규칙을 전역 CSS로 옮기고 style 요소는 무시. 근거 https://unpkg.com/@radix-ui/react-scroll-area@latest/dist/index.mjs
  3. **Radix 모달류(Dialog/Sheet/AlertDialog/Select/DropdownMenu 등)의 스크롤 잠금**: react-remove-scroll → react-remove-scroll-bar가 `body[data-scroll-locked]` CSS를 react-style-singleton으로 `<style>` 주입, nonce는 `get-nonce`의 setNonce 또는 `__webpack_nonce__`에서만 읽음. 내용(스크롤바 폭 보정값)이 동적이라 해시 허용 불가. 차단 시 모달은 뜨지만 배경 스크롤 잠금·폭 보정이 안 되는 것으로 추정(기능 파손은 아니고 UX 저하). 우회: 모달 열림 시 `body` 스타일을 CSS 클래스/`data-scroll-locked` 규칙으로 번들 CSS에 미리 넣는다(주입 CSS와 같은 규칙을 정적 CSS에 복제) [추정]. 근거 https://unpkg.com/react-style-singleton@latest/dist/es2015/singleton.js , https://unpkg.com/react-remove-scroll-bar@latest/dist/es2015/component.js , https://unpkg.com/get-nonce@latest/dist/es2015/index.js
- 문제 없음(확인): **cmdk 1.1.1** — `<style>` 생성 없음(인라인 style 객체·CSS 변수 setProperty만). https://unpkg.com/cmdk@1.1.1/dist/index.mjs
- **vaul**: 소스상 `import './style.css'`(빌드시 JS에서 `<style>` 주입하는 형태일 수 있음, dist 미확인) + 런타임 `el.style.x` 대입, `document.body.style.pointerEvents`. dist 주입 여부 [미확인] → 실측. https://raw.githubusercontent.com/emilkowalski/vaul/main/src/index.tsx
- **react-day-picker 10.0.2**: `./style.css` export 제공(번들 CSS로 import 가능). 런타임 `<style>` 주입 여부는 미확인이나 CSS 파일 방식이라 [추정] 문제 없음. https://unpkg.com/react-day-picker@latest/package.json
- **recharts 3.11.1**: 진입점은 re-export뿐이라 `createElement("style")` 직접 증거 없음. 과거 CSP 이슈(#735, 문자열 길이 측정) 존재, 내용은 미확인 → 실측 필요. https://github.com/recharts/recharts/issues/735
- **Base UI(shadcn 새 기본)**: ScrollArea.Viewport, Select.Popup/List(alignItemWithTrigger)가 `<style>` 렌더. `CSPProvider disableStyleElements`로 style 요소 렌더 자체를 끌 수 있고(스크롤바 숨김 CSS는 직접 제공), nonce도 지원. 정적 호스팅에선 `disableStyleElements`가 맞음. 모달 스크롤 잠금 방식은 미확인. https://base-ui.com/react/utils/csp-provider
- 일반 우회 요약: ① 해당 컴포넌트 회피/대체 ② 라이브러리 CSS를 번들 CSS로 직접 import하고 런타임 주입은 무시 ③ 요청별 nonce는 정적 nginx에서 불가(고정 nonce는 무의미) ④ `unsafe-inline`·`style-src-elem` 완화는 비추천(정책 후퇴).
- 검증 방법(권장): 프로덕션 빌드를 CSP 헤더 그대로 띄워 Dialog·Select·ScrollArea·Toast·Drawer를 열고 콘솔의 `Refused to apply/inline style` 개수를 기록. 같이 `grep -R "createElement(\"style\")\|createElement('style')" node_modules/{sonner,vaul,recharts,...}`.

### 3.3 Pretendard 자체 호스팅
- [확인] npm `pretendard` 1.3.9, OFL-1.1(상업 사용·수정·재배포 가능, 폰트 단독 판매 금지). 가변: `variable/` 아래 CSS(pretendardvariable.min.css), 폰트 파일 `PretendardVariable.woff2`, 패밀리명 "Pretendard Variable", weight 45–920, 동적 서브셋(`pretendard-dynamic-subset`)은 unicode-range 분할. https://github.com/orioncactus/pretendard , https://registry.npmjs.org/pretendard/latest
- [확인] Fontsource에는 정적 `@fontsource/pretendard`가 있음(가변 `@fontsource-variable/pretendard` 존재는 확인 못 함). https://fontsource.org/fonts/pretendard/install
- 자체 호스팅 시 CSP: font-src 'self' 로 충분(CSS는 번들 CSS에 포함, 폰트 woff2는 같은 출처). CDN 예시 URL은 쓰지 않는다. 풀 가변 woff2는 크기가 커서(약 2MB 내외, 추정) 동적 서브셋 가변판 권장. 패키지 내 정확한 파일 경로는 설치 후 확인 필요.

### 3.4 QR(`qrcode` 패키지)
- [확인] `toDataURL`(data URI, PNG 기본), `toCanvas`, `toString({type:'svg'})`. https://github.com/soldair/node-qrcode
- CSP: img-src에 이미 `data:`와 `blob:`이 있어 `<img src={dataURL}>`는 허용. canvas 그리기는 CSP 영향 없음. [추정] svg 문자열은 `dangerouslySetInnerHTML`로 넣기보다 `data:image/svg+xml` img 또는 canvas 권장(XSS면). 결론: 추가 CSP 변경 불필요. otpauth URI(비밀 시크릿 포함)는 서버로 보내지 않고 브라우저 생성이 맞다 — 현재 구조와 일치.

## 출처 요약
- https://www.data.go.kr/data/15057017/openapi.do
- https://abruption.github.io/posts/Address-API-Technical-review/
- https://postcode.map.kakao.com/guide
- https://www.kbinsure.co.kr/CG205010001.ec
- https://www.korea.kr/news/policyNewsView.do?newsId=148972935
- https://ui.shadcn.com/docs/installation/vite , /docs/monorepo , /docs/changelog
- https://base-ui.com/react/utils/csp-provider
- https://developer.mozilla.org/docs/Web/HTTP/Headers/Content-Security-Policy/style-src
- unpkg/npm 소스 확인 링크는 본문 각 항목에 병기

## 막힌 점
- juso 공식 개발자센터 안내 페이지(business.juso.go.kr)는 일부 URL 404, 일부 본문 없음, eng.juso.go.kr 직접 연결 실패. 호출 한도·응답 필드·CORS는 2차 자료·검색 발췌 기준.
- 보험사 앱·이메일 첨부 한도는 공개 페이지에 없음(앱 내부 화면). 직접 보험사 문의 또는 앱 화면 확인 필요.
- 런타임 CSP 위반은 정적 소스 확인까지만 함(브라우저 실측 안 함).

## 결론 표

| 항목 | 추천 | 근거 | 남은 확인 |
|---|---|---|---|
| 주소 검색 | api 서버가 juso 검색 API 프록시(+디바운스·캐시·쿼리 미로깅) | 키가 서버 IP 단위·키 비노출·CSP 변경 불필요, 카카오 우편번호는 외부 script/iframe이라 script-src 'self' 위배 | 현행 호출 한도(5초 10건?), 응답 필드, 승인키 신청(스테이징/운영 IP), CORS |
| 카카오 우편번호 | 비추천 | 외부 스크립트가 키를 다루는 앱 출처에서 실행, frame-src 추가 필요 | 없음 |
| 첨부 상한 | 50장 유지(설정값)+장당 10MB·합계 상한 별도, 팩스는 KB 100p 기준 분할 | KB 팩스 100페이지만 공개 확인, 나머지 비공개 | 주요 보험사 앱·이메일 한도(문의) |
| shadcn 설치 | `shadcn@4.23.1`, TW v4 `config:""`, 워크스페이스별 components.json | 공식 문서 | 현 CSS 위치(web/global.css)와 공식 모노레포 구조 차이의 add 동작 |
| Radix vs Base UI | 당분간 Radix 유지하되 ScrollArea 회피, 모달 스크롤잠금 CSS 사전 포함 | 인라인 `<style>` 주입 3건 확인(ScrollArea, remove-scroll-bar) | Base UI 전환 시 스크롤 잠금 방식 |
| sonner | 대체(Radix Toast 이미 의존성) 또는 pnpm patch+styles.css 직접 import | 2.0.8이 `<style>` 주입, nonce 없음 | 실측, patch 필요 시 유지 비용 |
| cmdk / react-day-picker / recharts / vaul | cmdk OK, day-picker는 style.css import, recharts·vaul 실측 | cmdk 소스 확인, 나머지 소스 증거 불충분 | CSP 헤더 적용 프로덕션 빌드에서 콘솔 위반 수집 |
| Pretendard | `pretendard` 1.3.9(OFL) 가변 동적 서브셋 번들 | 자체 호스팅이라 font-src 'self' 충분 | 패키지 내 파일 경로·용량, 서브셋 로딩 확인 |
| QR | `qrcode` toDataURL/toCanvas | img-src에 data: 이미 허용 | svg 사용 시에만 별도 검토 |
