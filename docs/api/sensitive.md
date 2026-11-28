# sensitive — 민감 경로(암호문)

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

**서버 암호화 경로(D-060, SE-06)**: `putCustomerSensitive`의 `rrn`·`medicalNote`, 청구 `values`의 민감 필드는 평문으로 받아 api가 테넌트 DEK로 암호화해 저장한다. 읽기는 `getCustomerSensitiveView`·`getClaimSensitiveView`로 기본 마스킹, `view=full`은 K7 게이트(담당 설계사 본인 + 세션 기기 + TOTP 5분) 뒤 전체값이고 매번 `sensitive_full_view` 감사(값 없음)가 남는다.

**옛 브라우저 경로(전환기, SE-17·SE-20에서 제거)**: 봉투(`*Enc`, `envelope`)는 클라이언트가 만든 암호문의 base64url 문자열이며 서버는 헤더(형식·알고리즘·필드 종류·DEK id)만 검사한다. 한 요청에 두 경로를 섞으면 400 `mixed_encryption`. 이 문서의 예시 값은 모두 가짜다.

| operationId | 메서드·경로 |
|---|---|
| `putCustomerSensitive` | `PUT /v1/customers/{id}/sensitive` |
| `getCustomerSensitive` | `GET /v1/customers/{id}/sensitive` |
| `listCustomerAccounts` | `GET /v1/customers/{id}/accounts` |
| `addCustomerAccount` | `POST /v1/customers/{id}/accounts` |
| `deleteCustomerAccount` | `DELETE /v1/customers/{id}/accounts/{accountId}` |
| `getCustomerAccountSensitive` | `GET /v1/customers/{id}/accounts/{accountId}/sensitive` |
| `getCustomerSensitiveView` | `GET /v1/customers/{id}/sensitive-view` |
| `getClaimSensitiveView` | `GET /v1/claims/{id}/sensitive-view` |
| `getClaimSensitiveValues` | `GET /v1/claims/{id}/sensitive-values` |
| `getFileKey` | `GET /v1/files/{id}/key` |
| `getSignatureStroke` | `GET /v1/claims/{id}/signatures/{signatureId}/stroke` |
| `registerClaimDocuments` | `POST /v1/claims/{id}/documents` |
| `claimDocumentReady` | `POST /v1/claims/{id}/document-ready` |

### `putCustomerSensitive`

