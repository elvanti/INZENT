# 미청구 보험금 찾기 — 2·3단계(CODEF 연동 + 화면) 설계

작성 2026-12-08, 같은 날 링크 방식으로 고침(사용자 결정). 1단계 엔진 설계: `2026-12-07-unclaimed-finder-engine-design.md`(판정 규칙의 정본).

## 1. 목적

설계사가 고객에게 **조회 링크**를 보낸다. 대면이면 QR로 보여 준다. 고객은 **본인 휴대폰**에서 직접 인증해 진료 내역과 보험 계약을 불러온다. 설계사 화면은 그 자료를 1단계 엔진으로 판정해 두 목록을 보여 준다.

- **실손 · 청구 가능**: 실손 가입 기간 중 청구할 수 있었는데 지급 내역에 없는 건.
- **정액 · 확인 필요**: 가입한 특약으로 받을 수 있는 사고가 있었던 건. 이미 받았는지는 조회할 수 없다.

각 건에 **[청구]** 와 **[해당 없음]** 버튼이 있다.

링크 방식 하나로 대면과 원격을 모두 처리한다. 대면 전용 화면은 만들지 않는다. 이유는 셋이다.

- 간편인증 알림은 어차피 고객 휴대폰으로 간다.
- 내보험다보여 비밀번호를 설계사가 볼 일이 없다.
- 서명 링크(`signing` 모듈, 0015)의 구조를 그대로 쓴다.

## 2. 목표·비목표

- **목표**
  - 링크 발급 → 고객 인증·조회 → 암호화 제출 → 설계사 판정·두 목록 → 버튼 처리.
  - 버튼 결정은 저장해서 다시 열어도 유지한다.
  - 고객에게 내보험다보여 계정이 없으면 같은 화면에서 가입한다.
- **비목표(이번에 안 함)**
  - 문자·알림톡 자동 발송. 발송 업체가 아직 정해지지 않아(N35) 서명 링크처럼 설계사가 링크를 직접 전달한다.
  - 청구서 초안 자동 완성. [청구]는 청구 작성 화면으로 넘기고 아는 값만 미리 채운다.
  - 고객에게 결과 보여 주기. 고객 화면은 "조회 완료, 담당 설계사가 확인합니다"로 끝난다.
  - 운영 키 전환. 설정만 바꾸면 된다.
- **반목표(1단계와 같음)**
  - 후보가 너무 많아 쓸모없는 것.
  - 받을 수 없는 건을 받을 수 있다고 안내하는 것.

## 3. 자료 출처(CODEF, 2026-12-08 문서 확인)

| 무엇 | CODEF API | 로그인 | 엔진 입력 |
|---|---|---|---|
| 진료 내역 | 심평원 내진료정보열람 `POST /v1/kr/public/hw/hira-list/my-medical-information`(기관 0020) | 간편인증(`loginType "5"`). 이름·주민번호·휴대폰을 넣고 고객이 앱에서 승인한다 | 기본진료 → `MedicalVisit`(본인부담 `resDeductibleAmt`). 세부진료 → `MedicalProcedure`(`classifySurgery`) |
| 계약·특약 + 실손 지급 | 내보험다보여 계약정보 `POST /v1/kr/insurance/0001/credit4u/contract-info`, `type "0"` | **아이디 로그인만** 된다(간편인증 로그인 없음). 이어서 보안문자, 필요하면 SMS/PASS 본인인증(최초·1년마다) | 정액형·실손형 계약 → `UnclaimedPolicy`. 실손형 지급내역(`resActualLossPaymentList`) → `PaidRecord` |
| 내보험다보여 가입 | `POST /v1/kr/insurance/0001/credit4u/register` | 휴대폰 본인인증(SMS/PASS) + 새 아이디·비밀번호·이메일 | — (가입 뒤 계약정보 조회로 이어짐) |

- **조회 기간**: 오늘부터 3년 전까지(소멸시효). 심평원은 최대 5년까지 된다.
- **2단계 요청**: 세 API 모두 1차 응답이 `CF-03002` + `continue2Way: true`이면 `is2Way: true` + `twoWayInfo`로 다시 요청한다. 보안문자 이미지(`reqSecureNo`)는 고객 화면에 보여 주고 입력받는다.
- **호출 제한**: CODEF는 과도한 호출 시 IP를 차단한다. 링크 하나에 API마다 1회(+추가 인증)만 부르고 서버가 횟수를 센다. 일괄 조회는 만들지 않는다.
- **아이디·비밀번호 규칙**: 아이디는 6~12자, 비밀번호는 9~20자에 영문·숫자·특수문자를 섞어야 한다. 화면에서 먼저 검사한다. 어기면 `CF-12827`이다.

