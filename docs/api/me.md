# me — 내 정보·조직 전환

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

| operationId | 메서드·경로 |
|---|---|
| `getMe` | `GET /v1/me` |
| `switchTenant` | `POST /v1/me/active-tenant` |
| `getFeatures` | `GET /v1/me/features` |

### `getMe`

`GET /v1/me` — 내 정보, 소속 조직 목록, 화면이 다음 할 일을 고르는 데 쓰는 상태.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**응답**

- `200` (`application/json`)

```text
{
  user: {
    id: string(uuid);
    email: string;
    name: string;
  };
  activeTenantId: string(uuid) | null;
  memberships: {
    tenantId: string(uuid);
    tenantName: string;
    kind: string;
    role: "owner" | "admin" | "planner" | "assistant";
  }[];
  security: {
    totpEnabled: boolean;
    keySetupDoneAt: string | null;
    sessionDeviceId: string(uuid) | null;
    mfaAt: integer | null;
  };
  legalPending: boolean; // 시행 중 약관류 문서에 동의(재동의)가 필요(FN-070, legal.md)
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`

### `switchTenant`

`POST /v1/me/active-tenant` — 활성 조직을 전환하고 `tid`가 든 새 액세스 토큰을 받는다.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음
- 권한: 해당 조직의 active membership(역할 권한 없음)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  tenantId: string(uuid);
}
```

**응답**

- `200` (`application/json`)

```text
{
  accessToken: string;
  expiresIn: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 이 경로: 403 `not_member`

### `getFeatures`

`GET /v1/me/features` — 현재 조직의 기능 플래그(읽기 전용).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: 역할 권한 없음(조직 구성원)

**응답**

- `200` (`application/json`)

```text
{
  features: Record<string, boolean>;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
