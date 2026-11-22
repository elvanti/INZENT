# tenant — 구성원·초대·감사·보조자·대리 접속

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

owner·admin 중심의 조직 관리. 다른 조직의 대상은 404로 응답한다(존재 여부 비노출).

| operationId | 메서드·경로 |
|---|---|
| `listMembers` | `GET /v1/tenant/members` |
| `changeMemberRole` | `PATCH /v1/tenant/members/{userId}` |
| `createInvitation` | `POST /v1/tenant/invitations` |
| `listAudit` | `GET /v1/audit` |
| `listAssistantAssignments` | `GET /v1/tenant/assistant-assignments` |
| `assignAssistant` | `POST /v1/tenant/assistant-assignments` |
| `revokeAssistantAssignment` | `POST /v1/tenant/assistant-assignments/revoke` |
| `listSupportAccess` | `GET /v1/tenant/support-access` |
| `grantSupportAccess` | `POST /v1/tenant/support-access` |
| `revokeSupportAccess` | `POST /v1/tenant/support-access/{id}/revoke` |

### `listMembers`

`GET /v1/tenant/members` — 현재 조직의 구성원 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: 역할 권한 없음(조직 구성원)

**응답**

- `200` (`application/json`)

```text
{
  members: {
    userId: string(uuid);
    name: string;
    email: string;
    role: "owner" | "admin" | "planner" | "assistant";
    status: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `changeMemberRole`

`PATCH /v1/tenant/members/{userId}` — 구성원 역할 변경. owner 부여·회수 금지, 자기 역할 변경 금지, admin은 planner↔assistant만(DB 트리거가 최종 강제).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `member.manage`(추가로 shared 규칙이 사유별 403)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `userId` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  role: "owner" | "admin" | "planner" | "assistant";
}
```

**응답**

- `200` (`application/json`)

```text
{
  userId: string(uuid);
  role: "owner" | "admin" | "planner" | "assistant";
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `forbidden`, 404 `not_found`

### `createInvitation`

`POST /v1/tenant/invitations` — 구성원 초대. 토큰은 메일 링크 #fragment로만 전달한다. 같은 조직·이메일의 수락 전 초대는 1개다: 다시 보내면 이전 대기 초대(만료 포함)를 지우고 새 토큰으로 재발송한다(이전 링크는 무효, 멱등성 리뷰 I-3). 메일 발송이 실패해도 초대는 만들어지고 `mailSent: false`로 알린다(같은 요청을 다시 보내면 재발송).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `member.invite`

**요청 본문** (`application/json`, 필수: 예)

```text
{
  email: string(email, 254자 이하);
  role: "admin" | "planner" | "assistant";
}
```

**응답**

- `201` (`application/json`)

```text
{
  invitationId: string(uuid);
  expiresAt: string;
  mailSent: boolean;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `forbidden`, 409 `invitation_pending`(같은 이메일 초대가 동시에 들어옴)

### `listAudit`

`GET /v1/audit` — 감사 로그 조회. owner·admin은 조직 전체, 그 외 역할은 본인 행위만(`audit.read` 또는 `audit.read_self`). `before` 커서로 페이지를 넘긴다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `audit.read` 또는 `audit.read_self` 중 하나(owner·admin=전체, 그 외=본인 행위만)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `before` | query | 아니오 | `integer(>0)` |
| `limit` | query | 아니오 | `integer(1..100, 기본 50)` |

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: integer;
    action: string;
    actorType: string;
    actorId: string(uuid) | null;
    entityType: string | null;
    entityId: string(uuid) | null;
    at: string;
    meta: Record<string, any>;
  }[];
  nextBefore: integer | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `forbidden`

### `listAssistantAssignments`

`GET /v1/tenant/assistant-assignments` — 보조자 배정 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `member.manage`

**응답**

- `200` (`application/json`)

```text
{
  items: {
    assistantUserId: string(uuid);
    plannerUserId: string(uuid);
    createdAt: string;
    revokedAt: string | null;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `assignAssistant`

`POST /v1/tenant/assistant-assignments` — 보조자(assistant)를 설계사(planner)에 배정한다. 회수했던 배정은 되살린다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `member.manage`

**요청 본문** (`application/json`, 필수: 예)

```text
{
  assistantUserId: string(uuid);
  plannerUserId: string(uuid);
}
```

**응답**

- `201` (`application/json`)

```text
{
  assistantUserId: string(uuid);
  plannerUserId: string(uuid);
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `bad_roles`, 409 `already_assigned`

### `revokeAssistantAssignment`

`POST /v1/tenant/assistant-assignments/revoke` — 보조자 배정을 회수한다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `member.manage`

**요청 본문** (`application/json`, 필수: 예)

```text
{
  assistantUserId: string(uuid);
  plannerUserId: string(uuid);
}
```

**응답**

- `204` 본문 없음

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`

### `listSupportAccess`

`GET /v1/tenant/support-access` — 대리 접속(플랫폼 지원 담당자 비민감 읽기) 승인 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `member.manage`

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    staffUserId: string(uuid);
    approvedBy: string(uuid);
    reason: string;
    startsAt: string;
    expiresAt: string;
    revokedAt: string | null;
    active: boolean;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `grantSupportAccess`

`POST /v1/tenant/support-access` — 지원 담당자에게 최대 24시간 비민감 읽기를 승인한다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `member.manage`

**요청 본문** (`application/json`, 필수: 예)

```text
{
  staffUserId: string(uuid);
  reason: string(2..200자);
  hours: integer(1..24);
}
```

**응답**

- `201` (`application/json`)

```text
{
  id: string(uuid);
  expiresAt: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `bad_grant`, 404 `not_found`

### `revokeSupportAccess`

`POST /v1/tenant/support-access/{id}/revoke` — 대리 접속 승인을 회수한다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `member.manage`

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
| 403 | `forbidden` | DB 정책·트리거 거부 |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
