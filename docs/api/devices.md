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
| `requestDeviceEnrollment` | `POST /v1/devices/enrollments` |
| `getDeviceEnrollment` | `GET /v1/devices/enrollments/{id}` |
| `verifyDeviceEnrollmentCode` | `POST /v1/devices/enrollments/verify` |
| `confirmDeviceEnrollment` | `POST /v1/devices/enrollments/{id}/confirm` |
| `getEnrollmentChallenge` | `GET /v1/devices/enrollments/{id}/challenge` |
| `listEnrollmentRewrap` | `GET /v1/devices/enrollments/{id}/rewrap` |
| `submitEnrollmentRewrap` | `POST /v1/devices/enrollments/{id}/rewrap` |
| `skipUnrecoverableDataKey` | `POST /v1/devices/enrollments/{id}/rewrap/skip` |
| `getEnrollmentWitness` | `GET /v1/devices/enrollments/witness` |
| `reportUnopenableDataKey` | `POST /v1/devices/enrollments/witness` |
| `submitWitnessRewrap` | `POST /v1/devices/enrollments/witness/rewrap` |
| `activateDeviceEnrollment` | `POST /v1/devices/enrollments/{id}/activate` |
| `getRevokeChallenge` | `POST /v1/devices/{id}/revoke/challenge` |
| `revokeDevice` | `POST /v1/devices/{id}/revoke` |

### `registerFirstDevice`

`POST /v1/devices/first` — 본인의 첫 기기 공개키(P-256, 비압축 65바이트)를 등록한다. 키가 하나도 없는 본인만. 분실 선언으로 이전 키 세대가 모두 파기(shredded)됐으면 다음 세대 번호로 다시 시작한다(0018, [key-loss.md](./key-loss.md)). 재시작은 최근 5분 TOTP가 필요하고(403 `mfa_required`), 커밋 뒤 알림 메일(개인정보 없음)을 보내며 감사 `device_register`의 meta는 `{method: 'restart'}`다.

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
- 인증·인가(추가): 403 `mfa_required`(파기 뒤 재시작일 때만)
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

## 기기 추가(두 번째 기기부터, D-053 T1-1·N29 A)

흐름: 새 기기(B)가 `requestDeviceEnrollment`로 6자리 코드를 받아 화면에 보인다 → 이미 쓰는 기기(A)가 step-up 후 코드를 넣는다(`verifyDeviceEnrollmentCode`) → A가 응답의 `approverChallenge`를 자기 개인키로 연다 → 두 화면의 공개키 지문을 사람이 대조하고 A가 `confirmDeviceEnrollment`(지문 + 연 값) → A가 `listEnrollmentRewrap`으로 자기 앞 래핑본을 받아 브라우저에서 풀어 B 공개키로 다시 래핑(crypto-core `rewrapDek`)하고 `submitEnrollmentRewrap` → 누락이 0이면 `activateDeviceEnrollment` → B는 `useDevice`로 세션에 기기를 연결한다.

