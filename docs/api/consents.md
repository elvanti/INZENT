# consents — 동의·위임

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

| operationId | 메서드·경로 |
|---|---|
| `listConsentDocuments` | `GET /v1/consent-documents` |
| `customerConsents` | `GET /v1/customers/{id}/consents` |
| `recordConsent` | `POST /v1/customers/{id}/consents` |
| `revokeConsent` | `POST /v1/consents/{id}/revoke` |

### `listConsentDocuments`

`GET /v1/consent-documents` — 동의 문서 양식 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: 역할 권한 없음(조직 구성원이면 가능)

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    consentType: string;
    version: string;
    effectiveAt: string;
    requiresReconsent: boolean;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `customerConsents`

`GET /v1/customers/{id}/consents` — 고객의 동의·위임 기록 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  ready: boolean;
  statuses: {
    consentType: "collect_use" | "unique_id" | "sensitive" | "third_party" | "claim_delegation" | "planner_terms" | "privacy_policy" | "processing_entrustment";
    state: "valid" | "revoked" | "expired" | "refused" | "invalid" | "missing";
    outdated: boolean;
    recordId: string(uuid) | null;
    documentVersion: string | null;
    issues: {
      code: string;
      message: string;
    }[];
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`

### `recordConsent`

`POST /v1/customers/{id}/consents` — 동의·위임을 기록한다. 증빙 파일은 본문까지 올린 것이어야 한다(아니면 409 `documents_not_uploaded`). 새 기록과 같은 고객·같은 동의 종류의 살아 있는 기록이 쓰던 잃은 키의 증빙 파일(FN-057 재입력 표시)은, 그 파일을 쓰는 살아 있는 동의의 종류마다 표시 뒤 새 키의 증빙으로 다시 받은 기록이 생긴 때 닫는다(감사 `reentry_resolved`, meta `slot`·`slot_id`·`new_file_id`). 철회된 동의만 쓰던 증빙의 표시는 목록에 보이지 않고 닫히지도 않는다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `consent.record`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  consentDocumentId: string(uuid);
  granted: boolean;
  method: "in_person_signature" | "untact_link" | "paper_upload";
  signatureId?: string(uuid);
  evidenceFileId?: string(uuid);
  expiresAt?: string(date-time);
}
```

**응답**

- `201` (`application/json`)

```text
{
  id: string(uuid);
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `invalid_consent`, 409 `documents_not_uploaded`

### `revokeConsent`

`POST /v1/consents/{id}/revoke` — 동의를 철회한다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `consent.record`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `204` 본문 없음

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`

## 모듈 공통 오류

이 모듈의 여러 경로에서 DB 규칙·정책 위반이 아래 코드로 변환될 수 있다(경로별 목록에 없어도 발생 가능).

| 상태 | code | 의미 |
|---|---|---|
| 400 | `bad_evidence` | 동의 근거(서명·증빙 파일)가 이 고객 담당자의 것이 아님 |
| 400 | `invalid` | 제약 위반(DB) |
| 403 | `forbidden` | DB 정책 거부 |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
