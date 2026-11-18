# policies — 보험내역 수동 등록 (F05)

`plan/schema.md` `app.policy`, `ref.insurer`, 코드 `policy_end_term`·`policy_payment_term`을 따르는 순수 함수.

| 함수 | 하는 일 |
|---|---|
| `POLICY_END_TERM_CODES` / `POLICY_PAYMENT_TERM_CODES`, `parsePolicyTerm`, `policyTermLabel` | 기간 코드 [제안]: `y1`~`y30`(N년), `a50`~`a100`(N세), `whole`(종신), `lump`(일시납), `full`(전기납), `custom`(직접입력) |
| `parsePolicyPremium` | `55,000` · `55000원` · `5.5만` · `12만 3천` → 원 단위 정수. 음수·원 단위 소수는 null |
| `policyMaturityDate` / `policyPaymentEndDate` | N년 = 계약일 + N년, N세 = 피보험자가 만 N세 되는 생일 [제안], 일시납 = 계약일, 전기납 = 만기일, 종신·직접입력 = null |
| `validatePolicyInput(input, ctx)` | 상품명·보험료·계약일(미래 금지)·업권·보험사(활성)·기간 코드(직접입력 문구)·**납입 기간 > 만기**·계약자/피보험자·같은 고객·보험사·증권번호 중복 |
| `summarizeCustomerPolicies(rows, now)` | 상태 `paying`·`paid_up`·`matured`·`unknown`, 30일 안 만기, 납입 중 월 보험료 합계 |

## 규칙
- `premium_krw`는 **월 보험료**로 본다 [제안]. 일시납은 합계에서 빠진다(납입 완료).
- 만기·납입 종료 당일은 끝난 것으로 본다. 계산할 수 없으면 `unknown`(합계 제외) — '만기 아님'으로 단정하지 않는다.
- 2월 29일 + N년이 평년이면 2월 28일.
- 납입 > 만기 비교: 날짜로 계산할 수 있으면 날짜로, 아니면 같은 단위(N년끼리, N세끼리)로.
- 증권번호 중복은 공백·하이픈·대소문자를 무시하고 본다.
- 비활성 보험사는 새로 고를 수 없지만, 이미 그 보험사로 저장된 증권을 고칠 때(`editingId`)는 허용한다.
- 보험료는 단위(만·천·원) 둘레 공백만 무시한다. 숫자 사이 공백(`1 2`)은 오타로 보고 거부.
- `CustomerPolicyStatus` 이름은 보장분석의 `PolicyStatus`와 겹치지 않게 붙였다.
- 증권 파일 암호화 업로드(TASK-047), 보장 항목 하위 테이블(D-005 후순위)은 범위 밖.
