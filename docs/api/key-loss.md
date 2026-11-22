# key-loss — 키 분실 선언·취소

> 원천: back/api/openapi.json (D-053 T1-2, FN-057)

> 기본 경로·인증·공통 오류 형식은 [README](./README.md) 참조. 본문 스키마는 TypeScript 유사 표기이며 `?`는 선택 필드, `|`는 둘 중 하나다.

기기를 모두 잃었을 때 쓰는 "덮어쓰기" 경로다(N31 (a) B). 서버는 개인키를 가진 적이 없으므로 키를 되살릴 수 없다. 대신 잃은 키 세대를 파기하고 새 키로 다시 시작한다.

1. `requestKeyLoss`(로그인 + 최근 5분 TOTP) → 선언 링크 메일(30분, 한 번)
2. 메일 링크 → `declareKeyLoss`(로그인 불필요) → 세대 `loss_pending`, 유예 24시간. 취소 링크 메일(유예 끝까지). 그 세대 기기에 묶인 세션은 이때 폐기된다(분실 기기의 세션을 유예 동안 살려 두지 않는다. 취소하면 다시 로그인해 쓴다)
3. 유예 중: 민감 필드·파일 저장(기존 DEK 포함), 새 DEK, 비대면 서명 링크 발급, 기기 추가가 막힌다. 막힌 요청은 423 `keys_loss_pending`(새 DEK는 409 `bad_data_key`)
4. 유예 중 취소: `cancelKeyLoss`(로그인 + 최근 TOTP) 또는 메일 링크 `cancelKeyLossByToken` → `active`, 키·데이터 그대로
5. 유예가 끝나면 jobs `key:shred`가 파기한다(`shredding` → `shredded`): 그 사용자의 모든 세션 폐기(다시 로그인할 때 TOTP), 그 세대 기기 폐기(래핑본 삭제), 진행 중 청구는 민감 필드를 비우고 draft로 되돌림(재서명 필요), 열린 서명 링크 폐기, 보낸 청구는 이력 유지·문서 열람 불가, 고객·청구의 잃은 값은 "재입력 필요" 표시(sensitive_reentry), 파일 객체 삭제
6. 파기 뒤 `registerFirstDevice`로 다음 세대를 시작한다(최근 TOTP 필수, 알림 메일). 유예가 끝났어도 잡이 시작하기 전까지는 취소가 받아들여진다

메일 발송은 커밋 뒤에 한다. 발송이 실패해도 응답은 성공(202·200) 그대로이고 서버에 경고 로그만 남는다(선언은 확정되며, 취소는 로그인해서 할 수 있다).

메일 본문에는 링크(토큰)와 기한만 있고 이름·이메일·고객 정보는 없다. 감사(`key_loss_declare`·`key_loss_cancel`, 플랫폼 체인) meta는 `outcome`(`link_sent`·`declared`)·`method`(`session`·`mail_link`) 코드값뿐이다.

키 세대는 사용자 단위라 조직 선택(tid)이 필요 없다.

| operationId | 메서드·경로 |
|---|---|
| `getKeyLossStatus` | `GET /v1/key-loss` |
| `requestKeyLoss` | `POST /v1/key-loss/request` |
| `declareKeyLoss` | `POST /v1/key-loss/declare` |
| `cancelKeyLoss` | `POST /v1/key-loss/cancel` |
| `cancelKeyLossByToken` | `POST /v1/key-loss/cancel-by-token` |

### `getKeyLossStatus`

`GET /v1/key-loss` — 내 가장 최근 키 세대의 상태. 응답은 `Cache-Control: no-store`.

- 인증: 액세스 토큰(`Authorization: Bearer`). 조직 선택(tid)은 필요 없음

**응답**

- `200` (`application/json`)

```text
{
  generation: integer | null;   // 키를 아직 설정하지 않았으면 null
  status: "none" | "active" | "loss_pending" | "shredding" | "shredded";
  declaredAt: string | null;    // ISO 8601
  cooldownUntil: string | null; // 유예 끝(이때까지 취소 가능)
  shreddedAt: string | null;
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`

### `requestKeyLoss`

`POST /v1/key-loss/request` — 분실 선언 링크를 내 메일로 보낸다(30분, 한 번). 새로 요청하면 이전 미사용 링크는 무효. 아직 선언되지 않는다.

- 인증: 액세스 토큰 + 최근 5분 TOTP(403 `mfa_required`). 비밀번호 재입력으로 대신하지 않는다(N25 B)
- 속도 제한: 사용자당 1시간 5회

**응답**

- `202` (`application/json`)

```text
{
  expiresAt: string; // 링크 만료(ISO 8601)
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `mfa_required`
- 이 경로: 409 `no_active_keys`(키 미설정·이미 선언 중), 409 `key_loss_state`, 429 `rate_limited`

### `declareKeyLoss`

`POST /v1/key-loss/declare` — 메일 링크의 토큰으로 분실을 선언한다. 세대가 `loss_pending`이 되고 24시간 유예가 시작된다. 진행 중이던 기기 등록은 취소된다. 취소 링크를 메일로 보낸다.

- 인증: 없음(링크 토큰이 권한). 웹 화면은 `/key-loss/declare#token=…`의 토큰을 본문으로 보낸다
- 속도 제한: IP당 15분 30회(`cancelKeyLossByToken`과 합산)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  token: string; // base64url 43자
}
```

**응답**

- `200` (`application/json`)

```text
{
  status: "loss_pending";
  cooldownUntil: string; // 유예 끝(ISO 8601)
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 이 경로: 400 `key_loss_link_invalid`(없음·만료·사용됨, 이유는 구분하지 않음), 409 `key_loss_state`, 429 `rate_limited`

### `cancelKeyLoss`

`POST /v1/key-loss/cancel` — 유예 중인 내 분실 선언을 취소한다. 세대가 `active`로 돌아가고 남은 메일 링크는 모두 무효.

- 인증: 액세스 토큰 + 최근 5분 TOTP(403 `mfa_required`)

**응답**

- `200` (`application/json`)

```text
{
  status: "active";
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 인증·인가: 401 `unauthorized`, 403 `mfa_required`
- 이 경로: 409 `key_loss_not_pending`(선언 중 아님·유예 끝), 409 `key_loss_state`

### `cancelKeyLossByToken`

`POST /v1/key-loss/cancel-by-token` — 선언 때 받은 메일 취소 링크로 취소한다(유예 끝까지 유효).

- 인증: 없음(링크 토큰이 권한). 웹 화면은 `/key-loss/cancel#token=…`의 토큰을 본문으로 보낸다
- 속도 제한: IP당 15분 30회(`declareKeyLoss`와 합산)

**요청 본문** (`application/json`, 필수: 예)

```text
{
  token: string; // base64url 43자
}
```

**응답**

- `200` (`application/json`)

```text
{
  status: "active";
}
```

**오류**

- 공통: 400 `validation_failed`(`issues` 동반), 500 `internal_error`
- 이 경로: 400 `key_loss_link_invalid`, 409 `key_loss_not_pending`, 409 `key_loss_state`, 429 `rate_limited`

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-22 | 최초 작성(D-053 T1-2): 5개 operation |
| 2026-11-22 | 반박 검토 반영: 선언 시 분실 기기 세션 폐기, 파기 시 전 세션 폐기, 재시작 TOTP·알림, 메일 실패 시 응답 유지 |
