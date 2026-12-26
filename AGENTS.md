# AGENTS.md — 이 저장소에서 일하는 코딩 에이전트용 안내

사람용 소개는 `README.md`, 기능 명세는 `SPEC.md`, API 형식은 `back/api/openapi.json`을 본다. 이 문서는 코드를 고칠 때 지켜야 할 규칙과 자주 틀리는 점만 적는다.

## 1. 기본

- 문서·주석·커밋 메시지·오류 문구는 한국어로 쓴다. 주석은 코드가 보여 주지 못하는 이유만 짧게 쓴다.
- 작업 전에 고칠 코드와 그 호출부·테스트를 읽는다. 같은 일을 하는 도우미가 이미 있으면 그것을 쓴다.
- 범위 밖 리팩터링, 새 의존성, 쓰이지 않을 선택지·설정은 넣지 않는다.
- **펫·배상책임 청구는 보류다.** 사용자가 넣기로 할 때까지 그쪽 템플릿·양식 작업을 하지 않고 추천하지도 않는다.

## 2. 명령

```sh
pnpm install                               # .githooks 설정 포함
pnpm verify                                # lint·format·typecheck·test·생성물 일치(전체, 수 분)
pnpm exec vitest run <경로>                 # 테스트 일부. 반드시 저장소 루트에서 실행
pnpm --filter <패키지> typecheck
pnpm exec prettier --write <파일>
node tooling/verify/generated.mjs openapi  # API 스키마를 바꿨으면 openapi.json 다시 만들기
node tooling/verify/generated.mjs codegen  # 그다음 웹 RTK Query 코드(front/web/src/platform/api/generated.ts)
node tooling/verify/generated.mjs tokens   # 디자인 토큰을 바꿨으면
```

- 웹 테스트는 글꼴 등 고정 자료 경로가 루트 기준이라 루트에서 `pnpm exec vitest run front/web/...`로 돌린다.
- DB 테스트는 PGlite(인메모리 PostgreSQL)로 돈다. 실제 PostgreSQL 검사는 CI의 `db-postgres` 잡이 한다.

## 3. 구조와 경계

| 경로 | 역할 |
|---|---|
| `packages/shared` | 프론트·백 공용 도메인 엔진(순수 로직). 다른 `@yuzu/*`를 import 하지 않는다 |
| `packages/crypto-core` | 브라우저 암호화(봉투·HPKE 래핑) |
| `back/api` | Fastify + zod. 모듈은 `src/modules/<이름>/routes.ts` |
| `back/db` | SQL 마이그레이션, DB 테스트 |
| `back/jobs` | 운영 CLI(migrate·seed:import·audit:verify 등) |
| `front/web` | React + Redux Toolkit/RTK Query. 기능은 `src/features/<이름>` |
| `front/ui`, `front/pdf`, `front/design-tokens` | 공용 UI, 브라우저 PDF, 토큰 |
| `data/` | 보험사·양식·템플릿·약관(기준 데이터 원천) |

ESLint(`tooling/eslint`)가 막는 경계:

- `front`↛`back`, `back`↛`front`, `packages`↛`front`·`back`. 상대 경로로 우회하지 않는다. 내부 패키지는 `@yuzu/<이름>`으로 import.
- **R9:** `db.crypto`(bz_crypto 풀)는 `back/api/src/modules/sensitive`와 조립 루트(`server.ts`·`container.ts`)에서만 쓴다. 계산 속성(`db[k]`, `{ [k]: x } = db`)으로 우회하지 않는다.
- 암호문 칼럼 이름(`rrn_enc`, `values_enc` 등)은 `sensitive` 모듈 밖 코드에 쓰지 않는다(테스트가 검사). 다른 모듈이 필요하면 `sensitive/index.ts`에 도우미를 내보낸다.
- `.old` 표식이 붙은 경로는 import 하지 않는다.

## 4. DB

