# files — 암호문 파일

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

파일 본문은 브라우저가 DEK로 봉투 암호화한 바이트만 온다. 흐름은 `registerFile` → `uploadFileContent` 두 단계. `claim_document` 용도 파일 행은 `registerClaimDocuments`(sensitive)로만 등록한다.

| operationId | 메서드·경로 |
|---|---|
| `registerFile` | `POST /v1/files` |
| `uploadFileContent` | `PUT /v1/files/{id}/content` |
| `downloadFileContent` | `GET /v1/files/{id}/content` |

### `registerFile`

`POST /v1/files` — 암호문 파일을 등록한다(메타 + DEK 래핑본). 본문은 반환된 `uploadPath`로 올린다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`·`customer.write`·`policy.write` 중 하나

**요청 본문** (`application/json`, 필수: 예)

```text
{
  purpose: "claim_attachment" | "policy_certificate" | "consent_evidence" | "id_card" | "signature_image" | "excel_import" | "thumbnail";
  mime: string(100자 이하, pattern ^[a-z]+\/[a-z0-9.+-]+$);
  sizeBytes: integer(0..20971520);
  cipherBytes: integer(49..20971520);
  sha256Cipher: string(pattern ^[0-9a-f]{64}$);
  pageCount?: integer(1..50);
  ownerUserId?: string(uuid);
  dataKey?: {
    id: string(uuid);
    generation: integer(>0);
    wraps: {
      deviceKeyId: string(uuid);
      alg: string;
      enc: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$);
      wrappedDek: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$);
    }[]  /* 1..10개 */;
  };
  dataKeyId?: string(uuid);
}
```

**요청 예시**(암호문·키 값은 모두 가짜)

```json
{
  "purpose": "claim_attachment",
  "mime": "application/octet-stream",
  "sizeBytes": 1000,
  "cipherBytes": 1049,
  "sha256Cipher": "0000000000000000000000000000000000000000000000000000000000000000",
  "dataKey": {
    "id": "00000000-0000-4000-8000-000000000001",
    "generation": 1,
    "wraps": [
      { "deviceKeyId": "00000000-0000-4000-8000-0000000000d1", "alg": "ECDH-P256-HKDF-A256GCM(예시)", "enc": "FAKE_ENC_BASE64URL", "wrappedDek": "FAKE_WRAPPED_DEK_BASE64URL" }
    ]
  }
}
```

제약: `dataKey`와 `dataKeyId` 중 정확히 하나만 보낸다(둘 다 없거나 둘 다 있으면 `400 validation_failed`). `dataKey`는 새 DEK를 등록하며 래핑본을 함께 보내고, `dataKeyId`는 기존 DEK를 쓴다.

**응답**

- `201` (`application/json`)

```text
{
  fileId: string(uuid);
  uploadPath: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `forbidden`, 409 `bad_data_key`

### `uploadFileContent`

`PUT /v1/files/{id}/content` — 암호문 본문 업로드(`application/octet-stream`, 최대 20MiB). 등록한 크기·sha256과 봉투 헤더가 맞아야 한다. 같은 내용 재업로드는 멱등.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`·`customer.write`·`policy.write` 중 하나. `claim_document` 용도 파일은 문서를 만든 소유 planner 본인만

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/octet-stream`)

암호문 봉투 바이트 그대로(최대 20MiB = 20971520바이트).

**응답**

- `204` 본문 없음

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `bad_envelope`, 400 `content_mismatch`, 404 `not_found`, 415 `octet_stream_required`

### `downloadFileContent`

`GET /v1/files/{id}/content` — 암호문을 그대로 내려받는다(복호화 키는 `getFileKey`).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: 역할 권한 없음(파일이 보이는 구성원, DB 정책이 판정)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` 본문 없음

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`

## 모듈 공통 오류

이 모듈의 여러 경로에서 DB 규칙·정책 위반이 아래 코드로 변환될 수 있다(경로별 목록에 없어도 발생 가능).

| 상태 | code | 의미 |
|---|---|---|
| 409 | `wraps_incomplete` | 소유자의 모든 기기에 DEK를 래핑해야 함 |
| 409 | `bad_data_key` | DEK가 파일 소유자의 현재 키가 아님 |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
