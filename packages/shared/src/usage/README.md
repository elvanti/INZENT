# usage — 사용량 계량 (S04)

원가 분석용 계량(D-001b: 과금 결정과 무관하게 유지)과 요금제 한도. `plan/schema.md` §3-8 `app.usage_record`·`ref.plan`·`subscription.limits_override`·`app.invoice`, §5 팩스 계량 규칙을 따른다.

| 이름 | 하는 일 |
|---|---|
| `buildUsageRecord` | 종류(`codes.ts` `USAGE_KINDS`)·수량(0 아님, 소수 3자리, numeric(12,3))·원가(numeric(10,2))·멱등 키·`period`(한국 시간 기준 월 1일) |
| `faxDeliveredUsage` / `faxRefundUsage` / `messageUsage` / `storageDailyUsage` / `ocrUsage` | 이벤트별 계량 행(멱등 키 `fax:` · `fax-refund:` · `msg:` · `storage:<테넌트>:<날짜>` · `ocr:`). 환불의 `period`는 원래 전달 시각 기준 |
| `mergeUsageRecords(existing, incoming)` | 같은 키 + 같은 내용 = 건너뜀(재시도), 같은 키 + 다른 내용 = 충돌(저장 안 함), 전달 없거나 장수를 넘는 팩스 환불 = `orphan_refund` |
| `aggregateUsage(records, { tenantId, period })` | 종류별 사용·환불·순사용량·원가(1/1000 정수 연산) |
| `resolveUsageLimits` / `checkUsageLimits` / `checkSeatLimit` | `included` 위에 `limits_override`, 남음·초과·80% 경고, 한도 없음 = 무제한 |
| `draftUsageInvoice` | `invoice.lines` 모양 초안, 부가세 10% 원 미만 버림 [제안]. 초과 단가(N6 미결)가 없으면 월 요금만 |

## 규칙 [제안]
- **한도 없음 = 무제한**: 한도 점검과 청구서 초안이 같은 규칙(초과 단가가 있어도 한도 없는 종류는 초과 청구 없음). 잘못된 덮어쓰기 값은 요금제 한도를 지우지 않는다.
- `occurredAt`은 오프셋 있는 UTC ISO로 정규화해 저장(DB `timestamptz`와 `period`가 어긋나지 않게).
- GB = 10^9 바이트, 저장 계량은 하루 1행(0이면 기록 안 함).
- 월 경계는 한국 시간.