### 3.1 특약 → 표준 코드

- 보장명(`resCoverageName`)·약정구분(`resAgreementType`)을 기존 보장분석 matcher(`packages/shared/src/coverage-analysis/match.ts`의 `createCoverageMatcher` + 보장 마스터)로 표준 코드에 맞춘다.
- 못 맞춘 특약은 엔진의 `notEvaluated`로 간다. 화면에는 "판정하지 못한 특약 N개"로 접어 둔다.
- 실손형 계약은 상해/질병 구분(`resType`·보장명)으로 SIL_01/SIL_03에 맞춘다. 세대는 계약 시작일로 추정한다(엔진이 함).
- 금액·날짜는 문자열이다. 금액은 숫자로, 날짜는 `YYYYMMDD` → `YYYY-MM-DD`로 바꾼다. `commEndDate "종신"`은 `null`로 둔다.
- 해지·소멸 계약도 버리지 않는다. 계약 기간 중 사고는 대상이다.
- 피보험자(`resInsuredPerson`)가 본인이 아닌 계약은 뺀다. 이름 비교는 마스킹 때문에 정확하지 않아, 계약자만 본인인 계약은 엔진에 넣지 않고 "본인이 피보험자가 아닌 계약 N개"로 표시한다.

## 4. 구조

판정은 설계사 브라우저에서 한다(1단계와 같은 헥사고날 구조).

고객 브라우저는 CODEF 응답을 **엔진 입력(정규화된 visits·procedures·policies·payments)** 으로 바꿔 암호화해 제출한다. 판정 결과가 아니라 입력을 저장하는 이유는 두 가지다. 규칙이 바뀌거나 설계사 결정이 쌓여도 다시 판정할 수 있고, 고객 화면에 엔진 결과를 띄울 필요가 없다.

```
packages/shared/src/unclaimed/adapters/
  codef-hira.ts        심평원 응답 → { visits, procedures, dataRange }
  codef-credit4u.ts    내보험다보여 응답 → { policies, payments, skipped } (matcher 주입)
packages/crypto-core/src/
  rsa-pkcs1.ts         CODEF 공개키 RSA 암호화(PKCS#1 v1.5 — 웹 암호화 API가 지원하지 않아 BigInt로 직접. 새 의존성 없음)
back/db/migrations/00NN_unclaimed_link.sql
  app.unclaimed_request    링크(토큰 해시·생년월일 시도·상태·만료·CODEF 호출 횟수·제출 파일)
  app.unclaimed_decision_set  고객별 결정 묶음(암호화 파일 참조 + version)
  SECURITY DEFINER 함수 unclaimed_open/verify/recipient_keys/submit/count_call(0015 sigreq_* 와 같은 모양)
back/api/src/modules/codef/
  client.ts            토큰(client credentials, 메모리 캐시)·요청·URL 디코딩·응답 해석. 저장·로그 없음
back/api/src/modules/unclaimed/
  routes.ts            설계사: 링크 발급·목록·회수, 결정 묶음 읽기/바꾸기
                       고객(/public/unclaimed/*): open·verify·medical·insurance·register(+2way)·keys·submit
front/web/src/features/unclaimed/
  UnclaimedPage.tsx        /customers/:id/unclaimed (설계사)
  UnclaimedPublicPage.tsx  /unclaimed#t=… (고객, 로그인 없음)
  flows.ts                 고객 단계 상태 기계, 제출 암호화, 설계사 복호화·판정·결정 저장
  api.ts, components/
```

### 4.1 링크(서명 링크와 같은 규칙)

