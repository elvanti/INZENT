# system — 상태 확인

> 원천: back/api/openapi.json (커밋 c513d87)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

| operationId | 메서드·경로 |
|---|---|
| `getHealth` | `GET /v1/health` |

### `getHealth`

`GET /v1/health` — 프로세스 살아 있음 확인. DB는 확인하지 않는다.

- 인증: 없음(공개)

**응답**

- `200` (`application/json`)

```text
{
  status: "ok";
  version: string;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096) |
