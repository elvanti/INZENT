# legal — 약관·처리방침·위탁 동의 버전

> 원천: back/api/openapi.json (FN-070 / TASK-083, S07)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

설계사(계정) 단위 동의다. 대상 문서는 `planner_terms`(서비스 이용약관)·`privacy_policy`(개인정보 처리방침)·`processing_entrustment`(개인정보 처리 위탁) 3종이고, 본문은 `data/legal/<type>/v<N>.json`을 `seed:import`가 `ref.consent_document`에 넣는다(0027). 한 번 넣은 버전은 바꿀 수 없고(DB 트리거) 개정은 새 버전 파일이다. 새 버전이 `requiresReconsent: true`면 그 버전 이후에 동의한 기록이 있어야 충족이다(아니면 이전 동의로 충족). 판정은 shared `resolvePlannerLegal`.

동의(재동의) 전에는 조직 범위 API(`requireTenant`를 거치는 모든 경로)가 `403 legal_pending`을 낸다. 이 문서의 4개 경로와 `/me`·`/auth/*`·`/public/sign/*`은 막지 않는다. 웹은 이 코드를 받으면 `/me`를 다시 받아 동의 화면을 띄운다. 설계사용 문서가 하나도 없으면(시드 전) 막지 않는다.

| operationId | 메서드·경로 |
|---|---|
| `listLegalDocuments` | `GET /v1/legal/documents` |
| `getLegalDocument` | `GET /v1/legal/documents/{id}` |
| `getMyLegal` | `GET /v1/me/legal` |
| `acceptLegalDocuments` | `POST /v1/me/legal/acceptances` |

```text
LegalVersion = {
  id: string(uuid);
  consentType: "planner_terms" | "privacy_policy" | "processing_entrustment";
  title: string;            // 종류 이름(서비스 이용약관 등)
  version: string;          // v0, v1 …
  effectiveAt: string;      // 시행 시각(ISO)
  retiredAt: string | null;
  requiresReconsent: boolean;
}
MyLegal = {
  pending: boolean;         // 하나라도 동의(재동의) 필요
  items: {
    consentType: "planner_terms" | "privacy_policy" | "processing_entrustment";
    title: string;
    current: { id: string(uuid); version: string; effectiveAt: string } | null;
    acceptedVersion: string | null;
    acceptedAt: string | null;
    pending: boolean;
  }[];
}
```

### `listLegalDocuments`

`GET /v1/legal/documents` — 지금 시행 중인 문서 본문(종류마다 1개)과 시행된 버전 이력.

- 인증: 없음(공개)

**응답**

- `200` (`application/json`)

```text
{
  items: (LegalVersion & { body: string; bodySha256: string })[];  // body: 문단을 줄바꿈으로 이은 평문, "## "로 시작하는 줄은 제목. bodySha256: 본문 UTF-8의 sha256(hex)
  versions: LegalVersion[];                                         // 최신 먼저, 시행 전 버전 제외
}
```

**오류**

- 공통: 500 `internal_error`

### `getLegalDocument`

`GET /v1/legal/documents/{id}` — 시행된 적 있는 버전 하나의 본문(지난 버전 열람용).

- 인증: 없음(공개)

**응답**

- `200` (`application/json`): `LegalVersion & { body: string; bodySha256: string }`

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 404 `not_found`: 없는 문서·시행 전 버전·고객용 동의서

### `getMyLegal`

`GET /v1/me/legal` — 내 동의 상태.

- 인증: 액세스 토큰. 조직 선택(tid)은 필요 없음

**응답**

- `200` (`application/json`): `MyLegal`

**오류**

- 공통: 500 `internal_error`
- 인증: 401 `unauthorized`

### `acceptLegalDocuments`

`POST /v1/me/legal/acceptances` — 시행 중인 문서에 동의한다. 이미 동의한 문서는 그대로(멱등). 수락 시각은 서버(DB) 시각.

- 인증: 액세스 토큰. 조직 선택(tid)은 필요 없음

**요청 본문**

```text
{
  consentDocumentIds: string(uuid)[];  // 1~3개, 지금 시행 중인 문서 id
}
```

**응답**

- `200` (`application/json`): `MyLegal`(동의 후 상태)

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증: 401 `unauthorized`
- 400 `not_current`: 시행 중이 아닌 문서(지난 버전·시행 전·고객용)
