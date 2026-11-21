# public-sign — 비대면 서명(고객 쪽, 로그인 없음)

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

로그인 없는 공개 경로. 토큰은 쿼리·경로가 아니라 본문으로 보낸다(로그에 안 남기기 위해). 요청 흐름: `publicSignOpen` → `publicSignVerify` → `publicSignKeys` → `publicSignSubmit`. 공개 경로 오류 중 링크 상태 문제는 `400 link_unusable`로 통일된다.

| operationId | 메서드·경로 |
|---|---|
| `publicSignOpen` | `POST /v1/public/sign/open` |
| `publicSignVerify` | `POST /v1/public/sign/verify` |
| `publicSignKeys` | `POST /v1/public/sign/keys` |
| `publicSignSubmit` | `POST /v1/public/sign/submit` |

### `publicSignOpen`

`POST /v1/public/sign/open` — 고객이 링크를 열어 요청 상태를 본다(이름은 마스킹).

- 인증: 없음. 서명 링크 토큰을 본문 `token`으로 보낸다(IP당 15분 120회 속도 제한)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  token: string(pattern ^[A-Za-z0-9_-]{43}$);
}
```

**응답**

- `200` (`application/json`)

```text
{
  status: string;
  roles: string[];
  insuredName: string;
  insurers: string[];
  expiresAt: string;
  remainingAttempts: integer;
  verified: boolean;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 추가: 429 `rate_limited`
- 링크 상태: 400 `link_unusable`

### `publicSignVerify`

`POST /v1/public/sign/verify` — 생년월일로 본인 확인. 실패는 횟수가 차감되고 한도에 닿으면 링크가 잠긴다.

- 인증: 없음. 서명 링크 토큰을 본문 `token`으로 보낸다(IP당 15분 120회 속도 제한)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  token: string(pattern ^[A-Za-z0-9_-]{43}$);
  birthDate: string(pattern ^\d{4}-\d{2}-\d{2}$);
}
```

**응답**

- `200` (`application/json`)

```text
{
  ok: boolean;
  status: string;
  remainingAttempts: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 추가: 429 `rate_limited`
- 링크 상태: 400 `link_unusable`

### `publicSignKeys`

`POST /v1/public/sign/keys` — 서명 이미지를 암호화할 담당 설계사 기기 공개키 목록.

- 인증: 없음. 서명 링크 토큰을 본문 `token`으로 보낸다(IP당 15분 120회 속도 제한)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  token: string(pattern ^[A-Za-z0-9_-]{43}$);
}
```

**응답**

- `200` (`application/json`)

```text
{
  tenantId: string(uuid);
  generation: integer;
  keys: {
    deviceKeyId: string(uuid);
    alg: string;
    publicKey: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 이 경로: 409 `planner_keys_missing`
- 추가: 429 `rate_limited`
- 링크 상태: 400 `link_unusable`

### `publicSignSubmit`

`POST /v1/public/sign/submit` — 브라우저가 암호화한 서명 이미지 봉투와 래핑본을 제출한다.

- 인증: 없음. 서명 링크 토큰을 본문 `token`으로 보낸다(IP당 15분 120회 속도 제한)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  token: string(pattern ^[A-Za-z0-9_-]{43}$);
  dataKey: {
    id: string(uuid);
    generation: integer(>0);
    wraps: {
      deviceKeyId: string(uuid);
      alg: string;
      enc: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$);
      wrappedDek: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$);
    }[]  /* 1..10개 */;
  };
  signatures: {
    role: "insured" | "guardian_father" | "guardian_mother" | "contractor" | "beneficiary" | "reward_recipient" | "claimant" | "account_holder" | "vet";
    signerName: string(1..50자);
    previewSha256: string(pattern ^[0-9a-f]{64}$);
    image: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$);
    sizeBytes: integer(1..500000);
  }[]  /* 1..5개 */;
}
```

**요청 예시**(암호문·키 값은 모두 가짜)

```json
{
  "token": "FAKE000000000000000000000000000000000000000",
  "dataKey": {
    "id": "00000000-0000-4000-8000-000000000001",
    "generation": 1,
    "wraps": [
      { "deviceKeyId": "00000000-0000-4000-8000-0000000000d1", "alg": "ECDH-P256-HKDF-A256GCM(예시)", "enc": "FAKE_ENC_BASE64URL", "wrappedDek": "FAKE_WRAPPED_DEK_BASE64URL" }
    ]
  },
  "signatures": [
    { "role": "insured", "signerName": "홍길동", "previewSha256": "0000000000000000000000000000000000000000000000000000000000000000", "image": "FAKE_ENVELOPE_BASE64URL", "sizeBytes": 1000 }
  ]
}
```

**응답**

- `200` (`application/json`)

```text
{
  claimStatus: string;
  signedRoles: string[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 이 경로: 400 `bad_envelope`
- 추가: 429 `rate_limited`
- 링크 상태: 400 `link_unusable`

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
