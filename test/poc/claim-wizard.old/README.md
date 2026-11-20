# 청구 작성 프로토타입 (claim-wizard)

청구 템플릿 엔진(`packages/shared/src/templates`, TASK-060)을 실제 화면에 붙여 본 프로토타입이다.
고객 선택 → 보험사 선택 → 템플릿이 정한 항목 입력 → 서명 → 청구서 인쇄(PDF) 또는 팩스 전송(모의)까지 한 화면에서 해 본다.

- 출처: Google AI Studio 에서 만든 "초간편 보험금 청구 & 팩스/PDF 엔진" 앱을 2026-11-12 에 가져와 저장소 구조에 맞게 다시 짰다.
- 위치와 성격: 루트 pnpm 워크스페이스 밖의 독립 npm 프로젝트(`test/poc/pdf-overlay` 와 같은 방식). 루트의 lockfile·CI·lint 에 영향을 주지 않는다.
- 제품 코드가 아니다. 화면 흐름과 엔진 API 를 확인하기 위한 것이고, 실제 화면은 `front/web`(TASK-063~065)에서 만든다.

## 실제 청구에 쓰면 안 되는 이유

| 항목 | 지금 상태 |
|---|---|
| 팩스 전송 | **모의다. 아무것도 보내지 않는다.** 접수번호 `SIM-0001` 은 지어낸 값이다. 화면에도 "모의"라고 표시한다 |
| 보험사 팩스번호·양식코드·취급 종목 | `src/data/insurers.sample.json` 은 **확인되지 않은 샘플**이다. 실제 번호는 TASK-051(보험사 마스터 수집)에서 검증한 값을 써야 한다. 틀린 번호로 보내면 진료 정보와 주민등록번호가 엉뚱한 곳으로 간다 |
| 필수 동의 문구·법적 근거 | `src/data/consents.ts` 는 초안이다. 보험사 양식과 준법 검토로 확정해야 한다. 청구서에는 4개 항목이 모두 [동의함]으로 찍힌다 |
| 치과치료확인서 | 인쇄물에 붙는 것은 공통 항목만 담은 참고 서식이다. 보험사 원본 양식이 아니다 |
| 첨부 서류 | 파일 이름만 청구서의 서류 목록에 적힌다. 파일 자체는 인쇄물·전송에 들어가지 않는다 |
| 서명 "이름으로 채우기 (데모)" | 화면을 빨리 시험하려고 이름 글자로 서명 칸을 채우는 기능이다. 자필 서명이 아니다 |
| 저장 | 없다. 모든 입력은 브라우저 메모리에만 있고 새로고침하면 사라진다. 샘플 고객은 전부 지어낸 값이다 |

## 실행

Node.js 22 이상.

```bash
cd test/poc/claim-wizard
npm install
npm run dev          # http://localhost:5173
npm test             # 단위 테스트 48건
npm run typecheck
npm run build
npm run check        # typecheck + test + build
npm run smoke        # 개발 서버를 띄운 채로: 설치된 Chrome 으로 주요 흐름 38가지를 실제로 눌러 보고 out/smoke/ 에 스크린샷을 남긴다
```

엔진은 복사본을 두지 않고 `../../../packages/shared/src` 를 직접 가져다 쓴다(`vite.config.mjs` 의 alias, `tsconfig.json` 의 paths). 엔진을 고치면 이 화면에 바로 반영된다. 루트 `pnpm install` 을 하지 않아도 이 폴더의 `npm install` 만으로 돈다.

## 구성

```
templates/<line>/v<N>.json     프로토타입 템플릿 5종. 파일을 넣기만 하면 자동으로 등록된다
src/
  data/        codes(은행 코드·종목 이름) · consents(동의 항목) · customers(샘플 고객) · insurers(형식 + 샘플 목록) · templates(등록부)
  domain/      claim(기본값·치아보험 판정·보험사 선택 가능 여부) · parties(당사자가 누구인지, 서명이 그 사람 것인지)
  delivery/    simulatedFax — 팀의 DeliveryPort 를 구현한 모의 채널. 실제 팩스 어댑터가 생기면 이것만 바꿔 끼운다
  print/       ClaimDocument(인쇄용 청구서·치과치료확인서 서식) · printClaim(HTML 문자열 생성, 인쇄 창)
  features/
    wizard/    청구 작성 화면. useClaimDraft 가 상태를 들고, 나머지는 렌더 모델을 그리기만 한다
    insurers/  보험사 목록 관리(JSON·CSV 가져오기/내보내기, 치과치료확인서 파일 매칭)
    studio/    템플릿 JSON 편집기와 엔진 해석 결과 미리보기
  lib/         날짜 · 주민등록번호 · CSV · 이미지 data URL 확인 · 다운로드 · 지문(SHA-256)
test/          단위 테스트
scripts/       smoke.mjs(화면 확인)
```

