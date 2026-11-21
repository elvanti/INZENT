# signing — 비대면 서명 링크(설계사 쪽)

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

설계사 쪽 경로. 링크 원문은 응답에만 있고 서버·DB에는 sha256만 남는다. 문자 발송은 아직 없다(설계사가 링크를 직접 전달).

| operationId | 메서드·경로 |
|---|---|
| `issueSigningLink` | `POST /v1/claims/{id}/signing-links` |
| `listSigningLinks` | `GET /v1/claims/{id}/signing-links` |
| `revokeSigningLink` | `POST /v1/signing-links/{id}/revoke` |

### `issueSigningLink`

`POST /v1/claims/{id}/signing-links` — 비대면 서명 링크를 발급한다(청구 draft → awaiting_signature). 링크 원문은 응답의 `link` #fragment에만 있다. 유효기간 72시간.

청구가 이미 `awaiting_signature`여도 새 링크를 발급할 수 있다. 다만 그 청구에 열린 링크(`pending`·`opened`)가 있으면 409 `link_open`으로 거부되므로, 먼저 `revokeSigningLink`로 회수하거나 만료·잠금되어야 한다. 시간이 지났거나 시도 한도에 닿은 열린 링크는 발급 시점에 `expired`·`locked`로 정리된 뒤 새 링크가 발급된다. 청구가 `draft`·`awaiting_signature`가 아니면 409 `claim_locked`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `signing_link.send`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  roles: ("insured" | "guardian_father" | "guardian_mother" | "contractor" | "beneficiary" | "reward_recipient" | "claimant" | "account_holder" | "vet")[]  /* 1..5개 */;
  recipientPhoneLast4?: string(pattern ^\d{4}$);
}
```

**응답**

- `201` (`application/json`)

```text
{
  requestId: string(uuid);
  link: string;
  expiresAt: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `insured_birth_date_required`, 403 `forbidden`, 404 `not_found`, 409 `claim_locked`, 409 `link_open`

### `listSigningLinks`

`GET /v1/claims/{id}/signing-links` — 청구의 서명 링크 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    roles: string[];
    status: string;
    attempts: integer;
    maxAttempts: integer;
    expiresAt: string;
    openedAt: string | null;
    submittedAt: string | null;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `revokeSigningLink`

`POST /v1/signing-links/{id}/revoke` — 서명 링크를 회수한다.

회수해도 청구 상태는 `awaiting_signature`로 유지된다(`draft`로 되돌리지 않는다). 회수된 링크로는 서명할 수 없다(`link_unusable`). 이어 진행하려면 `issueSigningLink`로 새 링크를 발급한다. `pending`·`opened` 링크만 회수할 수 있고, 이미 회수했거나 없는 링크는 404 `not_found`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `signing_link.revoke`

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
| 400 | `link_unusable` | 링크가 없거나 만료·잠금·회수됨(공개 경로) |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
| 2026-11-21 | `issueSigningLink` 재발급 조건·`revokeSigningLink` 후 청구 상태 명시(D-051 ②, A-4) |