- 코드는 응답에만 있다. DB에는 HMAC-SHA256(서버 페퍼 `BZ_DEVICE_CODE_PEPPER`, 라벨 ‖ user_id ‖ 새 기기 공개키 sha256 ‖ 코드)만 저장한다. `enrollment_id`는 DB 함수가 만들기 때문에 해시 입력에 넣지 못해 등록마다 다른 새 기기 공개키 지문으로 묶었다(0017 `code_hash` 컬럼 주석은 그대로).
- 코드 수명 10분, 5회 틀리면 잠금(종착). 코드 대조 후 10분 안에 지문을 확인해야 한다. 재래핑 재개에는 기한이 없다.
- 사용자당 열린 등록은 1개다. 새 요청이 이전 등록을 취소한다. 활성 기기는 3대까지다.
- 지문(`fingerprint`)은 공개키(비압축 65바이트)의 SHA-256 소문자 hex 64자다.
- **승인 기기 소지 증명**: 세션의 `dev`는 본인 active 기기 id만 맞으면 `useDevice`로 어느 세션에나 붙으므로 개인키 소지를 증명하지 않는다. 그래서 코드 대조 응답에 승인 기기 공개키로 봉인한 `approverChallenge`를 싣고, `confirmDeviceEnrollment`가 기기가 연 값(`approverProof`)을 대조한다. 재래핑·활성화는 이 확인을 거친 등록(승인 기기 = `dev`)에만 열린다.
  - 값 c = HMAC-SHA256(`BZ_DEVICE_CODE_PEPPER`, `"bozone/device-approve-pop/v1\0"` ‖ enrollment_id ‖ `\0` ‖ 승인 기기 id ‖ `\0` ‖ code_verified_at(UTC, `YYYY-MM-DDTHH:MM:SS.ffffff`)), 32바이트. 서버는 저장하지 않고 confirm 때 다시 계산해 상수시간 비교한다.
  - 봉인(crypto-core 공개 API): 서버가 임시 DEK(`dataKeyId`)로 c를 봉투 암호화(`envelope`, 필드 유형 id 255)하고 그 DEK를 승인 기기에 래핑(`alg`·`enc`·`wrappedDek`)한다. 래핑·봉투 문맥의 `tenantId` 자리에는 `enrollmentId`를 쓴다.
  - 여는 법: `unwrapDek({alg, enc, wrappedDek}, {deviceKeyId: 승인 기기 id, keyPair}, {tenantId: enrollmentId, dataKeyId})` → `decryptField(dek, {tenantId: enrollmentId, fieldTypeId: 255}, envelope)` → 32바이트를 base64url로 `approverProof`에 넣는다.
  - 틀리면 403 `approver_proof_invalid`이고 등록이 끝난다(새 기기 폐기·등록 취소, 감사 `device_approve` outcome `proof_mismatch`). 새 기기에서 다시 요청해야 한다.
  - **confirm 뒤 단계도 같은 c를 다시 낸다**(T1-4 M2): `listEnrollmentRewrap`·`submitEnrollmentRewrap`·`activateDeviceEnrollment`는 요청 헤더 `x-approver-proof`(confirm의 `approverProof`와 같은 값)를 요구한다. 없거나 틀리면 403 `approver_proof_required`이고 등록은 유지된다. `useDevice`로 `dev`만 얻은 세션이 진행 중인 등록을 쓰레기 래핑본으로 선점·활성화하는 것을 막는다. 헤더라 URL·접근 로그에 남지 않는다.
  - c는 결정적이므로 challenge를 잃어도(새로고침·재로그인) `getEnrollmentChallenge`로 같은 c를 다시 봉인해 받는다. 지문 확인 전(`code_verified`) 재개도 된다.
- **열 수 없는 DEK(N1, D-055)**: 승인 기기가 풀지 못한 DEK는 `skipUnrecoverableDataKey`로 새 기기에 대해 '복구 불가' 표식(별도 표 `app.data_key_unrecoverable`, 래핑본은 만들지 않는다)을 남기고, 그 DEK로 암호화된 필드를 재입력 대상(`sensitive_reentry`)으로 만든다. 표식된 DEK는 누락 목록·활성화 누락 검사에서 빠진다. 다른 active 기기에 그 DEK 래핑본이 있고 그 기기가 **이 등록에서** 열 수 없다고 알리지 않았으면 건너뛰지 않는다(409 `other_device_can_open`). 그 기기에서 `getEnrollmentWitness`로 확인해 열 수 없는 키만 `reportUnopenableDataKey`로 알리면 승인 기기가 다시 건너뛸 수 있다. 열 수 있으면 새 기기에서 다시 요청해 그 기기에서 승인한다. 표식·알림은 그 등록 안에서만 유효하다.
- 새 기기가 활성화되면 커밋 뒤 본인에게 알림 메일을 보낸다(개인정보 없음: 기기 이름·id·IP 없이 안내만. 실패해도 활성화는 유지, warn).

### `requestDeviceEnrollment`

`POST /v1/devices/enrollments` — 새 기기 공개키로 pending 기기와 등록 요청을 만들고 6자리 코드를 받는다. 이전 열린 등록은 취소된다.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음
- 응답 헤더: `Cache-Control: no-store`(코드 포함)
- 속도 제한: 사용자당 1시간 10회, IP당 1시간 100회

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
  enrollmentId: string(uuid);
  deviceId: string(uuid);
  code: string(6자리 숫자);
  fingerprint: string(hex 64자);
  expiresAt: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 이 경로: 400 `bad_public_key`, 409 `no_active_keys`(첫 기기 미등록·분실 유예 중), 409 `device_limit`, 409 `duplicate`(이미 등록된 공개키), 429 `rate_limited`

### `getDeviceEnrollment`

`GET /v1/devices/enrollments/{id}` — 내 등록 요청의 상태와 재래핑 진행. 재래핑 중이면 DB가 다시 센다.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  status: string; // pending | code_verified | rewrapping | done | expired | locked | cancelled
  rewrapTotal: integer | null;
  rewrapDone: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 이 경로: 404 `not_found`(없음·남의 등록)

### `verifyDeviceEnrollmentCode`