- **병합된 마이그레이션은 고치지 않는다.** 바꿀 일이 있으면 다음 번호(`back/db/migrations/00NN_<설명>.sql`)로 새로 만든다. 아직 main에 들어가지 않은 같은 PR 안의 마이그레이션만 고칠 수 있다.
- 업무 테이블은 `tenant_id` + RLS `FORCE`. 마이그레이터는 RLS를 우회하지 못하므로 데이터 보정 `UPDATE`는 그 테이블의 `FORCE`를 잠시 풀고 한다(0040·0041 참고).
- `SECURITY DEFINER` 함수: `SET search_path = pg_catalog, pg_temp`, 소유자 `bz_owner`, `REVOKE EXECUTE ... FROM PUBLIC` 뒤 필요한 역할에만 `GRANT`.
- `bz_app` 권한은 칼럼 단위다. 새 칼럼을 앱이 읽거나 쓰면 칼럼 `GRANT`를 같이 넣는다. 래핑본(`data_key_wrap`)처럼 `bz_app`이 일부러 못 읽는 것도 있다.
- 최종 규칙(상태 전이·불변 기록·소유 검사)은 트리거에 둔다. API 검사는 빨리 거절하려는 것이다.
- 잠금 순서는 **청구 → 자식 행(대상·문서·서명 요청)** 이다. 반대 순서로 잡으면 교착이 난다. 나중에 그 행을 `UPDATE`할 트랜잭션은 처음부터 `FOR NO KEY UPDATE`로 잡는다(`FOR SHARE` 둘이 서로를 기다리는 교착 방지).
- 고객 인증 링크 쿠폰(0055): 몫(`coupon_wallet`)은 DEFINER 함수(`coupon_grant`·`coupon_distribute`·`unclaimed_submit`)로만 바뀌고 원장(`coupon_ledger`)은 추가만 된다. 링크 발급 검사(내 몫 ≥ 열린 내 링크)는 `unclaimed_request` AFTER INSERT 트리거에 있다. 사용은 고객 제출 때 1장이다. 결제가 생기기 전까지 개발·스테이징은 테스트 충전(0070 `coupon_test_charge`, 원장 kind `test_charge`, `POST /v1/coupons/test-charge`)으로 내 몫을 채운다. 운영은 API가 404로 막는다(`couponTestChargeAllowed`). 개인 구매(0071, `/coupons`. 구독 결제 `/billing`과 별개)는 묶음(`ref.coupon_bundle`)을 `coupon_test_purchase`로 산다(주문 `coupon_order` + 원장 `purchase`, 주문당 원장 1행). 토스 연동 전이라 같은 스위치로 개발·스테이징만 시험 결제, 운영은 503이다. 토스를 붙일 때는 결제 승인 확인 뒤 지급하는 새 함수·`payment` 값을 새 마이그레이션으로 넣는다. 개발자 계정(0072, `app_user.developer`, 지금은 fillingone@naver.com 하나. 앱은 못 바꾼다)만 개발·스테이징에서 테스트 충전과 다른 계정에 쿠폰 보내기(`coupon_dev_lookup`·`coupon_dev_grant`, 원장 `dev_grant`, `/coupons` 화면)를 쓴다. 나머지 계정은 시험 결제로만 채운다.
- 공공데이터 검색은 DB에 담아 둔 자료에서만 찾는다. 검색 중 외부 API를 부르지 않고 `bz_app`은 읽기만 한다(0066). 검색은 `ref.public_file_import`에 기록된 자료만 쓰고, 없으면 503(`reference_not_ready`)이다. 자료는 주 1회 갱신한다(2026-12-12 사용자 결정, 0068): 병원·약국 기본목록과 e약은요 설명(`ref.medical_facility`·`ref.drug_info`)은 호스트 cron이 `jobs public:refresh`(`bz_jobs`)로 data.go.kr에서 받아 통째로 바꾼다(`docs/public-data-refresh.md`). API 프로세스 안에서 동기화하지 않는다. 다 받지 못하거나 요양기호가 지금 자료와 80% 미만 겹치면 바꾸지 않는다. 파일(`facility-`·`easy-` 폴더)은 첫 자료이거나 API 갱신보다 최근일 때만 들어간다.
- 병원 세부정보(0062: `ref.medical_facility_detail`·`_transit`·`_specialty`)는 API가 아니라 파일 자료다. 새 분기 파일은 `node tooling/public-data/hira-files.mjs detail <YYYY-MM> <세부정보.csv> <교통정보.csv> <전문병원지정분야.csv>`로 `data/public-reference/hira-<YYYY-MM>/`을 새로 만들어 커밋한다. 질병코드(0063)·진료과목·의약품 목록(0064)도 파일 자료다. 병원·약국 기본목록(0065)·e약은요(0067) 파일은 주간 API 갱신 전 첫 자료다(`hira-files.mjs disease|dept|drug|facility ...` → `kcd-<기준일>/`·`dept-<기준월>/`·`drug-<기준일>/`·`facility-<기준월>/`). CP949 확장 글자(쾃 등)가 있으면 먼저 `iconv -f CP949 -t UTF-8`로 바꾼다. 배포의 `seed:import`가 종류마다 가장 최근 폴더를 보고 바뀌었을 때만 통째로 바꾼다(`bz_app`은 읽기만).
- 청구 상태 전이 표는 DB `ref.claim_status_transition`과 `packages/shared/src/claims/status.ts`가 같아야 한다(테스트가 대조).
- 배포는 마이그레이션 먼저, 새 API 나중이다. 새 API가 새 칼럼·함수를 쓰면 PR 본문에 적는다.
- **양식·템플릿·배치의 정본은 DB다**(`docs/form-editor-plan.md` §6-1). 배포의 `seed:import`는 DB에 없는 것만 넣고 이미 있는 행은 건드리지 않는다. 그래서 `data/`의 게시된 파일(`v1.json` 등)을 그 자리에서 고쳐도 DB에는 들어가지 않는다.
  - 기본은 내부 도구(`front/admin`)에서 새 버전 초안을 만들어 고치고 게시한다.
  - 저장소에서 고칠 때는 게시된 파일을 고치지 말고 다음 번호 파일을 새로 만든다(예: `data/claim-forms/<업권>/<보험사>/v2.json`, 안의 `version`도 2). 배치의 `templateVersion`은 지금 게시된 템플릿 버전이어야 하고, 그 템플릿 파일(`data/claim-templates/<업권>/v<N>.json`)도 저장소에 있어야 한다(시드 검사가 같은 묶음 안에서 찾는다). 내부 도구로만 게시한 템플릿 버전에 맞춘 배치는 내부 도구에서 만든다. 사용자 화면은 가장 높은 게시 버전을 쓰고, 이미 만든 청구는 이전 버전을 그대로 쓴다.
  - 같은 번호의 버전을 내부 도구로 이미 만들었으면 시드가 건너뛴다(로그의 `unchanged`). 번호를 먼저 확인한다.
  - 게시본 덮어쓰기(`seed:import --overwrite-published`)는 스테이징 전용 일회성 보정이다. 배포·운영 명령에 넣지 않는다.