`PUT /v1/customers/{id}/sensitive` — 고객 민감 필드(주민번호·병력 메모) 쓰기. 서버 경로는 평문 `rrn`·`medicalNote`(api 암호화), 옛 경로는 클라이언트 암호문 봉투와 DEK 래핑본. 섞으면 400 `mixed_encryption`, 주민번호 날짜가 틀리면 400 `invalid_rrn`. `null`=지움, 생략=유지.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  version: integer(>0);
  rrn?: string(pattern ^\d{6}-?\d{7}$) | null;   /* 서버 경로: 평문, api 가 암호화하고 앞6·뒤1도 맞춘다 */
  medicalNote?: string(4000자 이하) | null;       /* 서버 경로: 평문 */
  dataKey?: {   /* 아래 셋은 옛 브라우저 경로(deprecated) */
    id: string(uuid);
    generation: integer(>0);
    wraps: {
      deviceKeyId: string(uuid);
      alg: string;
      enc: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$);
      wrappedDek: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$);
    }[]  /* 1..10개 */;
  };
  rrnEnc?: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$) | null;
  medicalNoteEnc?: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$) | null;
}
```

**요청 예시**(암호문·키 값은 모두 가짜)

```json
{
  "version": 3,
  "dataKey": {
    "id": "00000000-0000-4000-8000-000000000001",
    "generation": 1,
    "wraps": [
      { "deviceKeyId": "00000000-0000-4000-8000-0000000000d1", "alg": "ECDH-P256-HKDF-A256GCM(예시)", "enc": "FAKE_ENC_BASE64URL", "wrappedDek": "FAKE_WRAPPED_DEK_BASE64URL" }
    ]
  },
  "rrnEnc": "FAKE_ENVELOPE_BASE64URL",
  "medicalNoteEnc": null
}
```

**응답**

- `200` (`application/json`)

```text
{
  id: string(uuid);
  version: integer;
  hasRrn: boolean;
  hasMedicalNote: boolean;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `nothing_to_write`, 404 `not_found`

### `getCustomerSensitiveView`

`GET /v1/customers/{id}/sensitive-view` — 고객 민감 필드 보기(서버 경로). 기본(`view=masked`)은 주민번호 `앞6-뒤1******`, 진료 메모 `null`. `view=full`은 전체값(주민번호 13자리·진료 메모)이며 매번 `sensitive_full_view` 감사. 응답 `cache-control: no-store`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.read`. `view=full`은 `customer.sensitive.read` 역할 + 고객 담당 설계사 본인 + 세션 active·기기 + TOTP 5분(K7)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `view` | query | 아니오 | `"masked" \| "full"`, 기본 `masked` |

**응답**

- `200` (`application/json`)

```text
{
  view: "masked" | "full";
  rrn: string | null;
  medicalNote: string | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`·`decrypt_failed`, 503 `kek_unavailable`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`(권한 판정)
- 이 경로(`view=full`): 403 `full_view_forbidden`·`device_required`·`mfa_stale`, 404 `not_found`, 409 `legacy_ciphertext`

### `getClaimSensitiveView`

`GET /v1/claims/{id}/sensitive-view` — 청구 민감 템플릿 값 보기(서버 경로). 기본은 마스킹 값(숫자 8자리 이상은 끝 4자리만, 그 밖은 `***`), `view=full`은 전체값 + `sensitive_full_view` 감사. 암호문은 소유 설계사 본인 것만 읽혀 다른 사람의 마스킹 보기는 `values: null`. `valuesSha256` = 지금 암호문 sha256(서명 commitment 대조용, 0023). 응답 `cache-control: no-store`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`. `view=full`은 `getCustomerSensitiveView`와 같은 K7 조건(청구 소유 설계사 본인)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `view` | query | 아니오 | `"masked" \| "full"`, 기본 `masked` |

**응답**

- `200` (`application/json`)

```text
{
  view: "masked" | "full";
  values: Record<string, unknown> | null;
  valuesSha256: string | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`·`decrypt_failed`, 503 `kek_unavailable`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`(권한 판정)
- 이 경로(`view=full`): 403 `full_view_forbidden`·`device_required`·`mfa_stale`, 404 `not_found`, 409 `legacy_ciphertext`

### `getCustomerSensitive`

`GET /v1/customers/{id}/sensitive` — 고객 민감 필드 암호문과 요청 기기 앞 래핑본을 받는다. 소유 planner 본인 + 세션 기기(`dev`) + 최근 5분 MFA 필요.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.sensitive.read`(MFA 신선) + 세션 기기(`dev`)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  rrnEnc: string | null;
  medicalNoteEnc: string | null;
  wraps: {
    dataKeyId: string(uuid);
    alg: string;
    enc: string;
    wrappedDek: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `device_required`, 403 `mfa_required`, 404 `not_found`

### `getClaimSensitiveValues`

`GET /v1/claims/{id}/sensitive-values` — 청구 민감 템플릿 값(`sensitive: true` 필드 묶음) 암호문과 요청 기기 앞 래핑본(D-053 T2-1). 청구 소유 planner 본인 + 세션 기기(`dev`) + 최근 5분 MFA 필요. 응답에 `Cache-Control: no-store`. 감사 `sensitive_fetch`(entity `claim`) 1행.

클라이언트는 래핑본으로 DEK를 풀고 `valuesEnc`를 항목 종류 `claim_values`(5)로 복호화한다. 평문은 템플릿 민감 필드 key → 값의 JSON 객체(UTF-8)다. 쓰기는 `createClaim`·`updateClaim`의 `valuesEnc`·`dataKey`(claims.md).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read` + 최근 MFA(5분) + 세션 기기(`dev`)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`). 민감 값이 없으면 `valuesEnc: null, wraps: []`. `signatures`는 살아 있는(무효 표시 없는) 서명의 commitment(서명 시점 `values_enc` 암호문 sha256 hex, 값이 없었으면 null, 0023)다. 클라이언트는 받은 `valuesEnc`의 sha256과 대조해 `registerClaimDocuments`의 `commitmentVerified`를 정한다(D-053 T2-4, 비대면 청구 문서는 일치 필수)

```text
{
  valuesEnc: string | null;
  wraps: {
    dataKeyId: string(uuid);
    alg: string;
    enc: string;
    wrappedDek: string;
  }[];
  signatures: {
    id: string(uuid);
    commitmentSha256: string | null;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `device_required`, 403 `mfa_required`, 404 `not_found`(없음·삭제됨·소유자가 아님 — 같은 조직 owner·다른 planner·대리 작성 assistant도 404)

### `getFileKey`

`GET /v1/files/{id}/key` — 파일 복호화 키(요청 기기 앞 래핑본). 파일 소유 planner 본인 + 세션 기기 + 최근 5분 MFA.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: 역할 권한 없음. 파일 소유 planner 본인 + 세션 기기 + MFA 신선

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  dataKeyId: string(uuid);
  alg: string;
  enc: string;
  wrappedDek: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `device_required`, 403 `mfa_required`, 404 `not_found`

### `getSignatureStroke`

`GET /v1/claims/{id}/signatures/{signatureId}/stroke` — 대면 서명 획(증빙) 암호문과 요청 기기 앞 래핑본. 소유 planner 본인 + 세션 기기 + 최근 5분 MFA.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: 역할 권한 없음. 소유 planner 본인 + 세션 기기 + MFA 신선

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `signatureId` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  strokeEnc: string;
  dataKeyId: string(uuid);
  alg: string;
  enc: string;
  wrappedDek: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `device_required`, 403 `mfa_required`, 404 `not_found`

### `registerClaimDocuments`

`POST /v1/claims/{id}/documents` — 청구 보험사별 문서 행과 파일을 등록한다(문서 본문은 `uploadFileContent`로 올린다). 소유 planner 본인 + 세션 기기 + 최근 5분 MFA.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write` + 세션 기기(`dev`) + MFA 신선

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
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
  documents: {
    targetSeq: integer(1..3);
    kind: "fax_bundle" | "claim_form" | "consent" | "delegation";
    cipherBytes: integer(49..20971520);
    sizeBytes: integer(1..20971520);
    sha256Cipher: string(pattern ^[0-9a-f]{64}$);
    pdfSha256: string(pattern ^[0-9a-f]{64}$);
    pageCount: integer(1..200);
    commitmentVerified?: boolean;
  }[]  /* 1..12개 */;
  expectedVersion?: integer(>0);
}
```

`expectedVersion`(D-053 T2-4): 브라우저가 문서를 조립할 때 읽은 청구 version. 있으면 지금 version과 같아야 한다(다르면 409 `version_conflict`, DEK·문서 행을 넣지 않음). 생략하면 대조하지 않는다(기존 호출 호환).

**응답**

- `201` (`application/json`)

```text
{
  items: {
    documentId: string(uuid);
    fileId: string(uuid);
    targetSeq: integer;
    uploadPath: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `bad_target`, 403 `device_required`, 403 `mfa_required`, 404 `not_found`, 409 `version_conflict`

### `claimDocumentReady`

`POST /v1/claims/{id}/document-ready` — 모든 문서 본문이 올라갔는지 확인하고 청구를 document_ready로 전이한다. 소유 planner 본인 + 세션 기기 + 최근 5분 MFA.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write` + 세션 기기(`dev`) + MFA 신선

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 아니요)

```text
{
  expectedVersion?: integer(>0);
} | null
```

`expectedVersion`(D-053 T2-4): 있으면 지금 청구 version과 같아야 한다(다르면 409 `version_conflict`, 상태 그대로). 청구 행을 잠근 채 대조·전이한다.

**응답**

- `200` (`application/json`)

```text
{
  status: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `device_required`, 403 `mfa_required`, 404 `not_found`, 409 `documents_missing`, 409 `documents_not_uploaded`, 409 `illegal_transition`, 409 `version_conflict`

## 모듈 공통 오류

이 모듈의 여러 경로에서 DB 규칙·정책 위반이 아래 코드로 변환될 수 있다(경로별 목록에 없어도 발생 가능).

| 상태 | code | 의미 |
|---|---|---|
| 400 | `invalid` | 제약 위반(DB) |
| 403 | `forbidden` | DB 정책 거부 |
| 409 | `rule_violation` | 청구·문서 규칙 위반(서명 전 문서 등록 등) |
| 409 | `wraps_incomplete` | 소유 planner의 모든 기기에 DEK를 래핑해야 함 |
| 409 | `bad_data_key` | DEK가 소유자의 현재 키가 아님 |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
| 2026-11-23 | `getClaimSensitiveValues` 응답에 `signatures`(살아 있는 서명 commitment) 추가 — 브라우저 청구 PDF 조립의 commitment 대조(D-053 T2-4) |
| 2026-11-23 | `registerClaimDocuments`·`claimDocumentReady`에 선택 `expectedVersion`(청구 version 대조, 불일치 409 `version_conflict`) — D-053 T2-4 검토 M1 |

## 고객 계좌(2026-11-28)

은행 이름(`bankName`)·별칭(`label`)만 평문, 계좌번호·예금주는 봉투 `accountEnc`(필드 종류 `bank_account`, 평문 JSON `{ number, holderName }`). 조직 플래그 `customer_account_storage`(0037부터 기본 켜짐)가 꺼지면 추가는 400 `account_storage_disabled`.

### `listCustomerAccounts`

`GET /v1/customers/{id}/accounts` — 권한 `customer.read`. 응답 `200 { items: { id: string(uuid); bankName: string; label: string | null; createdAt: string }[] }`.

### `addCustomerAccount`

`POST /v1/customers/{id}/accounts` — 권한 `customer.write`. 본문 `{ bankName: string(1–20); label?: string(≤30) | null; dataKey: DataKeyBundle; accountEnc: string }`(DEK는 고객 담당 설계사의 active 기기 전부에 래핑). 응답 `201` 목록 항목과 같은 형식.

- 이 경로: 400 `bad_envelope`·`account_storage_disabled`, 404 `not_found`, 409(남의 DEK)

### `deleteCustomerAccount`

`DELETE /v1/customers/{id}/accounts/{accountId}` — 권한 `customer.write`. 소프트 삭제, 응답 `204`. 없으면 404 `not_found`.

### `getCustomerAccountSensitive`

`GET /v1/customers/{id}/accounts/{accountId}/sensitive` — `getCustomerSensitive`와 같은 문지기(권한 `customer.sensitive.read` + 세션 기기 + 최근 5분 MFA, 담당 설계사 본인만). 응답 `200 { accountEnc: string; wraps: { dataKeyId; alg; enc; wrappedDek }[] }`, 감사 `sensitive_fetch`.

- 이 경로: 403 `device_required`·`mfa_required`, 404 `not_found`