`POST /v1/devices/enrollments/verify` — 기존 기기에서 새 기기 화면의 코드를 대조한다. 맞으면 새 기기 공개키·지문과 승인 기기 소지 증명 challenge를 돌려준다. 틀린 시도는 커밋된다.

- 인증: 액세스 토큰 + 세션 기기(`dev`, 없으면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- 승인 기기 = 액세스 토큰의 `dev`. 본문에 기기 id를 넣어도 무시한다(M1). 코드를 확인한 기기가 아니면 409 `enroll_state`

**요청 본문** (`application/json`, 필수: 예)

```text
{
  code: string(6자리 숫자);
}
```

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  remainingAttempts: integer;
  newDevice: {
    id: string(uuid);
    alg: string;
    publicKey: string;
    fingerprint: string(hex 64자);
    platform: string;
    label: string | null;
  };
  approverChallenge: { // 승인 기기 공개키로 봉인한 소지 증명 값(위 '승인 기기 소지 증명')
    dataKeyId: string(uuid);
    alg: string;
    enc: string;
    wrappedDek: string;
    envelope: string;
  };
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`
- 이 경로: 400 `enroll_code_invalid`(메시지에 남은 시도), 404 `no_pending_enrollment`, 410 `enroll_expired`, 423 `enroll_locked`(5회 실패), 409 `enroll_state`

### `confirmDeviceEnrollment`

`POST /v1/devices/enrollments/{id}/confirm` — 사람이 두 화면의 지문을 대조한 뒤 호출한다. 서버가 승인 기기 소지 증명을 먼저 대조하고(틀리면 등록 종료), 지문을 새 기기 공개키와 다시 대조한 뒤 재래핑을 시작한다. 지문 불일치도 감사에 남는다(`device_approve` outcome `fingerprint_mismatch`).

- 인증: 액세스 토큰 + 세션 기기(`dev`, 없으면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- 승인 기기 = 액세스 토큰의 `dev`. 본문에 기기 id를 넣어도 무시한다(M1). 코드를 확인한 기기가 아니면 409 `enroll_state`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  fingerprint: string(hex 64자);
  approverProof: string; // verify 응답 approverChallenge를 연 32바이트, base64url 43자
}
```

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  rewrapTotal: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`
- 이 경로: 403 `approver_proof_invalid`(등록 취소됨), 404 `not_found`, 409 `fingerprint_mismatch`, 409 `enroll_state`, 410 `enroll_expired`(코드 대조 후 10분 경과)

### `getEnrollmentChallenge`

`GET /v1/devices/enrollments/{id}/challenge` — 재개용 재봉인. 승인 기기 소지 증명 c(위 정의, 결정적)를 승인 기기 공개키로 다시 봉인해 준다. 지문 확인 전(`code_verified`)이면 이 응답의 `newDevice`로 지문을 다시 대조한 뒤 `confirmDeviceEnrollment`, 재래핑 중(`rewrapping`)이면 연 값을 `x-approver-proof`로 써서 이어 간다.

- 인증: 액세스 토큰 + 세션 기기(`dev`, 없거나 active가 아니면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- 승인 기기 = 액세스 토큰의 `dev`. 코드를 확인한 기기가 아니면 409 `enroll_state`
- 응답 헤더: `Cache-Control: no-store`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  status: "code_verified" | "rewrapping";
  newDevice: {
    id: string(uuid);
    alg: string;
    publicKey: string;
    fingerprint: string(hex 64자);
    platform: string;
    label: string | null;
  };
  approverChallenge: { // verify 응답과 같은 형식·같은 c(봉인은 매번 새로)
    dataKeyId: string(uuid);
    alg: string;
    enc: string;
    wrappedDek: string;
    envelope: string;
  };
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`
- 이 경로: 404 `not_found`, 409 `enroll_state`(코드 대조 전·끝난 등록·승인 기기가 아님)

### `listEnrollmentRewrap`

`GET /v1/devices/enrollments/{id}/rewrap` — 새 기기 래핑본이 아직 없는 DEK 페이지(id 순)와 이 기기(승인 기기) 앞 래핑본. 브라우저가 풀어서 `newDevice.publicKey`로 다시 래핑한다(래핑 문맥의 tenantId는 항목의 `tenantId`).

- 인증: 액세스 토큰 + 세션 기기(`dev`, 없으면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- 승인 기기 = 액세스 토큰의 `dev`. 본문에 기기 id를 넣어도 무시한다(M1). 코드를 확인한 기기가 아니면 409 `enroll_state`
- 응답 헤더: `Cache-Control: no-store`
- `approverWrap`이 `null`이면 이 기기 앞 래핑본이 없어 이 기기로 풀 수 없는 DEK다. 래핑본이 있어도 브라우저에서 풀리지 않으면 같은 상황이다. 이런 DEK가 있으면 활성화가 막힌다(409 `rewrap_incomplete`). 처리는 `skipUnrecoverableDataKey`(D-055): 복구 불가로 표식하고 재입력 대상으로 만든 뒤 활성화한다. 표식된 DEK는 이 목록에서 빠진다.

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `x-approver-proof` | header | 재래핑 중이면 예 | `string`, base64url 43자. confirm의 `approverProof`와 같은 값(없거나 틀리면 403 `approver_proof_required`) |
| `after` | query | 아니오 | `string(uuid)`. 이전 페이지의 `nextAfter` |
| `limit` | query | 아니오 | `integer`, 1..500, 기본 100 |

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  newDevice: {
    id: string(uuid);
    alg: string;
    publicKey: string;
  };
  items: {
    dataKeyId: string(uuid);
    tenantId: string(uuid);
    approverWrap: {
      alg: string;
      enc: string;
      wrappedDek: string;
    } | null;
  }[];
  nextAfter: string(uuid) | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`, 403 `approver_proof_required`
- 이 경로: 404 `not_found`, 409 `enroll_state`(재래핑 단계가 아님·승인 기기가 아님)

### `submitEnrollmentRewrap`

`POST /v1/devices/enrollments/{id}/rewrap` — 새 기기 앞 재래핑본을 올린다. 대상 기기는 등록 행에서 정한다(본문으로 받지 않음). 조직별로 한 트랜잭션이며, 이미 올린 DEK는 건너뛰고 그 수를 `skipped`로 알린다(중단 후 재개). 이미 올린 래핑본은 바꿀 수 없으므로, 잘못 올린 것이 의심되면 등록을 새로 요청해야 한다.

- 인증: 액세스 토큰 + 세션 기기(`dev`, 없으면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- 승인 기기 = 액세스 토큰의 `dev`. 본문에 기기 id를 넣어도 무시한다(M1). 코드를 확인한 기기가 아니면 409 `enroll_state`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `x-approver-proof` | header | 재래핑 중이면 예 | `string`, base64url 43자. confirm의 `approverProof`와 같은 값(없거나 틀리면 403 `approver_proof_required`) |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  wraps: {
    dataKeyId: string(uuid);
    tenantId: string(uuid);
    alg: string;
    enc: string;
    wrappedDek: string;
  }[]; // 1..500개
}
```

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  status: string;
  rewrapTotal: integer | null;
  rewrapDone: integer;
  skipped: integer; // 이미 래핑본이 있어 건너뛴 수
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`, 403 `approver_proof_required`
- 이 경로: 404 `not_found`, 409 `enroll_state`, 409 `bad_data_key`(다른 조직·남의 DEK·없는 DEK, 알고리즘 불일치 — 문구 "이 기기 등록으로 옮길 수 있는 키가 아닙니다.")

### `skipUnrecoverableDataKey`

`POST /v1/devices/enrollments/{id}/rewrap/skip` — 승인 기기가 열 수 없는 DEK(N1) 1개를 이 등록의 새 기기에 대해 '복구 불가'로 표식하고, 그 DEK로 암호화된 필드를 재입력 대상으로 만든다(D-055, 마이그레이션 0025). 래핑본은 만들지 않으므로 정상 래핑본과 섞이지 않는다. 표식된 DEK는 `listEnrollmentRewrap` 목록과 활성화 누락 검사에서 빠진다. 같은 DEK를 다시 보내면 `reentries` 0으로 같은 결과다(재시도 멱등).

- 인증: 액세스 토큰 + 세션 기기(`dev`, 없으면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- 승인 기기 = 액세스 토큰의 `dev`. 코드를 확인한 기기가 아니면 409 `enroll_state`. 재래핑 단계(`rewrapping`)에서만 된다
- 다른 active 기기(승인 기기·새 기기 제외)에 그 DEK 래핑본이 있고, 그 기기가 **이 등록에서** 열 수 없다고 알리지 않았으면(`reportUnopenableDataKey`) 건너뛰지 않는다: 409 `other_device_can_open`. 이때도 이 승인 기기의 '열 수 없음' 알림은 남아 다른 기기의 확인 목록(`getEnrollmentWitness`)이 된다. 지난 등록의 알림은 효력이 없다(다른 등록에서는 안전망이 다시 적용된다). 그 기기가 열 수 있는 키는 증인 재래핑(`submitWitnessRewrap`, D053-M3a)으로 새 기기에 옮겨지고, 그 뒤 이 호출은 409 `already_rewrapped`다
- 재입력 대상: 청구가 아닌 엔티티는 0018 파기와 같은 규칙(삭제되지 않은 고객의 주민번호·진료 메모, 고객 계좌, 고객 서류 파일). 청구 쪽(민감 값·계좌·당사자 주민번호·신분증·청구 첨부)은 **draft 청구만** 표시한다. 진행 중 비-draft 청구(awaiting_signature·signed·document_ready)는 표시하지 않고 `reentriesDeferred` 수로만 알린다(서명 무효·draft 복귀는 후속). 값은 바꾸지 않는다
- 감사 `device_rewrap_skip`(DB가 기록, 플랫폼 체인): meta `{outcome, enrollment_id, data_key_id, approver_device_key_id, reentries?, deferred?}`(id·수치만). 알림이나 표식이 새로 생긴 호출만 기록한다(재시도 멱등)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `x-approver-proof` | header | 예 | `string`, base64url 43자. confirm의 `approverProof`와 같은 값(없거나 틀리면 403 `approver_proof_required`) |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  dataKeyId: string(uuid);
}
```

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  status: string;
  rewrapTotal: integer | null;
  rewrapDone: integer; // 래핑본 또는 복구 불가 표식이 있는 DEK 수
  reentries: integer; // 이번에 새로 만든 재입력 표시 수
  reentriesDeferred: integer; // 진행 중 비-draft 청구라 표시를 보류한 필드 수
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`, 403 `approver_proof_required`
- 이 경로: 404 `not_found`, 409 `enroll_state`, 409 `no_active_keys`, 409 `bad_data_key`(이 세대의 내 active DEK가 아님), 409 `already_rewrapped`, 409 `other_device_can_open`

### `getEnrollmentWitness`

`GET /v1/devices/enrollments/witness` — 증인 확인 목록(D-055). 본인의 재래핑 중인 등록에서 승인 기기가 열 수 없다고 알렸고(`skipUnrecoverableDataKey`가 409 `other_device_can_open`을 낸 DEK), 이 기기(세션 `dev`) 앞 래핑본이 있으며 이 기기가 아직 알리지 않았고 새 기기 래핑본이 아직 없는 DEK와 그 래핑본을 준다. 브라우저가 자기 키로 열어 보고, 열 수 없는 것은 `reportUnopenableDataKey`로 알리고, 열 수 있는 것은 사람이 새 기기 지문을 대조한 뒤 `submitWitnessRewrap`으로 새 기기에 옮긴다(D053-M3a).

- 인증: 액세스 토큰 + 세션 기기(`dev`, 없으면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- 세션 기기가 그 등록의 승인 기기·새 기기이거나 확인할 DEK가 없으면 404 `not_found`
- 증인 소지 증명 c = HMAC-SHA256(`BZ_DEVICE_CODE_PEPPER`, `"bozone/device-witness-pop/v1\0"` ‖ enrollment_id ‖ `\0` ‖ 이 기기 id ‖ `\0` ‖ code_verified_at), 32바이트. 승인 c와 라벨이 달라 서로 대신할 수 없다. 봉인 문맥은 `tenantId` 자리 = `enrollmentId`, 봉투 필드 유형 id **253**(승인 challenge 255·폐기 254와 분리). 여는 법: `unwrapDek({alg, enc, wrappedDek}, {deviceKeyId: 이 기기 id, keyPair}, {tenantId: enrollmentId, dataKeyId})` → `decryptField(dek, {tenantId: enrollmentId, fieldTypeId: 253}, envelope)`
- `newDevice`: 새 기기 공개키와 지문(D053-M3a). 브라우저는 `fingerprint`를 믿지 않고 `publicKey`(P-256 비압축 65바이트)의 SHA-256 hex로 다시 계산해 서로 다르면 중단하고, 사람이 새 기기 화면의 지문과 대조한다(서버 공개키 바꿔치기 방지, 승인 측 `verifyDeviceEnrollmentCode`와 같은 방식)
- 응답 헤더: `Cache-Control: no-store`

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  challenge: {
    dataKeyId: string(uuid);
    alg: string;
    enc: string;
    wrappedDek: string;
    envelope: string;
  };
  newDevice: {
    id: string(uuid);
    alg: string;
    publicKey: string; // base64url
    fingerprint: string; // 공개키 SHA-256 hex 64자
    platform: string;
    label: string | null;
  };
  items: {
    dataKeyId: string(uuid);
    tenantId: string(uuid);
    wrap: {
      alg: string;
      enc: string;
      wrappedDek: string;
    };
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`
- 이 경로: 404 `not_found`

### `reportUnopenableDataKey`

`POST /v1/devices/enrollments/witness` — 이 기기(증인)도 그 DEK를 자기 래핑본으로 열 수 없다고 알린다(D-055). 그 등록 안에서만 유효한 표식이 남고, 승인 기기가 `skipUnrecoverableDataKey`를 다시 부르면 통과한다(모든 기기가 쓰레기 래핑본을 가진 경우의 교착 해소). 다른 등록에서는 효력이 없다. 같은 요청을 다시 보내면 `recorded: false`다.

- 인증: 액세스 토큰 + 세션 기기(`dev`) + 최근 5분 MFA. 조직 선택(tid)은 필요 없음
- `proof`는 `getEnrollmentWitness` challenge를 이 기기 개인키로 연 32바이트(base64url). 틀리면 403 `witness_proof_invalid`(폐기 소지 증명의 `device_proof_invalid`와 코드를 나눈다, D-055 재검토 Ib)
- 감사 `device_rewrap_skip` outcome `witness`(새로 남긴 경우만)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  enrollmentId: string(uuid);
  dataKeyId: string(uuid);
  proof: string; // base64url 43자
}
```

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  dataKeyId: string(uuid);
  recorded: boolean; // 새로 남겼으면 true
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`, 403 `witness_proof_invalid`
- 이 경로: 404 `not_found`, 409 `enroll_state`, 409 `no_active_keys`, 409 `witness_not_allowed`, 409 `bad_data_key`(승인 기기가 이 등록에서 알리지 않은 DEK)

### `submitWitnessRewrap`

`POST /v1/devices/enrollments/witness/rewrap` — 증인 재래핑(D053-M3a, 0026). 이 기기(증인)가 자기 래핑본으로 열 수 있는 DEK를 새 기기 공개키로 다시 래핑해 낸다. 교차 쓰레기 래핑본 교착(k1은 승인 기기만, k2는 증인만 열 수 있음)을 푸는 경로다. 낸 래핑본은 승인 기기가 낸 것과 같은 정상 래핑본이라 진행·누락·활성화가 그대로 '옮긴 키'로 센다. 그 뒤 승인 기기가 그 DEK를 `skipUnrecoverableDataKey`로 다시 보내면 409 `already_rewrapped`(옮겨짐)다.

- 인증: 액세스 토큰 + 세션 기기(`dev` = 증인, 없으면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- `proof`는 `reportUnopenableDataKey`와 같은 증인 c(`getEnrollmentWitness` challenge를 이 기기 개인키로 연 32바이트). 틀리거나 다른 등록·다른 기기의 c, 승인 c·폐기 c면 403 `witness_proof_invalid`
- `fingerprint`는 증인 브라우저가 `newDevice.publicKey`로 다시 계산하고 사람이 새 기기 화면과 대조한 지문(64자 hex). 새 기기 지문과 다르면 409 `fingerprint_mismatch`(키 바꿔치기 신호, 아무것도 넣지 않음)
- DB(DEFINER `app.device_enroll_witness_rewrap`)가 강제한다: 본인의 재래핑 중 등록, 세대 active(잠금 순서 세대 → 등록), 증인 = 승인 기기·새 기기가 아닌 본인 active 기기(아니면 409 `witness_not_allowed`), 대상 DEK = 본인 현재 세대 active DEK이고 승인 기기가 **이 등록에서** 열 수 없다고 알린 것, 증인 기기에 그 DEK 래핑본이 있음, 그 증인이 이 등록에서 '열 수 없음'을 알리지 않았고 이미 건너뛴 DEK가 아님(위반은 409 `bad_data_key`), 래핑 alg = 새 기기 alg. 새 기기 래핑본이 이미 있으면 바꾸지 않고 `skipped`로 센다(재시도·재개 멱등)
- 한 요청은 한 트랜잭션이다(하나라도 거부되면 아무것도 넣지 않는다). 대상 기기는 등록 행에서 정한다(본문으로 받지 않음)
- 감사 `device_witness_rewrap`(DB 기록, 플랫폼 체인): meta `{outcome: 'rewrapped', enrollment_id, data_key_id, witness_device_key_id}`, 새로 넣은 경우만. 지문 불일치(409 `fingerprint_mismatch`, 키 바꿔치기 신호)는 요청이 롤백되므로 별도 트랜잭션으로 meta `{outcome: 'fingerprint_mismatch'}`(대상 = 새 기기)를 남긴다(confirm과 같음)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  enrollmentId: string(uuid);
  proof: string; // base64url 43자
  fingerprint: string; // 64자 hex
  wraps: {
    dataKeyId: string(uuid);
    alg: string;
    enc: string; // base64url
    wrappedDek: string; // base64url
  }[]; // 1..500개
}
```

**응답**

- `200` (`application/json`)

```text
{
  enrollmentId: string(uuid);
  rewrapped: number; // 새로 넣은 수
  skipped: number; // 새 기기 래핑본이 이미 있어 바꾸지 않은 수
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`, 403 `witness_proof_invalid`
- 이 경로: 404 `not_found`, 409 `enroll_state`, 409 `no_active_keys`, 409 `witness_not_allowed`, 409 `fingerprint_mismatch`, 409 `bad_data_key`

### `activateDeviceEnrollment`

`POST /v1/devices/enrollments/{id}/activate` — 현재 키 세대의 active DEK 전부에 새 기기 래핑본(또는 복구 불가 표식, D-055)이 있을 때만 새 기기를 active로 바꾼다(DB가 세대 잠금으로 원자성 보장). 커밋 뒤 알림 메일(개인정보 없음).

- 인증: 액세스 토큰 + 세션 기기(`dev`, 없으면 403 `device_required`) + 최근 5분 MFA(없으면 403 `mfa_required`). 조직 선택(tid)은 필요 없음
- 승인 기기 = 액세스 토큰의 `dev`. 본문에 기기 id를 넣어도 무시한다(M1). 코드를 확인한 기기가 아니면 409 `enroll_state`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `x-approver-proof` | header | 재래핑 중이면 예 | `string`, base64url 43자. confirm의 `approverProof`와 같은 값(없거나 틀리면 403 `approver_proof_required`) |

**응답**

- `200` (`application/json`)

```text
{
  deviceId: string(uuid);
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `device_required`, 403 `mfa_required`, 403 `approver_proof_required`
- 이 경로: 404 `not_found`, 409 `rewrap_incomplete`, 409 `device_limit`, 409 `no_active_keys`, 409 `enroll_state`

### `getRevokeChallenge`

`POST /v1/devices/{id}/revoke/challenge` — active 기기 폐기용 소지 증명 challenge. 남는 다른 active 기기(세션 `dev`)의 공개키로 봉인한 c를 준다(T1-4 H1). 서버는 상태를 저장하지 않는다.

- 인증: 액세스 토큰 + 최근 5분 MFA(403 `mfa_required`) + 세션 기기(`dev`, 없거나 active가 아니면 403 `device_required`). 조직 선택(tid)은 필요 없음
- 대상이 세션 기기 자신이면 409 `self_revoke`(그 기기는 다른 기기에서 폐기하거나, 쓸 수 있는 기기가 없으면 분실 선언 경로)
- 값 c = HMAC-SHA256(`BZ_DEVICE_CODE_PEPPER`, `"bozone/device-revoke-pop/v1\0"` ‖ user_id ‖ `\0` ‖ 세션 id ‖ `\0` ‖ 대상 기기 id ‖ `\0` ‖ 세션 기기 id ‖ `\0` ‖ issuedAt(ms 정수 10진)), 32바이트. 세션·대상·증명 기기에 묶여 다른 세션·대상에 재사용할 수 없다. 유효 5분.
- 봉인은 승인 challenge와 같은 방식이고 문맥만 다르다: 래핑·봉투 문맥의 `tenantId` 자리 = **대상 기기 id**, 봉투 필드 유형 id **254**. 여는 법: `unwrapDek({alg, enc, wrappedDek}, {deviceKeyId: 세션 기기 id, keyPair}, {tenantId: 대상 기기 id, dataKeyId})` → `decryptField(dek, {tenantId: 대상 기기 id, fieldTypeId: 254}, envelope)` → base64url을 `revokeDevice`의 `proof`로.
- 응답 헤더: `Cache-Control: no-store`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)`. 폐기할 active 기기 |

**응답**

- `200` (`application/json`)

```text
{
  deviceId: string(uuid);
  issuedAt: integer; // 발급 시각(epoch ms). 폐기 본문에 그대로 보낸다
  expiresAt: string; // issuedAt + 5분
  challenge: {
    dataKeyId: string(uuid);
    alg: string;
    enc: string;
    wrappedDek: string;
    envelope: string;
  };
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`
- 인증·인가(추가): 403 `mfa_required`, 403 `device_required`
- 이 경로: 404 `device_not_found`(없음·남의 기기·active 아님), 409 `self_revoke`

### `revokeDevice`

`POST /v1/devices/{id}/revoke` — 내 기기(pending·active)를 폐기한다. 그 기기 앞 래핑본 삭제, 그 기기에 연결된 세션 폐기, 그 기기가 낀 열린 등록 취소는 DB가 한다. pending 기기 폐기는 등록 취소와 같다.

- 인증: 액세스 토큰(`Authorization: Bearer`) + 최근 5분 MFA(403 `mfa_required`, pending 기기 포함 — T1-4 L2)
- **active 기기 폐기**(T1-4 H1): 비밀번호+TOTP만으로 쓸 수 있는 기기를 지워 민감정보를 유예 없이 잃게 만드는 것을 막는다.
  - 남는 다른 active 기기(세션 `dev`)의 소지 증명 `proof`·`issuedAt`(`getRevokeChallenge`)이 필요하다. 없으면(기기 없는 세션 포함) 403 `device_proof_required`, 틀리거나 5분이 지났거나 세션 기기가 active가 아니면 403 `device_proof_invalid`. 서버는 다시 계산해 상수시간 비교한다.
  - 대상이 세션 기기 자신이면 409 `self_revoke`.
  - 같은 트랜잭션에서 세션이 살아 있는지 다시 확인한다(폐기·만료된 세션이면 401 `unauthorized` — 비밀번호 재설정 뒤 남은 무상태 access 토큰 차단).
  - 커밋 뒤 본인에게 알림 메일(개인정보 없음, 실패해도 폐기는 유지·warn).
- 마지막 active 기기는 폐기할 수 없다(409 `last_device`). 기기를 모두 잃었거나 쓸 수 있는 기기가 없으면 분실 선언 경로를 쓴다
- 같은 사용자의 폐기 요청은 사용자 단위 advisory 잠금으로 줄을 세운다(동시 폐기 두 건이 함께 마지막 검사를 통과하지 않게)
- 검사 순서: 대상(404) → 최근 MFA(403) → (active) 마지막 기기(409) → 증명 유무(403) → 자기 폐기(409) → 증명 대조(403) → 세션 생존(401)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  reason?: "user_revoked" | "lost" | "storage_cleared"; // 기본 user_revoked
  proof?: string; // active 기기 폐기에 필수. getRevokeChallenge challenge를 연 32바이트, base64url 43자
  issuedAt?: integer; // active 기기 폐기에 필수. getRevokeChallenge 응답 값 그대로
}
```

**응답**

- `200` (`application/json`)

```text
{
  deviceId: string(uuid);
  status: "revoked";
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`(세션 폐기·만료 포함)
- 인증·인가(추가): 403 `mfa_required`, 403 `device_proof_required`, 403 `device_proof_invalid`
- 이 경로: 404 `device_not_found`(없음·남의 기기·이미 폐기), 409 `last_device`, 409 `self_revoke`

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
| 2026-11-22 | 기기 추가(등록·코드 대조·지문 확인·재래핑·활성화)와 폐기 8개 operation 추가(D-053 T1-1) |
| 2026-11-22 | `registerFirstDevice`: 키 세대가 모두 파기된 뒤 다음 세대로 재시작 허용(D-053 T1-2), 재시작은 최근 TOTP·알림 메일·감사(반박 검토 H1) |
| 2026-11-22 | 반박 검토 반영: 승인 기기 소지 증명(`approverChallenge`·`approverProof`, 403 `approver_proof_invalid`), 재래핑 `skipped`, 폐기 직렬화 |
| 2026-11-24 | 증인 재래핑(D053-M3a, D-055 범위 재검토 M1): `submitWitnessRewrap` 추가, `getEnrollmentWitness` 응답에 `newDevice`(목록에서 새 기기 래핑본이 생긴 DEK 제외), 증인 증명 불일치 코드 `device_proof_invalid` → `witness_proof_invalid`(재검토 Ib). 반박 검토 L2: 지문 불일치 별도 트랜잭션 감사 |
| 2026-11-23 | T1-4 반박 검토 반영: active 기기 폐기에 남는 기기의 소지 증명(`getRevokeChallenge`, `proof`·`issuedAt`, 403 `device_proof_required`·`device_proof_invalid`, 409 `self_revoke`)과 세션 생존 확인(401), 모든 폐기에 최근 MFA, confirm 뒤 단계의 `x-approver-proof`(403 `approver_proof_required`)와 재봉인 `getEnrollmentChallenge`, 활성화·폐기 알림 메일 |