## 5. 보안·개인정보

- 평문 민감값(주민번호·청구 민감 입력)을 만드는 서버 코드는 `back/api/src/modules/sensitive/service.ts` 하나다. 평문은 권한·재인증을 통과하고 감사가 남는 전체값 열람 응답(`sensitive-view?view=full` 등)에만 싣는다. 기기 공개키로 감싼 DEK(`GET /v1/files/:id/key`의 `wrappedDek`·`enc`)와 암호문은 응답에 실어도 된다. 감싸지 않은 키, 서버 봉투, 평문은 로그·오류·그 밖의 응답에 싣지 않는다.
- 민감 응답에는 `Cache-Control: no-store`. 전체값 열람은 담당자 본인 + 등록 기기 + 최근 5분 재인증.
  - 고객 링크 제출본·미청구 판정 파일 키(`GET /v1/files/:id/key`, purpose `unclaimed_input`·`unclaimed_decisions`)는 로그인 때 한 2단계 인증(세션 `mfa_at`)이면 된다(2026-12-11 사용자 결정: 고객 상세를 열 때마다 묻지 않는다). 다른 파일 키는 그대로 최근 5분.
  - 청구서 PDF 만들기도 로그인 때 한 2단계 인증이면 된다(2026-12-15 사용자 결정: 만들 때마다 묻지 않는다). 그 경로가 쓰는 고객 주민번호 암호문(`GET /v1/customers/:id/sensitive`의 `rrnEnc`), 청구 민감값(`GET /v1/claims/:id/sensitive-values`), 서명 이미지·청구 첨부 파일 키(purpose `signature_image`·`claim_attachment`), 문서 등록·문서 준비(`POST /v1/claims/:id/documents`·`document-ready`)가 해당한다. 평문 전체값 열람(`sensitive-view?view=full`), 서명 획, 증권·만든 청구서 파일 키는 그대로 최근 5분.
  - 예외: 고객 진료 메모·계좌번호·예금주는 **평문 칸**이다(2026-12-10 사용자 결정, 0054: `customer.medical_note`, `customer_bank_account.account_number`·`holder_name`). 고객 상세에서 일반 칸처럼 바로 보이고 고친다(`PUT /v1/customers/:id/medical-note`, `PUT .../accounts/:id`). 예전 기기 키 암호문(`medical_note_enc`, `account_enc`)은 키가 있는 기기가 고객 화면을 열 때 브라우저가 풀어 평문 칸으로 옮기고, 같은 UPDATE로 암호문을 비운다. 그 옮기기용 읽기(`GET /v1/customers/:id/sensitive`, `.../accounts/:id/sensitive`)는 재인증 없이(역할·등록 기기·감사는 그대로) 되고, 같은 읽기에서 주민번호(`rrnEnc`)는 로그인 때 2단계 인증을 했을 때만 싣는다(위 청구서 PDF 결정). 새 진료 메모·계좌 암호문을 만드는 경로는 두지 않는다. 주민번호는 그대로 암호문이다. 고객 상세에는 주민번호 입력 칸을 두지 않는다(고객 수정 화면에서 넣는다).
