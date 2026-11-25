# policies — 보험내역

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

| operationId | 메서드·경로 |
|---|---|
| `listPolicies` | `GET /v1/customers/{id}/policies` |
| `createPolicy` | `POST /v1/customers/{id}/policies` |
| `updatePolicy` | `PATCH /v1/policies/{id}` |
| `setPolicyCertificate` | `PUT /v1/policies/{id}/certificate` |
| `deletePolicy` | `DELETE /v1/policies/{id}` |

### `listPolicies`

`GET /v1/customers/{id}/policies` — 고객의 보험내역 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `policy.read`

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
    customerId: string(uuid);
    insurerId: integer | null;
    line: string | null;
    productName: string;
    policyNumber: string | null;
    contractorCustomerId: string(uuid) | null;
    contractorName: string | null;
    insuredCustomerId: string(uuid) | null;
    insuredName: string | null;
    premiumKrw: integer | null;
    contractDate: string | null;
    endTermCode: string | null;
    endTermText: string | null;
    paymentTermCode: string | null;
    paymentTermText: string | null;
    certificate: { fileId: string(uuid); mime: string } | null;
    version: integer;
    status: string;
    maturityDate: string | null;
    maturingSoon: boolean;
  }[];
  monthlyPremiumKrw: integer;
  unknownCount: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `createPolicy`

`POST /v1/customers/{id}/policies` — 보험내역 등록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `policy.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  insurerId?: integer(>0) | null;
  line?: string | null;
  productName: string;
  policyNumber?: string | null;
  contractorCustomerId?: string(uuid) | null;
  contractorName?: string | null;
  insuredCustomerId?: string(uuid) | null;
  insuredName?: string | null;
  premium?: string | number(기본 None) | null;
  contractDate?: string | null;
  endTermCode?: string | null;
  endTermText?: string | null;
  paymentTermCode?: string | null;
  paymentTermText?: string | null;
}
```

**응답**

- `201` (`application/json`)

```text
{
  id: string(uuid);
  customerId: string(uuid);
  insurerId: integer | null;
  line: string | null;
  productName: string;
  policyNumber: string | null;
  contractorCustomerId: string(uuid) | null;
  contractorName: string | null;
  insuredCustomerId: string(uuid) | null;
  insuredName: string | null;
  premiumKrw: integer | null;
  contractDate: string | null;
  endTermCode: string | null;
  endTermText: string | null;
  paymentTermCode: string | null;
  paymentTermText: string | null;
  certificate: { fileId: string(uuid); mime: string } | null;
  version: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `updatePolicy`

`PATCH /v1/policies/{id}` — 보험내역 수정(`version` 낙관적 잠금).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `policy.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  insurerId?: integer(>0) | null;
  line?: string | null;
  productName: string;
  policyNumber?: string | null;
  contractorCustomerId?: string(uuid) | null;
  contractorName?: string | null;
  insuredCustomerId?: string(uuid) | null;
  insuredName?: string | null;
  premium?: string | number(기본 None) | null;
  contractDate?: string | null;
  endTermCode?: string | null;
  endTermText?: string | null;
  paymentTermCode?: string | null;
  paymentTermText?: string | null;
  version: integer(>0);
}
```

**응답**

- `200` (`application/json`)

```text
{
  id: string(uuid);
  customerId: string(uuid);
  insurerId: integer | null;
  line: string | null;
  productName: string;
  policyNumber: string | null;
  contractorCustomerId: string(uuid) | null;
  contractorName: string | null;
  insuredCustomerId: string(uuid) | null;
  insuredName: string | null;
  premiumKrw: integer | null;
  contractDate: string | null;
  endTermCode: string | null;
  endTermText: string | null;
  paymentTermCode: string | null;
  paymentTermText: string | null;
  certificate: { fileId: string(uuid); mime: string } | null;
  version: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`

### `setPolicyCertificate`

`PUT /v1/policies/{id}/certificate` — 증권 파일 연결(FN-061), `fileId: null`이면 해제. 파일은 먼저 `registerFile`(purpose `policy_certificate`, 고객 담당자 소유)·`uploadFileContent`로 올린다. MIME은 JPG·PNG·PDF만. 이전 파일은 연결만 끊고 감사(`delete`, file_object, reason `certificate_detached`)를 남긴다. 이전 파일에 열린 재입력 표시(FN-057)가 있고, 새 파일이 표시 뒤 만든 다른 키로 암호화돼 있으며, 그 파일을 쓰는 다른 살아 있는 자리(다른 계약 증권·진행 중 청구의 첨부)가 없으면 같은 트랜잭션에서 닫는다(감사 `reentry_resolved`, meta `slot`·`slot_id`·`new_file_id`). 떼기(`null`)만으로는 닫히지 않는다. 응답은 `updatePolicy`와 같다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `policy.write`(담당자 쓰기 범위)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  version: integer;
  fileId: string(uuid) | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`(권한 판정)
- 이 경로: 404 `not_found`(계약, 또는 용도·담당자가 맞지 않는 파일), 409 `version_conflict`·`documents_not_uploaded`

### `deletePolicy`

`DELETE /v1/policies/{id}` — 보험내역 삭제.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `policy.write`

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
| 400 | `invalid_policy` | 필드 검증 실패 |
| 400 | `invalid` | 제약 위반(DB) |
| 403 | `forbidden` | DB 정책 거부 |
| 409 | `duplicate` | 이미 등록됨 |
| 409 | `version_conflict` | `version` 불일치 |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
