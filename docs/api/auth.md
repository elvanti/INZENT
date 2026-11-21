# auth — 인증

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

액세스 토큰 TTL 10분(`expiresIn` 600), MFA 진행 토큰 5분, refresh 쿠키 14일(`__Host-rt; Path=/; HttpOnly; Secure; SameSite=Strict`). 비밀번호 최소 12자. 로그인·재설정에는 속도 제한이 걸린다(README §레이트 리밋). `refresh`·`logout`은 `Origin` 검사(CSRF)를 한다.

| operationId | 메서드·경로 |
|---|---|
| `signup` | `POST /v1/auth/signup` |
| `login` | `POST /v1/auth/login` |
| `loginMfa` | `POST /v1/auth/login/mfa` |
| `refresh` | `POST /v1/auth/refresh` |
| `logout` | `POST /v1/auth/logout` |
| `passwordResetRequest` | `POST /v1/auth/password-reset/request` |
| `passwordResetConfirm` | `POST /v1/auth/password-reset/confirm` |
| `totpSetup` | `POST /v1/auth/totp/setup` |
| `totpConfirm` | `POST /v1/auth/totp/confirm` |
| `totpStepUp` | `POST /v1/auth/totp/verify` |
| `acceptInvitation` | `POST /v1/auth/invitations/accept` |

### `signup`

`POST /v1/auth/signup` — 1인 조직(solo)과 함께 가입한다.

- 인증: 없음(공개)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  email: string(email, 254자 이하);
  password: string(12..256자);
  name: string(1..50자);
}
```

**응답**

- `201` (`application/json`)

```text
{
  userId: string(uuid);
  tenantId: string(uuid);
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 이 경로: 409 `email_taken`

### `login`

`POST /v1/auth/login` — 이메일·비밀번호 로그인. 2단계 인증을 켠 계정은 `mfaToken`을 받고 `loginMfa`로 이어간다. 성공하면 `__Host-rt` refresh 쿠키가 설정된다.

- 인증: 없음(공개)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  email: string(email, 254자 이하);
  password: string(1..256자);
}
```

**응답**

- `200` (`application/json`)

```text
{
  accessToken: string;
  expiresIn: integer;
} | {
  mfaRequired: true;
  mfaToken: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 추가: 429 `rate_limited`(`Retry-After` 헤더), 401 `invalid_credentials`

### `loginMfa`

`POST /v1/auth/login/mfa` — `mfaToken`(5분 유효)과 TOTP 코드 또는 백업 코드로 로그인을 마친다. `code`와 `recoveryCode` 중 하나를 보낸다. refresh 쿠키가 설정된다.

- 인증: 없음(공개)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  mfaToken: string;
  code?: string(pattern ^\d{6}$);
  recoveryCode?: string(pattern ^[A-Z2-7]{4}-[A-Z2-7]{4}$);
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
- 이 경로: 401 `mfa_expired`
- 추가: 429 `rate_limited`(`Retry-After` 헤더), 429 `totp_locked`(TOTP 실패 누적 잠금), 401 `invalid_code`

### `refresh`

`POST /v1/auth/refresh` — refresh 쿠키로 액세스 토큰을 새로 받는다(쿠키도 회전). 요청 본문 없음.

- 인증: 액세스 토큰 없음. `__Host-rt` 쿠키 + `Origin` 헤더 검사(허용 목록은 `BZ_ALLOWED_ORIGINS`)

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
- 인증·인가: 403 `origin_not_allowed`
- 이 경로: 401 `session_revoked`, 401 `unauthorized`, 409 `refresh_superseded`

### `logout`

`POST /v1/auth/logout` — 세션을 폐기하고 refresh 쿠키를 지운다. 요청 본문 없음.

- 인증: 액세스 토큰 없음. `__Host-rt` 쿠키 + `Origin` 헤더 검사(허용 목록은 `BZ_ALLOWED_ORIGINS`)

**응답**

- `204` 본문 없음

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 403 `origin_not_allowed`

### `passwordResetRequest`

`POST /v1/auth/password-reset/request` — 재설정 메일을 보낸다. 계정 존재 여부와 무관하게 202를 돌려준다(열거 방지).

- 인증: 없음(공개)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  email: string(email, 254자 이하);
}
```

**응답**

- `202` 본문 없음

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 추가: 429 `rate_limited`(`Retry-After` 헤더)

### `passwordResetConfirm`

`POST /v1/auth/password-reset/confirm` — 재설정 토큰과 새 비밀번호로 비밀번호를 바꾼다.

- 인증: 없음(공개)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  token: string(20..100자);
  password: string(12..256자);
}
```

**응답**

- `204` 본문 없음

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 이 경로: 400 `reset_invalid`

### `totpSetup`

`POST /v1/auth/totp/setup` — TOTP 등록을 시작한다(시크릿·otpauth URI 발급). 이미 사용 중이면 409.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**응답**

- `200` (`application/json`)

```text
{
  secret: string;
  otpauthUri: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 이 경로: 409 `totp_already_enabled`

### `totpConfirm`

`POST /v1/auth/totp/confirm` — TOTP 코드로 등록을 확정한다. 백업 코드를 발급한다.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**요청 본문** (`application/json`, 필수: 예)

```text
{
  code: string(pattern ^\d{6}$);
}
```

**응답**

- `200` (`application/json`)

```text
{
  recoveryCodes: string[]  /* 10..10개 */;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 추가: 429 `totp_locked`, 401 `invalid_code`

### `totpStepUp`

`POST /v1/auth/totp/verify` — 로그인한 세션에서 TOTP 코드로 MFA를 다시 확인(step-up)하고 `mfa_at`이 갱신된 새 액세스 토큰을 받는다.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**요청 본문** (`application/json`, 필수: 예)

```text
{
  code: string(pattern ^\d{6}$);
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
- 추가: 429 `totp_locked`, 401 `invalid_code`

### `acceptInvitation`

`POST /v1/auth/invitations/accept` — 초대 토큰으로 조직에 합류한다.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**요청 본문** (`application/json`, 필수: 예)

```text
{
  token: string(20..100자);
}
```

**응답**

- `200` (`application/json`)

```text
{
  tenantId: string(uuid);
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 이 경로: 400 `invitation_invalid`

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
