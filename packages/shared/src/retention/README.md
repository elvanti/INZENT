# retention — 보관·파기 일정 (S08)

scope S08(해지 시 반출 → 유예 후 파기, 보관기간 경과 청구건 자동 파기)과 schema `claim.retention_until`·`file_object.retention_until/purged_at`·`tenant.status/closing_requested_at/purge_after`를 판정한다. 실제 삭제·crypto-shred는 파기 잡(TASK-084)이 하고, 이 엔진은 **무엇을 언제 지워도 되는지**만 정한다.

| 이름 | 하는 일 |
|---|---|
| `claimRetentionUntil(createdAt, years = 3)` | 생성 시각의 한국 날짜 + N년(2월 29일 → 평년 2월 28일) |
| `planRetentionPurge({ claims, files, now })` | 파기 후보와 보류(`in_progress`·`bad_date`·`claim_retained`) |
| `requestTenantClosure` / `cancelTenantClosure` / `completeTenantPurge` / `tenantClosureStatus` | 해지 요청 → 유예(반출 가능, 취소 가능) → 파기 예정 → 해지됨 |

## 규칙 [제안, 법률·보안 검토]
- 청구 보관 3년, 해지 유예 30일(`RETENTION_DEFAULTS`, 인자로 변경 가능).
- 보관 만료일 **당일까지 보관, 다음 날부터** 파기 후보(한국 날짜 기준).
- **끝난 상태(`sent`·`canceled`)만 후보**(허용 목록). 재시도 가능한 `failed`·`partially_failed`와 진행 중 상태는 `in_progress`, 모르는 상태값은 `unknown_status`로 보류. 사용자가 삭제한 청구는 상태와 무관하게 후보.
- 해지 유예는 1일 이상 정수만(`bad_grace`).
- 같은 계획에 청구와 그 파일이 함께 후보면, 파기 잡은 둘을 함께(또는 청구 먼저) 지운다. `file_object`에는 `claim_id` 칸이 없으므로 호출자가 첨부·문서의 청구 연결을 빠짐없이 넘겨야 한다.
- 파일은 연결된 청구가 남아 있으면 보류(청구보다 먼저 지우지 않음). 보관일이 없는 행은 자동 파기 대상이 아님. 날짜를 읽을 수 없으면 보류.
- 해지 중 `purge_after`를 읽을 수 없으면 파기하지 않는다(유예로 봄).
