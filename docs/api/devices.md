# devices — 기기 키

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

기기 개인키는 브라우저 밖으로 나오지 않는다. 서버는 공개키만 받는다. 키 값은 base64url 문자열이다.

| operationId | 메서드·경로 |
|---|---|
| `registerFirstDevice` | `POST /v1/devices/first` |
| `useDevice` | `POST /v1/devices/{id}/use` |
| `listDevices` | `GET /v1/devices` |
| `ackKeySetup` | `POST /v1/me/key-setup-ack` |
| `recipientKeys` | `GET /v1/recipient-keys` |

### `registerFirstDevice`

`POST /v1/devices/first` — 본인의 첫 기기 공개키(P-256, 비압축 65바이트)를 등록한다. 키가 하나도 없는 본인만.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**요청 본문** (`application/json`, 필수: 예)

```text
{
  publicKey: string(80..100자);
  alg: "hpke-p256-sha256-aes256gcm";
  platform: "browser" | "pwa" | "ios_webview" | "android_webview";
  label?: string(50자 이하);
  storagePersisted?: boolean;
}
```

**응답**

- `201` (`application/json`)

```text
{
  deviceId: string(uuid);
  accessToken: string;
  expiresIn: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 이 경로: 409 `keys_already_set_up`

### `useDevice`

`POST /v1/devices/{id}/use` — 이 세션에서 쓸 기기를 선택하고 `dev` 클레임이 든 새 액세스 토큰을 받는다.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  deviceId: string(uuid);
  accessToken: string;
  expiresIn: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 이 경로: 404 `device_not_found`

### `listDevices`

`GET /v1/devices` — 내 기기 키 목록.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    generation: integer;
    alg: string;
    platform: string;
    label: string | null;
    status: string;
    storagePersisted: boolean | null;
    createdAt: string;
  }[];
  keySetupDoneAt: string | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`

### `ackKeySetup`

`POST /v1/me/key-setup-ack` — "기기 키를 잃고 다른 기기도 없으면 민감정보를 복구할 수 없다" 고지 확인을 기록한다.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**응답**

- `200` (`application/json`)

```text
{
  keySetupDoneAt: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 이 경로: 409 `no_device`

### `recipientKeys`

`GET /v1/recipient-keys` — 쓰기 암호화 수신자(소유 planner의 현재 세대 active 기기) 공개키 목록. 새 DEK를 이 전부에 래핑해야 한다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `ownerUserId` | query | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  ownerUserId: string(uuid);
  generation: integer | null;
  keys: {
    deviceKeyId: string(uuid);
    alg: string;
    publicKey: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `owner_not_found`

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