## 엔진과 만나는 지점

- 화면은 `buildRenderModel(template, values, { context, codeOptions })` 의 결과만 그린다. 어떤 입력란을 보일지, 무엇이 필수인지, 누가 서명해야 하는지를 화면에서 따로 계산하지 않는다.
- 조건식에 넘기는 컨텍스트는 `insured_is_minor` 하나다. 고객 주민등록번호로 만 19세 미만인지 계산한다.
- 템플릿마다 입력값을 따로 보관한다. 종목을 바꿔도 다른 종목의 값이 섞이지 않는다.
- 화면과 인쇄물이 특정 필드 key 에 기대는 곳은 `src/domain/claim.ts` 의 `KEYS`·`SECTIONS` 에 모아 두었다: `claim_category`, `accident_date`, `accident_detail`, `payout_method`(`registered`/`manual`), `payout_holder`, 섹션 `reason`·`payout`. 이 key 가 없는 템플릿도 동작하고, 해당 부가 기능(기본값, 등록 계좌 표시, 치아보험 안내)만 빠진다.
- 새 종목 추가: `templates/<line>/v<N>.json` 을 넣는다. 화면에서는 "템플릿 엔진" 탭에 JSON 을 붙여 넣어 바로 시험할 수 있다(게시된 템플릿은 덮어쓸 수 없다).

## 팀 결정과 다른 점

프로토타입을 정식 화면·데이터로 옮기기 전에 정해야 한다. 프로토타입 쪽에서는 임의로 맞추지 않고 그대로 두었다.

| 프로토타입 | 팀 문서 | 근거 |
|---|---|---|
| `dental`(치아보험 전용) 업권과 템플릿 | 업권은 `non_life`·`life`·`pet`·`liability` 넷. 치아는 손해·생명 템플릿의 선택 필드 `claim_item` | `plan/schema.md` `app.insurance_line`, §6 `claim_item` |
| 지급계좌(`payout_*`)가 템플릿 값 | 청구의 고정 컬럼 `payment_type`·`bank_code`·`account_enc` | `plan/schema.md` claim 표 |
| 청구 구분(`claim_category`)이 템플릿 값이고 `dental` 선택지가 있음 | 고정 컬럼 `accident_type`(disease·injury·traffic) | `plan/schema.md` claim 표 |
| "청구사유 + 수익자 계좌"만 받는 간편 입력 | 간편 청구(V1) 폐기, V2 로 통일 | `plan/decisions.md` D-006a |
| 템플릿 위치 `templates/` (프로토타입 전용) | 정식 초안은 `data/claim-templates/` (bocare 조사 기반 상세형, 내용이 다름) | `packages/shared/src/templates/README.md` §7 |
| 필수 동의를 모두 [동의함]으로 표시 | 동의는 `consent_document`·`consent_record` 로 기록하도록 설계됨(화면은 아직 없음) | `plan/schema.md` M3 customers |

## 가져오면서 바꾼 것

**구조**

- 엔진 5개 파일(직접 짠 검증 480줄 포함)은 `packages/shared` 엔진과 기능이 같아 하나로 합쳤다. 원본에만 있던 렌더 모델, 오류 문구, `placeholder`·`helpText`·섹션 설명·권장 서류 속성은 엔진에 넣었다.
- 1,144줄짜리 `App.tsx` 를 기능별 파일로 나눴고, 화면과 무관한 규칙은 순수 함수로 빼서 테스트를 붙였다.
- 타입 검사가 없던 프로젝트에 엄격한 `tsconfig` 를 붙였다. Tailwind 는 CDN 스크립트 대신 빌드에 포함한다.
- 템플릿과 보험사 목록은 TS 코드에서 JSON 데이터로 옮겼다(값은 스크립트로 그대로 변환).

**뺀 것**

