# reference — 참조 데이터

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

| operationId | 메서드·경로 |
|---|---|
| `listInsurers` | `GET /v1/insurers` |

### `listInsurers`

`GET /v1/insurers` — 보험사 마스터 목록.

- 인증: 액세스 토큰 + 조직 선택(tid). 그 조직의 현재 active membership 역할로 인가
- 권한: `claim.read`

**파라미터**

| 이름 | 위치 | 필수 | 형식·제약 |
|---|---|---|---|
| `line` | query | 예 | `"non_life" | "life" | "pet" | "liability"` |

**응답**

- `200` (`application/json`)

```text
{
  items: {
    id: integer;
    code: string;
    name: string;
    shortName: string;
    faxAvailable: boolean;
    supportsGroupInsurance: boolean;
    claimFaxMode: 'fixed' | 'customer_issued' | 'online_only' | 'unknown';
    callCenterPhone: string | null;
  }[];
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `tenant_required`·`not_member`, 403 `forbidden`·`mfa_required`(권한 판정)

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
