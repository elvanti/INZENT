# claims — 청구·첨부·대면 서명

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

`claims` 태그에는 첨부(`attachments`)·대면 서명(`signatures`) 경로도 포함된다. 청구 문서 생성·준비는 sensitive 모듈이다.

| operationId | 메서드·경로 |
|---|---|
| `listClaims` | `GET /v1/claims` |
| `createClaim` | `POST /v1/claims` |
| `getClaim` | `GET /v1/claims/{id}` |
| `updateClaim` | `PATCH /v1/claims/{id}` |
| `deleteClaim` | `DELETE /v1/claims/{id}` |
| `setClaimNotes` | `PUT /v1/claims/{id}/notes` |
| `listClaimParties` | `GET /v1/claims/{id}/parties` |
| `prefillClaimParties` | `GET /v1/claims/{id}/party-prefill` |
| `setClaimParties` | `PUT /v1/claims/{id}/parties` |
| `setClaimTargets` | `PUT /v1/claims/{id}/targets` |
| `transitionClaim` | `POST /v1/claims/{id}/status` |
| `reclaimClaim` | `POST /v1/claims/{id}/reclaim` |
| `listAttachments` | `GET /v1/claims/{id}/attachments` |
| `addAttachment` | `POST /v1/claims/{id}/attachments` |
| `reorderAttachments` | `PUT /v1/claims/{id}/attachments/order` |
| `removeAttachment` | `DELETE /v1/claims/{id}/attachments/{attachmentId}` |
| `listSignatures` | `GET /v1/claims/{id}/signatures` |
| `addInPersonSignature` | `POST /v1/claims/{id}/signatures` |

### `listClaims`

`GET /v1/claims` — 청구 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `tab` | query | 아니오 | `"all" | "drafting" | "untact" | "failed" | "completed"` |
| `customerId` | query | 아니오 | `string(uuid)` |
| `limit` | query | 아니오 | `integer(1..100, 기본 50)` |
| `offset` | query | 아니오 | `integer(0.., 기본 0)` |

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    claimNo: integer;
    line: "non_life" | "life" | "pet" | "liability";
    status: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
    tab: string | null;
    insuredName: string;
    insuredCustomerId: string(uuid) | null;
    ownerUserId: string(uuid);
    targetCount: integer;
    updatedAt: string;
  }[];
  total: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `createClaim`

