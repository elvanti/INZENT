# 보장분석 엔진 (`packages/shared/src/coverage-analysis`)

설계사가 붙여 넣은 보험 증권(또는 보장분석) 복사 텍스트를 읽어 특약을 표준 보장 항목으로 바꿔 부르고, 고객의 보험을 모아 권장 금액과 비교한다.
순수 TypeScript이고 외부 호출이 없다. 브라우저·서버 어디서나 같은 입력에 같은 결과를 낸다.

- 출처: Google AI Studio 앱 "InsurLens - 증권 파싱 & 스태틱 DB 데이터 갈이 보장분석 모듈"(2026-11-13 가져옴)의 엔진 부분을 다시 짰다. 화면은 `test/poc/coverage-analysis.old/`에 있다.
- 팀 범위 문서(`plan/scope-draft.md`)의 기능 목록에는 아직 없는 기능이다. `app.policy`에는 특약 하위 테이블이 없다(D-005, 후순위). 아래 "팀 문서와 다른 점"을 보고 팀이 정해야 한다.

## 흐름

```
원문 텍스트 ─ parsePolicyText ─▶ RawParsedPolicy (원문 그대로 떼어 낸 값 + warnings)
                                   │
                                   ▼  normalizePolicy (createCoverageMatcher 로 특약마다 대조)
                               InsurancePolicy (표준 보장명으로 바뀐 특약, 납입금 계산)
                                   │
            고객의 InsurancePolicy[] ─ analyzeCoverage ─▶ CoverageAnalysisRow[] (표준 보장마다 현재·권장·부족·진단)
```

`parseAndNormalizePolicy(text, { customerId, master, today })`가 앞의 두 단계를 한 번에 한다.

## 파일

| 파일 | 내용 |
|---|---|
| `types.ts` | 상태 값(`PolicyStatus`, `RenewalType`, `DiagnosisStatus`), 마스터 항목 zod 스키마, 단계별 데이터 모양 |
| `money.ts` | `parseKoreanAmount('1억 2,000만원')`, `formatKoreanWon`, `formatExactWon` |
| `dates.ts` | `normalizeDate`, `countPaidMonths`, `calculatePolicyPayments`(오늘 날짜를 인자로 받음) |
| `parse.ts` | 1단계. 파이프·탭 구분형, 한 줄형, 여러 줄 블록형 특약 목록을 읽는다 |
| `match.ts` | 2단계. 문자열 정리, 갱신 여부, 마스터 검사(`validateCoverageMaster`), 대조기(`createCoverageMatcher`) |
| `normalize.ts` | 3단계. `normalizePolicy`, 손으로 다른 항목에 붙이기(`reassignRider`), 마스터 변경 후 다시 대조(`rematchPolicies`) |
| `analyze.ts` | `aggregateCoverage`, `analyzeCoverage`, `summarizePremiums` |
| `master-sample.ts` | 표준 보장 마스터 샘플 113개(10개 그룹). **권장 금액과 키워드는 검증되지 않았다** |

## 규칙

**원문 분해**
- '증권번호' 바로 윗줄을 상품명으로 본다. 그 윗줄이 16자 이하이고 화재·해상·생명·손해보험·라이프·보험으로 끝나면 보험사명으로 보고 상품명 앞에 붙인다.
- `보험사:`·`상품명:` 라벨 줄, 날짜 범위 줄(가입기간), `(매월납, 20년)` 꼴 납입 줄, `38,140원` 꼴 월보험료 줄을 찾는다.
- 금액 칸은 숫자로 시작하고 억·만·천 단위나 '원'이 붙어야 한다. 맨숫자(`2024`)는 금액으로 보지 않는다.
- 여러 줄 블록형은 앞의 두 모양으로 특약을 하나도 못 찾았을 때만 쓴다.
- 찾지 못한 칸은 비워 두고 `warnings`에 적는다. 값을 지어내지 않는다.

**대조**
- 대조 전에 (무)·무배당·갱신 표기·로마숫자·공백·구두점을 지우고, 보장구분과 특약명을 이어 붙인 문자열로 검사한다.
- 납입지원·납입면제·적립보험료·만기환급·해지환급 특약은 보장이 아니므로 매칭하지 않는다.
- `priority`가 낮은 항목부터 검사하고, 같으면 목록 순서를 따른다. 한 항목의 검사 순서는 다음과 같다.
  1. 제외 키워드가 하나라도 있으면 탈락한다.
  2. 필수 키워드(AND)가 모두 있어야 다음으로 넘어간다.
  3. 포함 키워드(OR) 하나 또는 정규식이 맞으면 매칭된다.

