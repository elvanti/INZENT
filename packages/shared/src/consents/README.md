# consents — 동의·위임 엔진 (F06)

`plan/schema.md`의 `ref.consent_document`·`app.consent_record` 행 모양을 받는 순수 함수. DB·API(TASK-044)가 생기면 행을 그대로 넘기면 된다. '지금'은 항상 인자(`now`)로 받는다.

| 함수 | 하는 일 |
|---|---|
| `validateConsentRecord(record, documents)` | 증빙(서명 방식 → `signatureId`, 종이 → `evidenceFileId`), 날짜 순서, 문서 유효 기간, 미등록 문서 |
| `resolveConsentStatus(customerId, type, records, documents, now, opts)` | 최신 기록 기준 `valid / revoked / expired / refused / invalid / missing`, 구버전이면 `outdated` |
| `checkClaimConsents({ subjectIds, records, documents, now })` | 당사자마다 고객용 5종이 모두 `valid`인지, 빠진 종류 |
| `listExpiringConsents({ records, documents, now, withinDays })` | 기준 일수 안에 만료되는 유효 동의(만료 순) |
| `currentConsentDocument(type, documents, now)` | 지금 쓰이는 동의서 버전 |

## 판정 규칙
- 시각: `Z`·`±hh:mm`이 붙으면 그대로, 없으면 한국 시간(+09:00). 날짜만 쓰면 그날 0시(한국 시간). 실행 기계의 시간대와 무관하다(`parseConsentTime`).
- 날짜를 읽을 수 없으면 막는다: 기록·문서 날짜 오류는 `invalid_date`(그 종류 invalid), 기준 시각 오류는 `checkClaimConsents`가 `invalid_now`로 불가, 나머지 함수는 `RangeError`.
- 최신 기록 = `grantedAt`이 가장 늦은 것(동률이면 `createdAt`, 그래도 같으면 거부가 이김). 그 기록 하나로 판정한다. 다시 받으면 새 기록이 이긴다.
- 순서: 기록 없음 → missing, 검증 이슈 → invalid, `granted=false` → refused, `revokedAt ≤ now` → revoked, `expiresAt ≤ now` → expired, 그 외 valid. 경계 시각은 철회·만료 쪽.
- 애매하면 막는다: 당사자 없음(`no_subjects`), 미등록 문서를 가리키는 기록(`unknown_document`)은 청구 불가.

## 기본값과 [법률·보안 검토]
- 고객용 필수 5종(`collect_use, unique_id, sensitive, third_party, claim_delegation`)은 scope F06 정의를 따른 것이다. 법적으로 필요한 범위는 검토 대상.
- 새 버전 동의서가 나와도 옛 버전 동의는 유효(`outdated` 경고). `requireCurrentVersion: true`면 무효. 재동의 필요 여부는 검토 대상.
- 기본 유효기간 없음. 기록의 `expiresAt`만 쓴다.
- 어떤 종류의 동의서가 모두 은퇴(`retiredAt`)했어도 기본값에서는 옛 동의가 유효(`outdated`)로 남는다.
