# claim-prefill — 고객 자동 채움 (F09)

청구 위자드에서 고객 DB 값으로 당사자(`app.claim_party` 스냅샷)와 청구 머리값을 채운다. 민감 암호문은 웹 API가 읽지 않고 DB 함수 `app.copy_party_from_customer`가 복사하므로(schema §4-1), 엔진은 **비민감 값만 채우고 13자리 암호문은 "어느 고객에서 복사할지"(`rrnEncFromCustomerId`)만 표시**한다.

| 함수 | 하는 일 |
|---|---|
| `ageOnDate(birth, onDate)` | 만 나이(생일 당일 +1, 2월 29일생은 평년 3월 1일) |
| `deriveClaimPrefillContext({ insuredBirthDate, accidentDate, now })` | `insured_is_minor`(만 19세 미만). 사고일 없으면 now의 한국 날짜. 모르면 값을 만들지 않음 |
| `planClaimPartyPrefill({ tenantId, parties, insured, customers, relations, assign })` | 역할별 초안: 피보험자, 친권자(관계 `부`·`모`), same_as가 허용하면 기본 "피보험자와 동일", `assign`으로 지정 |
| `mergeClaimPartyPrefill(existing, prefill)` | **같은 고객의 행에만** 빈 칸을 채우고 다른 값은 `conflicts`. 사용자가 "동일"로 둔 행·직접 입력한 사람·다른 고객 행은 그대로(다른 사람 값·암호문 복사 대상이 섞이지 않게). 완전히 빈 행은 자동 채움으로 바꿈 |

## 규칙
- `parties`는 템플릿 엔진 `resolveParties(template, values, context)` 결과(미성년이면 친권자가 필수로 바뀜).
- 관계 코드는 PR #7 고객 엔진과 같은 한글 원문(`본인·배우자·부·모·부모·자녀·형제자매·기타`). 관계가 `부모`뿐이거나 같은 관계(`부`/`모`)의 고객이 여럿이면 정할 수 없어 비우고 안내(`ambiguous_guardian`). 쓸 수 없는 고객을 가리키는 관계는 없는 것으로 본다.
- 삭제되었거나 다른 테넌트인 고객은 쓰지 않는다.
- 전화는 숫자만. 비교도 숫자만(형식 차이는 충돌 아님).
- 계좌(`account_enc`) 자동 채움은 고객 계좌 저장 플래그가 결정 대기라 범위 밖.