- 파일(첨부·서명·PDF·증권)은 브라우저에서 암호화한다. 서버로 평문 파일을 보내는 경로를 만들지 않는다.
  - 예외 하나: 팩스 자동 전송(`POST /v1/claim-targets/:id/fax`, 2026-12-04 결정). 브라우저가 복호화한 청구서 PDF를 서버가 받아 **저장하지 않고** 팩스 업체(팝빌)로만 넘긴다. 평문은 메모리에만 두고 디스크·로그·오류·감사에 싣지 않는다. 서버는 PDF 해시가 생성한 `fax_bundle`의 `pdf_sha256`과 같을 때만 보낸다. 이 경로를 다른 파일·용도로 넓히지 않는다.
  - 예외 둘: 미청구 조회 CODEF 중계(`/v1/public/unclaimed/{medical,insurance,register}`와 각 `/2way`, 2026-12-08 결정. 2026-12-14 사용자 결정으로 보험다모아 자동차보험 `car`(소유자동차, 앞에 서버가 세션정보를 붙인다)·`carInfo`(자동차보험정보)·`carFee`(보험료계산)까지, 0074). 고객이 링크로 입력한 값을 CODEF로 넘기고 응답을 돌려줄 뿐 **저장하지 않는다**. 비밀번호·주민번호 뒷자리는 고객 브라우저가 CODEF 공개키로 RSA 암호화한다. 단 심평원 `identity`와 보험다모아 간편인증 `identity`(주민번호 13자리)는 평문으로 서버 메모리를 지난다. 요청·응답·입력값을 디스크·로그·오류·감사에 싣지 않는다. 요청은 접수만 하고 바로 돌아가며(0060, 2026-12-11 결정: Cloudflare 응답 100초 제한·멱등), 브라우저가 만든 요청 번호로 상태만 DB(`app.unclaimed_relay`)에 남긴다(상태·결과는 링크가 열려 있고 확인을 통과했을 때만 본다, 0073). 같은 번호가 다시 오면 CODEF를 다시 부르지 않는다. 결과는 API 프로세스 메모리에서 `relay-result`로 한 번만 넘기고 바로(안 받아 가도 5분 뒤) 지운다. 저장하는 것은 고객 브라우저가 설계사 기기 키로 암호화한 제출본(`unclaimed_input`: 엔진 입력과 고객이 가진 보험 계약 내용(같은 내보험다보여 조회의 자동차보험 계약 포함)·보장별 연령대 통계, 2026-12-09, 고객이 자동차보험 비교까지 했으면 보험다모아 차량·기존 담보·보험사별 갱신 보험료, 2026-12-14)뿐이다. 보험다모아 세션 키·차대번호는 뒤 조회에만 쓰고 제출본에 담지 않는다. 같은 링크에서 확인을 통과한 고객에게 동의서 5종(수집·이용, 고유식별, 민감, 제3자 제공, 청구 위임)을 받아 `consent_record`(근거 = 링크, `method = untact_link`)로 남긴다(2026-12-09 결정, 0051). 이미 유효한 동의가 있으면 다시 묻지 않는다. 동의서 원문은 `data/legal/<유형>/v<N>.json`이고 개정은 새 버전 파일로 한다. 고객 주민번호(`rrn_enc`)는 계속 저장한다(2026-12-09 결정): 고유식별 동의서(v2)와 설계사 약관에 "고객의 보험 업무(청구서 작성·보험회사 제출, 계약 확인·관리)에만 쓰고 다른 데 쓰지 않는다"고 적었다. 이 경로를 다른 용도로 넓히지 않는다.
  - 상담 일정 알림(웹 푸시, 2026-12-16 사용자 결정, 0080): 알림 내용은 받는 브라우저 키로 암호화되어 푸시 서비스로 나가지만, 잠금 화면에 보이므로 **고객 이름·연락처·메모를 넣지 않는다**(시각·단계·알림 시점만). 서버가 구독 주소로 직접 요청하므로 알려진 푸시 서비스 주소만 받는다(`adapters/web-push/sender.ts` `isPushEndpoint`). Firebase SDK·외부 스크립트는 쓰지 않는다.
  - 예외 셋: 설계사 프로필 사진(2026-12-15 사용자 결정, 0079 `app.planner_profile.photo`). 공개 명함(`/card/:slug`)에 실리는 공개 사진이라 평문으로 DB에 둔다(JPEG·PNG·WebP, 300KB 이하). 이 칸을 다른 파일·용도로 넓히지 않는다. 보험사별 사번은 사번만 두고 보험사 시스템 비밀번호는 저장하지 않는다.
