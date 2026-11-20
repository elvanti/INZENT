# @bozone/web

설계사용 웹 앱(PWA)과 고객용 공개 서명 페이지(`/sign`)를 담는다. 정식 화면은 이 앱 하나뿐이다. `test/poc/*.old` 프로토타입은 참조 전용이다.

## 실행 (루트에서)

```bash
pnpm install
pnpm dev                              # vite 개발 서버. /v1 요청은 로컬 API로 프록시한다
pnpm --filter @bozone/web build       # 타입 검사 후 빌드(dist/, 서비스워커 sw.js 포함)
pnpm preview                          # 빌드 결과를 배포와 같은 보안 헤더로 띄운다(security-headers.json)
npx vitest run front/web              # web 테스트만 실행. 전체 테스트는 pnpm test
node tooling/csp-check/check.mjs front/web/dist front/web/security-headers.json   # 빌드 산출물 CSP 검사
```

API는 `back/api`(`pnpm --filter @bozone/api dev`)를 따로 띄운다.

## 환경변수

| 이름 | 쓰는 곳 | 뜻 |
|---|---|---|
| `VITE_API_BASE_URL` | 브라우저 코드(`platform/api`, `features/sign/api.ts`) | API 출처. 비우면 같은 출처(`/v1`)로 호출한다. 개발할 때는 비워 두고 프록시를 쓴다 |
| `BZ_DEV_API` | `vite.config.ts`(dev·preview 프록시) | `/v1`을 넘길 로컬 API 주소. 지정하지 않으면 기본값을 쓴다 |

값과 비밀은 이 파일에 적지 않는다(루트 `env.md`, 커밋 금지).

## 구조

구조의 원천은 루트 `ARCHITECTURE.md`다(위치표 §0, 앱 내부 §4, 데이터 계층 §5). 요약은 아래와 같다.

```
src/
  main.tsx
  app/        routes.tsx · AppLayout · 프로바이더
  pages/      <X>Page.tsx — 조합만 한다(fetch·도메인 계산 금지)
  features/   <기능>/ (auth · claims · customers · coverage-analysis · org · security · sign)
  platform/   api/(서버 호출 기반) · keystore/(브라우저 암호화의 유일한 진입점)
  state/      클라이언트 상태
test/         vitest + jsdom
security-headers.json   보안 헤더 단일 원천(CSP 등)
```

- 다른 feature의 내부 파일은 import하지 않는다. Web Crypto 전역은 `platform/keystore` 밖에서 쓰지 않는다(lint로 강제).
- 서버 상태 관리는 RTK Query로 옮기는 중이다(D-041, R47 이후). 전환 기간에는 기존 TanStack Query 파일이 남아 있다(ARCHITECTURE §5·§7).
- 서비스워커는 앱 셸(정적 자산)만 캐시한다. API(`/v1/`)는 캐시하지 않고 탐색 폴백에서도 뺀다.

## 화면

| 주소 | 화면 |
|---|---|
| `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/invite`, `/select-tenant` | 인증·조직 선택 |
| `/` | 홈 |
| `/customers`, `/customers/new`, `/customers/:id`, `/customers/:id/edit` | 고객 |
| `/claims`, `/claims/new`, `/claims/:id`, `/claims/:id/edit` | 청구 |
| `/coverage` | 보장분석 |
| `/security` | 기기·2단계 인증 |
| `/organization` | 조직·구성원 |
| `/sign` | 고객용 비대면 서명(로그인 없음) |
