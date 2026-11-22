# customers — 고객·고객 관계

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

`customers` 태그에는 고객 관계(`relations`) 경로도 포함된다. 민감 필드(주민번호·병력 메모)는 이 모듈이 아니라 sensitive 모듈로만 읽고 쓴다.

| operationId | 메서드·경로 |
|---|---|
| `listCustomers` | `GET /v1/customers` |
| `createCustomer` | `POST /v1/customers` |
| `getCustomer` | `GET /v1/customers/{id}` |
| `updateCustomer` | `PATCH /v1/customers/{id}` |
| `deleteCustomer` | `DELETE /v1/customers/{id}` |
| `listRelations` | `GET /v1/customers/{id}/relations` |
| `addRelation` | `POST /v1/customers/{id}/relations` |
| `removeRelation` | `DELETE /v1/customers/{id}/relations/{relatedId}` |

### `listCustomers`

`GET /v1/customers` — 고객 목록(비민감 필드).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `q` | query | 아니오 | `string(50자 이하)` |
| `sort` | query | 아니오 | `"name" | "recent"` |
| `limit` | query | 아니오 | `integer(1..100, 기본 50)` |
| `offset` | query | 아니오 | `integer(0..5000, 기본 0)` |

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    name: string;
    phone: string | null;
    birthDate: string | null;
    gender: "M" | "F" | null;
    rrnMasked: string;
    ownerUserId: string(uuid);
    updatedAt: string;
  }[];
  total: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `createCustomer`

`POST /v1/customers` — 고객 등록. 같은 이름·생년월일·성별·연락처의 고객이 있으면 409 `duplicate_candidates`와 후보 id를 돌려준다. 클라이언트는 폼을 열 때 만든 `id`를 보낸다(멱등 키, I-5): 같은 `id`로 다시 보내면 새로 만들지 않고 첫 고객을 201로 돌려주고, 다른 내용이면 409 `customer_id_conflict`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.write`

**요청 본문** (`application/json`, 필수: 예)

```text
{
  id?: string(uuid);
  fields: Record<string, any>;
  ownerUserId?: string(uuid);
  allowDuplicate?: boolean;
}
```

**응답**

- `201` (`application/json`)

```text
{
  id: string(uuid);
  ownerUserId: string(uuid);
  createdByUserId: string(uuid);
  customerType: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: "M" | "F" | null;
  rrnMasked: string;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  memo: string | null;
  createdVia: string;
  version: integer;
  updatedAt: string;
}
```

- `409` (`application/json`)

```text
{
  error: {
    code: "duplicate_candidates";
    message: string;
    requestId: string;
  };
  duplicateIds: string(uuid)[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `forbidden`

### `getCustomer`

`GET /v1/customers/{id}` — 고객 1건 조회(비민감 필드).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  id: string(uuid);
  ownerUserId: string(uuid);
  createdByUserId: string(uuid);
  customerType: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: "M" | "F" | null;
  rrnMasked: string;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  memo: string | null;
  createdVia: string;
  version: integer;
  updatedAt: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`

### `updateCustomer`

`PATCH /v1/customers/{id}` — 고객 수정. 낙관적 잠금(`version`).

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
  fields: Record<string, any>;
}
```

**응답**

- `200` (`application/json`)

```text
{
  id: string(uuid);
  ownerUserId: string(uuid);
  createdByUserId: string(uuid);
  customerType: string;
  name: string;
  phone: string | null;
  birthDate: string | null;
  gender: "M" | "F" | null;
  rrnMasked: string;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
  officeAddress: string | null;
  officeAddressDetail: string | null;
  isDriver: boolean | null;
  memo: string | null;
  createdVia: string;
  version: integer;
  updatedAt: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 403 `forbidden`, 404 `not_found`, 409 `version_conflict`

### `deleteCustomer`

`DELETE /v1/customers/{id}` — 고객 삭제(soft delete).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.delete`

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

### `listRelations`

`GET /v1/customers/{id}/relations` — 고객 간 관계 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  items: {
    relatedCustomerId: string(uuid);
    relatedName: string;
    relationCode: "본인" | "배우자" | "부" | "모" | "부모" | "자녀" | "형제자매" | "기타";
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

### `addRelation`

`POST /v1/customers/{id}/relations` — 고객 간 관계 추가.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  relatedCustomerId: string(uuid);
  relationCode: "본인" | "배우자" | "부" | "모" | "부모" | "자녀" | "형제자매" | "기타";
}
```

**응답**

- `201` (`application/json`)

```text
{
  relatedCustomerId: string(uuid);
  relatedName: string;
  relationCode: "본인" | "배우자" | "부" | "모" | "부모" | "자녀" | "형제자매" | "기타";
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 400 `relation_self`·`relation_self_code`·`relation_duplicate`·`relation_cross_tenant`, 404 `relation_missing_customer`(`not_found`가 아니다). 이미 관계가 있어도 409 `duplicate`가 아니라 400 `relation_duplicate`

### `removeRelation`

`DELETE /v1/customers/{id}/relations/{relatedId}` — 고객 간 관계 삭제.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `customer.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `relatedId` | path | 예 | `string(uuid)` |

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
| 400 | `invalid_customer` | 필드 검증 실패(메시지에 필드: 사유) |
| 403 | `forbidden` | DB 정책(42501)이 거부 |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