- 웹에 외부 스크립트·글꼴·분석 도구·외부 URL을 넣지 않는다(CSP 검사가 빌드를 막는다). 인라인 스크립트·`eval` 금지.
  - 예외: 카카오톡 공유(2026-12-15 사용자 결정). SDK는 받아 둔 사본(`front/web/public/vendor/kakao/kakao-2.8.5.min.js`, 무결성 검사)을 같은 출처에서 읽는다(`front/web/src/platform/kakao.ts`). CSP는 `connect-src https://kapi.kakao.com`(휴대폰 템플릿 확인)·`form-action https://sharer.kakao.com`(PC 팝업) 두 곳만 열고, PC 팝업 때문에 COOP는 `same-origin-allow-popups`, 카카오 도메인 확인 때문에 `Referrer-Policy: strict-origin`이다. 카카오로 보내는 것은 고객 이름 없는 안내문과 링크뿐이다. 다른 카카오 기능(로그인 등)으로 넓히지 않는다. SDK 버전을 올리면 파일 이름·무결성 값·`tooling/csp-check/check.mjs`의 허용 문자열을 같이 바꾼다.
- access 토큰은 메모리에만 둔다(localStorage 등 영속 저장 금지).
- 소셜 로그인(네이버·카카오·구글, 2026-12-21 사용자 결정, 0089 `app.user_identity`): 서버가 client secret 으로 코드를 바꾸고 프로필(고유 번호·확인된 이메일·이름)만 한 번 읽는다. 업체 토큰은 저장하지 않는다. 연동이 없으면 가입 화면을 채울 뿐이고 비밀번호는 그대로 필수다. 업체 이메일이 같아도 기존 계정에 자동으로 붙이지 않는다(로그인 뒤 보안 설정에서 연동). TOTP 를 켠 계정은 소셜 로그인도 2단계를 거친다. 업체에서 돌아오는 곳은 웹 `/auth/callback/<업체>`이고, state 는 서명 토큰 + `__Host-oauth` 쿠키 해시로 같은 브라우저만 마친다. 최근 로그인 방법(`bz.lastLogin`)만 localStorage 에 둔다(방법 이름뿐, 토큰·이메일 없음).
  - Apple(2026-12-26 사용자 요청: 시안에 있는 기능 구현, 0090): Apple 은 이름·이메일을 쓰면 결과를 `form_post`로만 보내므로 API `POST /v1/auth/oauth/apple/callback`이 받아 code·state 만 웹 `/auth/callback/apple`로 303 넘긴다(이름 등 나머지는 버린다). client secret 은 `.p8` 키로 서명한 5분짜리 ES256 JWT 이고, 프로필은 토큰 응답의 `id_token`(서명 대신 iss·aud·exp 확인)에서 읽는다. 이름은 받지 않는다. 설정은 `BZ_OAUTH_APPLE_CLIENT_ID`(Services ID)·`_TEAM_ID`·`_KEY_ID`·`_PRIVATE_KEY` 넷을 같이 주고, Apple 개발자 화면의 Return URL 은 `<BZ_WEB_BASE_URL>/v1/auth/oauth/apple/callback`이다. 설정이 없으면 버튼이 보이지 않는다.