`POST /v1/claims` — 청구 작성(draft). 템플릿 민감 항목(`sensitive: true`)은 평문 `values`로 받지 않고, 클라이언트가 DEK로 암호화한 봉투 `valuesEnc`(항목 종류 `claim_values`, 평문 = 민감 필드 key → 값 JSON)와 새 DEK 래핑본 `dataKey`로 같은 요청에 받는다(D-053 T2-1). 서버는 봉투 헤더만 검사하고 DEK 소유자(= 청구 소유 planner)·테넌트·분실 유예는 DB가 강제한다. 읽기는 sensitive.md `getClaimSensitiveValues`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`

**요청 본문** (`application/json`, 필수: 예)

```text
{
  signMode: "in_person" | "untact";
  insuredCustomerId?: string(uuid) | null;
  insuredName: string(1..100자);
  accidentType?: "disease" | "injury" | "traffic" | null;
  accidentDate?: string(pattern ^\d{4}-\d{2}-\d{2}$) | null;
  insuredIsMinor?: boolean;
  values?: Record<string, any>;
  valuesEnc?: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$) | null;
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
  line: "non_life" | "life" | "pet" | "liability";
  ownerUserId?: string(uuid);
}
```

**응답**

- `201` (`application/json`)

```text
{
  id: string(uuid);
  claimNo: integer;
  line: "non_life" | "life" | "pet" | "liability";
  status: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string(uuid) | null;
  ownerUserId: string(uuid);
  targetCount: integer;
  updatedAt: string;
  templateId: string(uuid);
  templateVersion: integer;
  signMode: "in_person" | "untact";
  source: string;
  reclaimOfId: string(uuid) | null;
  accidentType: "disease" | "injury" | "traffic" | null;
  accidentDate: string | null;
  values: Record<string, any>;
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: integer | null;
  paidAt: string | null;
  version: integer;
  targets: {
    seq: integer;
    insurerId: integer;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `getClaim`

`GET /v1/claims/{id}` — 청구 1건 조회.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  id: string(uuid);
  claimNo: integer;
  line: "non_life" | "life" | "pet" | "liability";
  status: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string(uuid) | null;
  ownerUserId: string(uuid);
  targetCount: integer;
  updatedAt: string;
  templateId: string(uuid);
  templateVersion: integer;
  signMode: "in_person" | "untact";
  source: string;
  reclaimOfId: string(uuid) | null;
  accidentType: "disease" | "injury" | "traffic" | null;
  accidentDate: string | null;
  values: Record<string, any>;
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: integer | null;
  paidAt: string | null;
  version: integer;
  targets: {
    seq: integer;
    insurerId: integer;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `updateClaim`

`PATCH /v1/claims/{id}` — 청구 수정. draft 상태에서만, `version` 낙관적 잠금. `valuesEnc`: 생략 = 민감 값 유지, `null` = 지움, 봉투 = 교체. 민감 값이 바뀌면 그 청구의 살아 있는 서명 중 commitment(서명 당시 `valuesEnc` 암호문의 sha256)가 맞지 않는 것을 DB가 무효 표시한다(재서명 필요, 0023).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  signMode: "in_person" | "untact";
  insuredCustomerId?: string(uuid) | null;
  insuredName: string(1..100자);
  accidentType?: "disease" | "injury" | "traffic" | null;
  accidentDate?: string(pattern ^\d{4}-\d{2}-\d{2}$) | null;
  insuredIsMinor?: boolean;
  values?: Record<string, any>;
  valuesEnc?: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$) | null;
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
  version: integer(>0);
  revertToDraft?: boolean;
  memo?: string(4000자 이하) | null;
}
```

**응답**

- `200` (`application/json`)

```text
{
  id: string(uuid);
  claimNo: integer;
  line: "non_life" | "life" | "pet" | "liability";
  status: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string(uuid) | null;
  ownerUserId: string(uuid);
  targetCount: integer;
  updatedAt: string;
  templateId: string(uuid);
  templateVersion: integer;
  signMode: "in_person" | "untact";
  source: string;
  reclaimOfId: string(uuid) | null;
  accidentType: "disease" | "injury" | "traffic" | null;
  accidentDate: string | null;
  values: Record<string, any>;
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: integer | null;
  paidAt: string | null;
  version: integer;
  targets: {
    seq: integer;
    insurerId: integer;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
  }[];
  effects: {
    invalidatedSignatures: integer; // 이 저장으로 무효가 된 서명 수
    revokedLinks: integer; // 이 저장으로 회수된 서명 링크 수
  };
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `deleteClaim`

`DELETE /v1/claims/{id}` — 청구 삭제. 전송 중이면 거부. 열린 서명 링크(pending·opened)는 같은 트랜잭션에서 회수한다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.delete`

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
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `setClaimNotes`

`PUT /v1/claims/{id}/notes` — 청구 메모·지급액·지급일(FN-064). 서명이 덮는 내용이 아니라 서명은 그대로다. 메모는 상태와 관계없이, 지급액·지급일은 `sent`·`partially_failed`에서만. 생략=유지, `null`=지움(메모는 빈 문자열). 응답은 `getClaim`과 같다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`(담당자 쓰기 범위)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  version: integer;
  memo?: string(4000자 이하);
  paidAmountKrw?: integer(0 이상) | null;
  paidAt?: string(YYYY-MM-DD, 1900~2099년) | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`(권한 판정)
- 이 경로: 400 `nothing_to_write`·`invalid_notes`, 404 `not_found`, 409 `version_conflict`·`paid_before_sent`

### `listClaimParties`

`GET /v1/claims/{id}/parties` — 청구 당사자(FN-043). 양식의 역할·필수 여부와 저장된 값. 주민번호는 담지 않는다. `Cache-Control: no-store`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  roles: {
    role: PartyRole;   // "insured" | "guardian_father" | "guardian_mother" | "contractor" | "beneficiary" | "reward_recipient" | "claimant" | "account_holder" | "vet"
    label: string;
    required: boolean;
    sameAs: PartyRole[];
  }[];
  items: {
    role: PartyRole;
    sameAsRole: PartyRole | null;
    customerId: string(uuid) | null;
    name: string | null;
    phone: string | null;
    relationCode: string | null;
    jobText: string | null;
    workplace: string | null;
    address: string | null;
  }[];
  revision: string;
  editable: boolean;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`(권한 판정)
- 이 경로: 404 `not_found`

### `prefillClaimParties`

`GET /v1/claims/{id}/party-prefill` — 피보험자 고객과 관계에서 만든 자동 채움 초안. 저장하지 않는다. `Cache-Control: no-store`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  items: {
    role: PartyRole;
    sameAsRole: PartyRole | null;
    customerId: string(uuid) | null;
    name: string | null;
    phone: string | null;
    relationCode: string | null;
    jobText: string | null;
    workplace: string | null;
    address: string | null;
  }[];
  notices: {
    role: PartyRole;
    code: string;
    message: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`(권한 판정)
- 이 경로: 404 `not_found`, 409 `no_insured_customer`

### `setClaimParties`

`PUT /v1/claims/{id}/parties` — 당사자 전체 교체(draft만). 바뀐 행만 쓴다: 같은 내용이면 서명이 유지되고, 바뀌면 서명 무효·열린 링크 회수(0024). 고객을 고르면 주민번호 앞자리를 서버가 복사하고, 다른 사람이 되면 남지 않는다. `revision`은 조회 응답 값. `Cache-Control: no-store`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`(담당자 쓰기 범위)

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  revision: string(64자 이하);
  items: {
    role: PartyRole;
    sameAsRole?: PartyRole | null;                  // "동일"이면 다른 값은 모두 비운다(연쇄 동일 불가)
    customerId?: string(uuid) | null;                // 청구 담당자의 활성 고객
    name?: string(100자 이하) | null;                // "동일"이 아니면 필수
    phone?: string(30자 이하, 숫자 8~12자리) | null; // 허용 문자 [0-9\s\-()+.]
    relationCode?: string(20자 이하) | null;
    jobText?: string(100자 이하) | null;
    workplace?: string(100자 이하) | null;
    address?: string(300자 이하) | null;
  }[]  /* 9개 이하 */;
}
```

**응답**

- `200` (`application/json`)

```text
{
  roles: {
    role: PartyRole;
    label: string;
    required: boolean;
    sameAs: PartyRole[];
  }[];
  items: {
    role: PartyRole;
    sameAsRole: PartyRole | null;
    customerId: string(uuid) | null;
    name: string | null;
    phone: string | null;
    relationCode: string | null;
    jobText: string | null;
    workplace: string | null;
    address: string | null;
  }[];
  revision: string;
  editable: boolean;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`(권한 판정)
- 이 경로: 400 `invalid_party`, 404 `not_found`, 409 `version_conflict`·`claim_locked`

### `setClaimTargets`

`PUT /v1/claims/{id}/targets` — 청구 대상 보험사 목록을 통째로 설정한다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  targets: {
    insurerId: integer(>0);
    isGroupInsurance?: boolean;
  }[]  /* 1..3개 */;
}
```

**응답**

- `200` (`application/json`)

```text
{
  id: string(uuid);
  claimNo: integer;
  line: "non_life" | "life" | "pet" | "liability";
  status: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string(uuid) | null;
  ownerUserId: string(uuid);
  targetCount: integer;
  updatedAt: string;
  templateId: string(uuid);
  templateVersion: integer;
  signMode: "in_person" | "untact";
  source: string;
  reclaimOfId: string(uuid) | null;
  accidentType: "disease" | "injury" | "traffic" | null;
  accidentDate: string | null;
  values: Record<string, any>;
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: integer | null;
  paidAt: string | null;
  version: integer;
  targets: {
    seq: integer;
    insurerId: integer;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `duplicate_insurer`, 404 `not_found`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `transitionClaim`

`POST /v1/claims/{id}/status` — 청구 상태를 전이한다. `to`가 `sending`이면 `claim.send`(MFA 신선), 그 외는 `claim.write`.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `to`가 `sending`이면 `claim.send`(MFA 신선 필요), 그 외 `claim.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  to: "draft" | "awaiting_signature" | "signed" | "sending" | "canceled";
  version: integer(>0);
}
```

**응답**

- `200` (`application/json`)

```text
{
  id: string(uuid);
  claimNo: integer;
  line: "non_life" | "life" | "pet" | "liability";
  status: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string(uuid) | null;
  ownerUserId: string(uuid);
  targetCount: integer;
  updatedAt: string;
  templateId: string(uuid);
  templateVersion: integer;
  signMode: "in_person" | "untact";
  source: string;
  reclaimOfId: string(uuid) | null;
  accidentType: "disease" | "injury" | "traffic" | null;
  accidentDate: string | null;
  values: Record<string, any>;
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: integer | null;
  paidAt: string | null;
  version: integer;
  targets: {
    seq: integer;
    insurerId: integer;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `reclaimClaim`

`POST /v1/claims/{id}/reclaim` — 재청구(새 청구 생성).

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**응답**

- `201` (`application/json`)

```text
{
  id: string(uuid);
  claimNo: integer;
  line: "non_life" | "life" | "pet" | "liability";
  status: "draft" | "awaiting_signature" | "signed" | "document_ready" | "sending" | "sent" | "partially_failed" | "failed" | "canceled";
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string(uuid) | null;
  ownerUserId: string(uuid);
  targetCount: integer;
  updatedAt: string;
  templateId: string(uuid);
  templateVersion: integer;
  signMode: "in_person" | "untact";
  source: string;
  reclaimOfId: string(uuid) | null;
  accidentType: "disease" | "injury" | "traffic" | null;
  accidentDate: string | null;
  values: Record<string, any>;
  hasSensitiveValues: boolean;
  memo: string | null;
  paidAmountKrw: integer | null;
  paidAt: string | null;
  version: integer;
  targets: {
    seq: integer;
    insurerId: integer;
    insurerName: string;
    faxNumber: string | null;
    isGroupInsurance: boolean;
    status: string;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`, 409 `not_reclaimable`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `listAttachments`

`GET /v1/claims/{id}/attachments` — 청구 첨부 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`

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
    fileId: string(uuid);
    kind: "document" | "fax_memo" | "id_card";
    pageOrder: integer;
    imageMode: "original" | "scan";
    pageCount: integer;
    uploadedBy: string;
  }[];
  totalPages: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `addAttachment`

`POST /v1/claims/{id}/attachments` — 등록·업로드가 끝난 파일을 청구 첨부로 추가한다(합계 50장 한도). `replacesAttachmentId`를 주면 그 살아 있는 첨부를 지우고 같은 순서에 넣는다(바꾸기: 없으면 404, 보이지만 쓸 수 없으면 403, 새 파일 본문을 아직 올리지 않았으면 409 `documents_not_uploaded`, 새 파일이 이미 이 청구의 다른 살아 있는 첨부면 409 `already_attached` — 같은 바꾸기의 재전송은 현재 목록). 바꾼 첨부의 파일에 열린 재입력 표시(FN-057)가 있고, 새 파일이 표시 뒤 만든 다른 키로 암호화돼 있으며, 그 파일을 쓰는 다른 살아 있는 자리(진행 중 청구의 첨부·계약 증권)가 없으면 같은 트랜잭션에서 닫는다(감사 `reentry_resolved`, file_object, meta `slot`·`slot_id`·`new_file_id`). 삭제(`removeAttachment`)만으로는 닫히지 않는다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  fileId: string(uuid);
  kind?: "document" | "fax_memo" | "id_card";
  imageMode?: "original" | "scan";
  pageCount?: integer(1..50, 기본 1);
  replacesAttachmentId?: string(uuid);
}
```

**응답**

- `201` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    fileId: string(uuid);
    kind: "document" | "fax_memo" | "id_card";
    pageOrder: integer;
    imageMode: "original" | "scan";
    pageCount: integer;
    uploadedBy: string;
  }[];
  totalPages: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `bad_file`, 404 `not_found`, 409 `documents_not_uploaded`·`already_attached`(바꾸기)
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `reorderAttachments`

`PUT /v1/claims/{id}/attachments/order` — 첨부 순서를 바꾼다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  ids: string(uuid)[]  /* 1..50개 */;
}
```

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    fileId: string(uuid);
    kind: "document" | "fax_memo" | "id_card";
    pageOrder: integer;
    imageMode: "original" | "scan";
    pageCount: integer;
    uploadedBy: string;
  }[];
  totalPages: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `bad_order`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `removeAttachment`

`DELETE /v1/claims/{id}/attachments/{attachmentId}` — 첨부를 뺀다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |
| `attachmentId` | path | 예 | `string(uuid)` |

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: string(uuid);
    fileId: string(uuid);
    kind: "document" | "fax_memo" | "id_card";
    pageOrder: integer;
    imageMode: "original" | "scan";
    pageCount: integer;
    uploadedBy: string;
  }[];
  totalPages: integer;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 404 `not_found`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `listSignatures`

`GET /v1/claims/{id}/signatures` — 청구의 대면 서명 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`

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
    partyRole: "insured" | "guardian_father" | "guardian_mother" | "contractor" | "beneficiary" | "reward_recipient" | "claimant" | "account_holder" | "vet";
    signerName: string;
    method: string;
    imageFileId: string(uuid);
    signedAt: string;
    invalidatedAt: string | null;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

### `addInPersonSignature`

`POST /v1/claims/{id}/signatures` — 대면 서명(이미지·서명 획 봉투)을 추가한다.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.write`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `id` | path | 예 | `string(uuid)` |

**요청 본문** (`application/json`, 필수: 예)

```text
{
  partyRole: "insured" | "guardian_father" | "guardian_mother" | "contractor" | "beneficiary" | "reward_recipient" | "claimant" | "account_holder" | "vet";
  signerName: string(1..50자);
  imageFileId: string(uuid);
  previewSha256: string(pattern ^[0-9a-f]{64}$);
  consentDocumentIds?: string(uuid)[]  /* 10개 이하 */;
  strokeEnc?: string(200000자 이하, pattern ^[A-Za-z0-9_-]+$);
}
```

**응답**

- `201` (`application/json`)

```text
{
  id: string(uuid);
  partyRole: "insured" | "guardian_father" | "guardian_mother" | "contractor" | "beneficiary" | "reward_recipient" | "claimant" | "account_holder" | "vet";
  signerName: string;
  method: string;
  imageFileId: string(uuid);
  signedAt: string;
  invalidatedAt: string | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)
- 이 경로: 400 `bad_file`, 404 `not_found`
- 모듈 공통 오류(파일 끝 표: 409 `version_conflict`·`illegal_transition`·`claim_locked`·`documents_missing` 등)도 적용

## 모듈 공통 오류

이 모듈의 여러 경로에서 DB 규칙·정책 위반이 아래 코드로 변환될 수 있다(경로별 목록에 없어도 발생 가능).

| 상태 | code | 의미 |
|---|---|---|
| 400 | `invalid_values` | 양식 값 검증 실패 |
| 400 | `sensitive_values_not_supported` | 민감 항목 평문을 `values`로 보냄(`valuesEnc`로만) |
| 400 | `bad_envelope` | `valuesEnc` 봉투 헤더 오류(형식·항목 종류·함께 낸 `dataKey`와 다른 DEK) |
| 400 | `nothing_to_write` | `dataKey`만 있고 `valuesEnc`가 없음 |
| 409 | `bad_data_key` | `valuesEnc`의 DEK가 청구 소유 planner의 현재 키가 아님(남의·다른 조직 DEK, 남의 기기 래핑) |
| 409 | `wraps_incomplete` | 새 DEK를 소유 planner의 active 기기 전부에 래핑하지 않음 |
| 423 | `keys_loss_pending` | 소유자 키 분실 선언 유예 중(민감 값 쓰기 불가) |
| 400 | `template_unavailable` | 게시된 청구 양식 없음 |
| 400 | `claim_invalid` | 제약 위반(DB) |
| 403 | `forbidden` | 이 청구를 바꿀 권한 없음(DB 정책) |
| 409 | `claim_locked` | draft가 아니라 수정 불가 |
| 409 | `illegal_transition` | 허용되지 않는 상태 전이 |
| 409 | `documents_missing` | 모든 보험사 문서가 준비되지 않음 |
| 409 | `claim_sending` | 전송 중인 청구는 삭제 불가 |
| 409 | `claim_rule` | 그 밖의 청구 규칙 위반(DB 트리거) |
| 409 | `version_conflict` | `version` 불일치(낙관적 잠금) |
| 409 | `too_many_pages` | 첨부 합계 50장 초과 |
| 409 | `already_signed` | 이 역할의 서명이 이미 있음 |
| 400 | `bad_file` | 이 청구 담당자의 파일이 아님 |
| 400 | `invalid` | 값 제약 위반(DB) |

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
| 2026-11-23 | D-053 T2-1: `createClaim`·`updateClaim`에 `valuesEnc`·`dataKey`(민감 템플릿 값), 청구 응답에 `hasSensitiveValues`(저장된 민감 값 유무, 암호문 아님), 민감 값 변경 시 서명 무효·감사 `claim_sensitive_change`(0023) |