- `backend/`(Google Vertex AI 프록시 서버), `vertex-ai-proxy-interceptor.js`, `geminiService.ts`: 화면 어디서도 부르지 않는 코드였다. 고객의 진료 메모를 외부 AI 로 보내는 경로라 다시 넣으려면 개인정보 처리 방침부터 정해야 한다.
- `ClaimPaperPreview.tsx`: 쓰이지 않았고 지금 데이터 구조와도 맞지 않았다.
- 템플릿의 `deprecated` 필드 2개(`hospital_name`, `diagnosis_name`): 게시된 적 없는 초안에 남아 있던 흔적이다.
- 브라우저 안 "테스트 실행기": 같은 검사를 `npm test` 와 엔진 테스트로 옮겼다. 편집 탭에는 등록된 템플릿 목록을 대신 보여 준다.

**고친 문제**

- 종목을 바꾸면 앞 종목의 값이 남아 "템플릿에 없는 필드" 오류로 진행이 막혔다. 배상책임 종목은 처음부터 막혀 있었다.
- 고객을 바꿔도 앞 고객의 서명이 남아 다음 고객의 청구서에 찍혔다. 서명은 서명한 사람이 그대로일 때만 쓴다.
- 수익자가 다른 사람이어도 피보험자 서명을 복사할 수 있었다. 같은 사람일 때만 복사 버튼이 나온다.
- 미성년자의 친권자 서명을 받지 않았다. 서명 칸을 템플릿이 정한 서명 대상대로 그린다.
- 팩스번호가 없으면 `0505-000-0000` 같은 가짜 번호를 채워 발송 대상으로 삼았다. 번호가 없거나 형식이 틀리면 바로 발송 대상에서 뺀다.
- 가져온 보험사 JSON 을 검증 없이 썼고, 그중 양식 이미지 주소가 인쇄용 HTML 에 그대로 들어갔다(스크립트 삽입 가능). 형식을 검증하고 인쇄물은 React 로 그려 값이 HTML 로 해석되지 않게 했다.
- 치과치료확인서 파일 매칭이 이름 일부만 겹쳐도 짝지어 `DB생명` 파일이 `KDB생명` 에 붙을 수 있었다.
- CSV 가 쉼표 든 이름에서 깨졌고 엑셀에서 한글이 깨졌다. 수식으로 실행될 수 있는 칸도 막았다.
- 날짜를 UTC 로 계산해 한국 시간 오전 9시 전에는 전날이 찍혔다.
- 숫자·예/아니오 항목은 입력할 방법이 없었다. 모든 항목 타입의 입력란을 만들었다.
- 신규 고객의 은행 코드가 항상 국민은행으로 들어갔다. 은행을 목록에서 고른다.
- 인쇄 창이 팝업 차단에 막히면 아무 반응이 없었다. 안내를 띄운다.
- 민감 값 지문이 32비트 해시(FNV-1a)였다. 충돌이 쉬워 SHA-256 으로 바꿨다.

**달라진 동작**

- 종목을 취급하지 않는 보험사는 고를 수 없다(펫보험 9곳, 배상책임 16곳 등). 원본은 치아보험만 걸렀다.
- 화면에서는 주민등록번호 뒷자리를 가린다. 인쇄물에는 그대로 나온다.
- 손대지 않은 필수 항목은 처음부터 빨갛게 표시하지 않는다. 빠진 것은 맨 아래 목록에 모아 보여 준다.
- 첨부는 템플릿의 최대 장수까지만 받는다.
- 미성년 예시 고객(김하준)을 추가했다.

## 검증

2026-11-12, Windows 11 · Node 22.23.4 · Chrome(헤드리스)에서 실행한 결과다.

| 명령 | 결과 |
|---|---|
| `npm run typecheck` | 오류 0 |
| `npm test` | 4개 파일 48건 통과 |
| `npm run build` | 성공 (JS 645 kB, gzip 193 kB) |
| `npm run smoke` | 38/38 통과, 콘솔 오류 0건. 입력 → 서명(직접 그리기·붙여넣기) → 인쇄 창 → 모의 팩스 → 종목·고객 전환 → 보험사 탭 → 템플릿 편집 탭 |

확인하지 못한 것: 실제 휴대폰(터치 서명), Safari·Firefox, 실제 프린터 출력, 파일 업로드 경로(첨부·보험사 목록 가져오기·치과치료확인서 매칭은 단위 테스트로만 확인).