- 테스트·예시 데이터는 가짜 값만 쓴다. 브라우저로 실제 흐름을 점검할 때 주민번호 입력은 사람에게 넘긴다.

## 6. 테스트

- 고친 동작마다 회귀 테스트를 넣는다. 가능하면 수정 전 코드에서 그 테스트가 실패하는지 확인한다(`git stash push <파일>` → 실행 → `git stash pop`).
- 경합·타이밍 문제는 테스트로 재현하기 어려우면 그렇다고 적는다. 통과하지 않은 것을 통과했다고 쓰지 않는다.
- 특성 고정 테스트(`back/api/test/characterize`)는 현재 동작을 고정한 것이다. 동작을 일부러 바꿨으면 그 테스트의 기대와 이름을 같이 고친다.

## 7. git

- `main`에 바로 커밋·push 해도 된다(2026-12-07 결정, PR 필수 아님). 리뷰가 필요한 큰 작업만 `fix/<주제>`·`feat/<주제>` 브랜치 → PR(base `main`)로 합친다.
- 커밋 메시지: `type(scope): 한국어 요약`(예: `fix(db): 문서 등록은 signed 에서만(0042)`), 본문에 이유.
- `.githooks/pre-push`가 `pnpm verify`(6~9분, 프론트 변경 시 웹 빌드·CSP 검사 포함)를 돌린다. `--no-verify`, hooksPath 바꾸기 등으로 건너뛰지 않는다.
- 강제 push, 이미 push한 커밋의 amend·rebase는 하지 않는다. 되돌릴 때는 `git revert`.
- CI(GitHub Actions) 7개 잡: verify-common·verify-front·verify-back·db-postgres·integration·images + CodeRabbit 리뷰. CodeRabbit 지적은 코드로 확인해 맞는 것만 고치고, 고치지 않은 것은 PR 본문에 이유를 적는다.
- 비밀 값(`.env`, 키 파일)은 커밋하지 않는다. `graphify-out/`, `test/poc/`는 커밋 대상이 아니다.
- `backup/*` 브랜치는 정리 전 이력 보관용이다. 고치지 않는다.

## 8. Windows 작업 환경