- 발급: `POST /v1/customers/:id/unclaimed-links`. 담당 설계사가 한다. 고객 생년월일이 있어야 한다.
- 링크 모양: `${webBaseUrl}/unclaimed#t=<토큰>`. 토큰 원문은 #fragment에만 있고, DB에는 sha256만 둔다. 고객 호출은 토큰을 본문으로 보낸다.
- 유효기간 72시간. 고객 한 명에 열린 링크는 하나다. 회수할 수 있다.
- 고객 확인: 생년월일 대조를 DB 안에서 하고, 5회 틀리면 잠긴다. 확인 전에는 CODEF 호출이 거부된다.
- 제출 방식:
  - 고객 브라우저가 새 DEK로 엔진 입력 JSON을 봉투 암호화한다(항목 종류 7 'file').
  - DEK는 담당 설계사 기기 공개키들로 감싼다.
  - 서버는 봉투 헤더만 검사해 저장소에 넣고 `file_object`(새 용도 `unclaimed_input`, 소유자는 링크 발급자)로 등록한다.
  - 제출하면 링크는 `submitted`가 되고 더 쓸 수 없다.
- 공개 경로는 IP별 속도 제한(서명 링크와 같은 값)에, 링크별 CODEF 호출 상한(API마다 1차 3회, 2way 10회)을 더한다.

### 4.2 서버 중계(보안 예외 — AGENTS.md §5에 추가)

- 공개 경로 `medical`·`insurance`·`register`와 각 `…/2way`는 받은 값을 CODEF로 넘기고 응답을 그대로 돌려준다.
- **저장 금지**: 서버는 CODEF 요청·응답을 DB·저장소·로그·오류·감사 어디에도 싣지 않는다.
- **감사**: 링크 발급·회수·확인·제출(누가·어느 고객·언제)만 남긴다. 응답에는 `Cache-Control: no-store`를 붙인다.
- **비밀번호와 주민번호 뒷자리**: 고객 브라우저가 CODEF 공개키로 RSA 암호화한다(`identityEncYn "Y"` + 생년월일). 서버는 암호문만 본다.
  - 심평원 `identity`는 암호화 옵션이 문서에 없다. 그래서 13자리 평문이 서버 메모리를 지나간다. 이것도 예외에 적는다.
- **CODEF 키 설정**: `BZ_CODEF_CLIENT_ID`·`BZ_CODEF_CLIENT_SECRET`(`_FILE` 지원), `BZ_CODEF_ENV=demo|prod`. 공개키는 비밀이 아니라 `BZ_CODEF_PUBLIC_KEY`로 두고 `/public/unclaimed/open` 응답으로 내려준다. 키가 없으면 경로가 503 `codef_unconfigured`를 돌려준다.
- 이 예외는 이 경로에만 쓰고 다른 용도로 넓히지 않는다.

### 4.3 결정 저장

- 결정 묶음 모양: `{ version: 1, decisions: { [candidateKey]: { decision: 'claim' | 'not_applicable', decidedAt, claimId? } } }`.
- 후보 key에 날짜·기관이 들어 있어, 묶음 전체를 설계사 브라우저에서 암호화한 파일 하나로 둔다(용도 `unclaimed_decisions`).
- 바꿀 때는 새 파일을 등록하고 `unclaimed_decision_set`의 파일 참조를 `version` 비교로 바꾼다. 버전이 어긋나면 409를 내고 화면이 다시 읽는다.
- 판정할 때 `not_applicable` key는 `dismissedKeys`로 넣는다. `claim` key는 화면에서 "청구 작성함"으로 표시만 하고 목록에 남긴다.

## 5. 화면

설계사(`/customers/:id/unclaimed`, 고객 상세에서 [미청구 보험금 찾기]):

```
① 조회 링크           [링크 만들기]
   링크 https://…/unclaimed#t=…  [복사]   QR ▣    만료 12-11 14:00   상태: 고객 확인 대기 / 조회 중 / 제출됨   [회수]
② 결과 (가장 최근 제출본, 2026-12-08 조회)
   실손 · 청구 가능  N건  합계 ○○원
     ┌ 2025-03-10 가나병원 입원 5일   예상 ○○원   기한 2028-03-14 ┐
     │ 근거…                         [청구] [해당 없음]           │
   정액 · 확인 필요  M건
     ┌ 질병수술비 2024-05-15 가나병원 복강경 담낭절제술 1,000,000원 ┐
     │ 확인할 것: …                  [청구] [해당 없음]           │
   해당 없음 K건 ▸ · 판정하지 못한 특약 ▸ · 제외된 건 ▸ (접힘)
```

고객(`/unclaimed#t=…`, 휴대폰 화면):