**정규화**
- 계약 상태는 원문에 '해지'가 적혀 있어도 '유지'로 시작한다. 프로토타입 원래 규칙을 그대로 두었다. 대신 경고를 남기고, 설계사가 화면에서 고친다.
- 원문에 없으면 다음 값을 쓰고 경고를 남긴다.
  - 가입일: 오늘
  - 만기: '100세 만기'
  - 납입기간: 20년
- 매칭되지 않은 특약은 `UNCLASSIFIED`이고 합산에서 빠진다(`isIncludedInCalc: false`).

**납입금**
- 가입일에 첫 회를 내고, 이후 매달 같은 날 낸다. 그날이 없는 달에는 말일에 낸다.
- 낸 횟수는 납입년수 × 12를 넘지 않는다.

**보장분석**
- '현재' 금액은 유지 증권만 더한다. '권유 포함' 금액은 유지와 권유 증권을 더한다. 해지 증권은 빠진다.
- `MAX_PER_POLICY`는 한 증권 안에서 가장 큰 특약 하나만 인정한다. 통합암처럼 한 특약이 여러 줄로 쪼개져 적혀 중복으로 더해지는 것을 막기 위해서다. 다른 증권끼리는 더한다.
- 진단은 현재 금액이 0이면 '미가입', 권장 금액보다 작으면 '부족', 그 밖에는 '충분'이다.

## 원본에서 바꾼 것

- **Gemini AI 파서는 뺐다.** 원본은 Vertex AI 프록시(`backend/`)로 Gemini를 불렀고, 규칙 파서가 특약을 못 찾으면 원문을 자동으로 AI에 보냈다. 증권 원문에는 이름·질병 정보가 들어 있으므로 외부 AI로 보낼지는 팀이 정해야 한다. 지금은 규칙 파서만 있고, 못 찾으면 경고를 낸다.
- **원문에 없는 값은 지어내지 않는다.** 원본은 오늘 날짜·'(매월납, 20년)'·'0원'을 원문인 것처럼 1단계 결과에 넣었다. 이제 1단계는 비워 두고, 3단계에서 기본값을 쓸 때 경고를 남긴다.
- **'1만9천원' 같은 금액 칸을 읽는다.** 원본의 금액 정규식은 '만' 뒤에 숫자가 오면 칸을 놓쳤다.
- **기준일을 주입한다.** `today`를 인자로 받는다. 원본은 `toISOString()`(UTC)을 써서 한국 시간 새벽에는 날짜가 하루 밀렸다.
- **납입 횟수를 날짜 기준으로 센다.** 원본은 달만 보고 1을 더해, 납입일 전에도 그달 몫을 낸 것으로 셌다. 가입일이 미래이거나 날짜가 아닐 때도 1회를 낸 것으로 셌다.
- **마스터를 검사하고 미리 컴파일한다.** 표준코드 중복, 틀린 정규식, 규칙이 하나도 없는 항목을 찾아낸다. 대조기는 정렬·문자열 정리·정규식을 한 번만 한다(원본은 특약마다 다시 했다).
- **다시 대조할 때 설계사 수정을 지킨다.** 손으로 붙인 표준코드와 합산 제외를 유지한다.
- **id는 `crypto.randomUUID()`를 쓴다**(원본은 시각과 난수 5자리였다). `newId`로 바꿔 끼울 수 있다.
- enum을 `as const` 객체로 바꿨다. 값('유지', '갱신형' 등)과 화면 코드는 그대로다.

## 팀 문서와 다른 점 (정해야 할 것)

| 이 엔진 | 팀 문서 | 근거 |
|---|---|---|
| 보장분석 기능 | 기능 목록(F01~F17)에 없다. bocare 조사에는 '보장분석' 메뉴가 있다 | `plan/scope-draft.md`, `info/2026-11-03_bocare-site-analysis.md` §3-4 |
| 특약(`InsuranceRider[]`)이 증권에 딸려 있다 | `app.policy`에 보장 항목 하위 테이블이 없다(후순위) | `plan/schema.md` app.policy, `plan/decisions.md` D-005 |
| 표준 보장 마스터(113개, 권장 금액) | 해당 참조 테이블이 없다. 권장 금액을 누가 어떤 근거로 정하는지 정해야 한다 | — |
| 증권 필드: `startDate`·`endDate`·`paymentYears`·`monthlyPremium`·`status`(유지·해지·권유) | `contract_date`·`end_term_code/text`·`payment_term_code/text`·`premium_krw`. 상태와 '권유'(제안) 개념이 없다 | `plan/schema.md` app.policy |
| 원문 텍스트 붙여넣기로 등록 | F05는 수동 등록 + 증권 파일(암호화 저장) | `plan/scope-draft.md` F05 |

## 테스트

`packages/shared/test/coverage.test.ts`(테스트 43건), 픽스처는 `packages/shared/test/fixtures/coverage-samples.ts`.

```bash
pnpm vitest run packages/shared
```