- 사용자 환경은 Windows다. Git Bash에서 heredoc으로 넘긴 문자열은 `\\`가 `\`로 줄어든다. 역슬래시가 든 코드(정규식 등)는 파일 편집 도구로 고친다.
- pnpm·node가 PATH에 없으면 `C:\Program Files\nodejs`를 앞에 붙인다. pre-push 훅을 Bash에서 돌릴 때는 `COMSPEC=C:\Windows\System32\cmd.exe`가 필요할 수 있다.

## 9. 프론트 스타일(CSS Modules, 아토믹 디자인)

2026-12-02 결정: Figma 시안을 아토믹 디자인 단위로 React에 옮기고, 스타일은 CSS Modules로 통일한다. Tailwind·shadcn은 걷어 내는 중이다(계획과 진행 상태: `docs/css-modules-migration.md`).

- 컴포넌트 하나는 `이름.tsx` + `이름.module.css` 한 쌍이다. 전역 CSS는 `front/web/src/app/global.css`(리셋·토큰)만 둔다.
- 색·간격·글꼴·모서리·그림자는 토큰 CSS 변수로만 쓴다(`front/design-tokens/tokens.json` → `pnpm tokens:build`). 값을 직접 적지 않는다. 토큰 이름은 Figma Variables와 맞춘다.
- 동작·접근성은 Radix를 스타일 없이 쓰고 모양은 모듈 CSS로 입힌다. 변형은 `data-*` 속성이나 `class-variance-authority`로 나눈다.
- 새 Tailwind 클래스, `@yuzu/ui/shadcn` import, shadcn 컴포넌트를 추가하지 않는다. 기존 것을 고칠 일이 생기면 그 부품을 CSS Modules로 옮긴다.
- 실행 중 `<style>`을 넣는 CSS-in-JS(styled-components·emotion 등)는 쓰지 않는다. CSP `style-src 'self'`가 막는다.

| 아토믹 계층 | 위치 | 기준 |
|---|---|---|
| atoms | `front/ui/src/atoms/<이름>/` | 다른 컴포넌트를 import 하지 않는 단일 부품(Button, Badge, Checkbox, icons 등) |
| molecules | `front/ui/src/molecules/<이름>/` | atoms를 조합한 부품(Field, TextField, Dialog, DatePicker 등) |
| organisms | `front/web/src/features/<이름>/components` | 업무 데이터를 아는 화면 조각(예: `insurers/components/InsurerCard.tsx`) |
| templates | `front/ui/src/templates/<이름>/` | 화면 뼈대(app-shell) |
| pages | `front/web/src/features/<이름>/<화면>Page.tsx` | 라우트 화면. `app/routes.tsx`가 feature `index.ts`로 가져온다 |

- `front/ui` 컴포넌트는 폴더 하나에 `이름.tsx`·`이름.module.css`·`index.ts`를 둔다. 여러 부품이 같이 쓰는 CSS는 `front/ui/src/styles/`. 웹은 `@yuzu/ui`로만 가져온다.
- 여러 화면이 같이 쓰는 모양은 feature CSS에 복사하지 않는다. 레이아웃·글자는 `import page from '@yuzu/ui/styles/page.module.css'`, 테두리 구역은 `Panel`, 화면 제목은 `PageHeader`를 쓴다. feature CSS에는 그 화면에만 있는 모양만 둔다.
- 아래 계층은 위 계층을 import 하지 않는다(atoms ↛ molecules ↛ templates). `front/ui/test/layers.test.ts`가 검사한다.

feature 폴더(`front/web/src/features/<이름>/`)는 같은 모양으로 둔다. 새 기능은 이 틀을 복사해 시작한다.

| 파일 | 역할 |
|---|---|
| `<화면>Page.tsx` | 라우트 화면. 라우트 파라미터 읽기, 화면 제목, 다른 feature와의 조합은 여기서 한다 |
| `api.ts` | 서버 호출(RTK Query 엔드포인트 주입) |
| `flows.ts` | 여러 호출·암호화를 묶는 흐름 |
| `model/` | 순수 로직·타입·상수 |
| `components/` | 화면 조각(organisms)과 그 모듈 CSS |
| `index.ts` | 유일한 공개 면(A1). 다른 feature·app은 이 파일로만 가져온다 |

큰 feature는 하위 영역을 같은 모양의 폴더로 나눌 수 있다(예: `claims/pdf/`). DOM에 직접 닿는 브라우저 전용 도우미는 `browser.ts`에 모은다(모바일 포팅 때 이 파일만 바꾼다).

- `front/web/src` 계층 방향은 `app → features → platform·state`다(A4, `tooling/eslint/rules/layers.mjs`). 없는 주소 화면처럼 기능에 속하지 않는 화면은 `app/`에 둔다.