```
생년월일 확인 → ① 진료 내역: 이름·주민번호·휴대폰·인증 앱 선택 → [요청] → 앱에서 승인 → [승인했어요]
            → ② 보험 계약: 내보험다보여 아이디·비밀번호 [조회]  (계정이 없어요 → 가입: 휴대폰 인증·아이디·비밀번호·이메일)
               → 보안문자 입력 → (필요하면) SMS 번호 / PASS 승인
            → [설계사에게 보내기] → "조회 완료, 담당 설계사가 확인합니다"
```

- **[청구]**
  - `/claims/new?customerId=…&insurer=…&accidentDate=…`로 간다. 청구 작성 화면에 쿼리 프리필을 추가한다(보험사·사고일만, 아는 값만).
  - 결정을 `claim`으로 저장한다. 청구 id는 다음 단계에서 잇는다.
- **[해당 없음]**: 결정을 `not_applicable`로 저장하고 목록에서 뺀다. "해당 없음 K건"에서 되돌릴 수 있다.
- 버튼 이름은 "아니다" 대신 "해당 없음"으로 정했다(설계사가 확인해 보니 받을 건이 아님).
- 정렬은 엔진 순서를 그대로 쓴다(기한 90일 이내 먼저, "기한 임박" 표시).

## 6. 오류·경계

- **오류 코드 안내**: 인증 시간 초과, 취소, 아이디·비밀번호 오류(`CF-12827` 등), 본인인증 필요(`CF-12831`)는 CODEF 코드를 한국어 안내로 바꿔 그 단계에서 다시 시도하게 한다.
- **실손 지급 내역이 없으면**: 엔진 규칙대로 실손 목록이 빈다. 화면에 "지급 내역을 받지 못해 실손은 판정하지 않았습니다"를 표시한다.
- **한쪽만 성공하면**: 제출할 수 없다. 둘 다 있어야 판정이 된다.
- **기기 키가 없으면**: 설계사 기기 키가 없으면 제출할 수 없다(`planner_keys_missing`, 서명 링크와 같음). 링크 발급 때 미리 막는다.
- **링크 상태**: 만료·회수·잠김 링크는 모든 공개 경로에서 `link_unusable`이다.

## 7. 테스트

- **어댑터**: CODEF 문서 예시 모양의 가짜 응답을 엔진 입력으로 바꾸는지 본다(금액·날짜 문자열, 빈 값, 종신, 해지 계약, 못 맞춘 특약, 피보험자 다름).
- **RSA**: PKCS#1 v1.5 패딩 구조 검사. Node `crypto.privateDecrypt`(`RSA_PKCS1_PADDING`)로 복호화가 되는지 본다.
- **DB**: 링크 함수(PGlite). 생년월일 5회 잠김, 만료, 확인 전 호출 거부, 호출 상한, 제출 뒤 재사용 거부, 결정 묶음 version 충돌.
- **서버**: CODEF HTTP를 가짜로 바꿔 검사한다.
  - 1차/2way 중계가 동작하는지
  - 로그·감사에 민감값이 없는지
  - 키 미설정 503
  - 다른 설계사의 고객 거부
- **화면**: 고객 단계 상태 기계, 설계사 두 목록 렌더링, 버튼 결정 저장·복원.
- **실제 데모 호출**: 사람이 본인 계정으로 인증한다(주민번호·비밀번호 입력은 사람에게 넘김).

## 8. 정한 것

- 링크 방식 하나(대면은 QR). 2026-12-08 사용자 결정.
- CODEF 사용, 서버 중계 보안 예외 추가. 2026-12-08 사용자 결정.
- 진료 내역은 심평원 내진료정보열람을 쓴다. 본인부담 금액이 있어 실손 금액을 계산할 수 있다.
- 버튼 이름은 "해당 없음".
- 저장은 엔진 입력(암호화)과 결정 묶음(암호화)이다. 판정은 설계사 브라우저가 매번 한다.

## 9. 확인이 필요한 것(구현 중 데모로 확인)

- CODEF RSA 패딩이 PKCS#1 v1.5인지. CODEF SDK의 `RSA/ECB/PKCS1Padding` 기준이다. 아니면 OAEP로 바꾼다.
- 심평원 간편인증 2way의 실제 `extraInfo` 모양.
- 내보험다보여 실손 계약의 상해/질병 구분 값(`resType`) 실제 값.
