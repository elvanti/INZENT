# signing-links — 비대면 서명 링크 엔진 (F16)

`plan/schema.md`의 `app.signature_request` 행 모양(camelCase)을 받아 새 행을 돌려주는 순수 함수. 토큰만 WebCrypto(비동기)를 쓴다. '지금'은 항상 인자(`now`).

| 함수 | 하는 일 |
|---|---|
| `generateSigningToken()` / `hashSigningToken()` / `matchesSigningToken()` | 256비트 토큰(base64url 43자), sha256 hex 저장, 상수 시간 비교 |
| `planSigningLink(input)` | 역할 검증, 같은 청구 열린 링크 거부, 휴대폰 확인 설정, 72시간 만료 |
| `effectiveSigningLinkStatus(link, now)` | 시간 만료(같은 시각 포함)·날짜 불량(`invalid_row`) 반영 |
| `openSigningLink` / `revokeSigningLink` | 대기 → 열람, 대기·열람 → 회수 |
| `verifySigningSecondFactor(link, input, expected, now)` | 생년월일(+선택 휴대폰 뒷4자리) 확인, 실패 +1, 5회째 영구 잠김 |
| `submitSigningLink(link, now, { verified, verifiedTokenHash })` | 열람 + 확인 통과 + 확인한 토큰이 지금 토큰일 때만 제출 |
| `planSigningLinkResend(link, now, newTokenHash)` | 새 토큰으로 교체(옛 링크 무효), 만료 재설정, 5회·60초 간격 |
| `SIGNING_LINK_REASON_MESSAGES` | 사유별 안내 문구(개인정보 없음) |

## 규칙
- 상태: `pending → opened → submitted`, `pending|opened → expired(시간) | revoked(설계사) | locked(2차 확인 5회 실패)` (schema §5-2).
- **잠김은 영구.** 설계사가 새 링크를 보낸다(잠긴 링크는 '열린 링크'가 아니므로 새로 만들 수 있다). 생년월일은 추측 공간이 작아 재시도 기회를 늘리지 않았다. 그래서 `signature_request.locked_until`은 쓰지 않는다 — 스키마에서 빼는 것을 제안.
- 형식이 틀린 생년월일(`malformed`)은 시도로 세지 않는다(맞을 수 없는 입력). 잠김·만료·회수·제출된 링크에 대한 시도도 세지 않는다.
- 재발송은 토큰 원문을 저장하지 않으므로 새 토큰으로 바꾼다. 2차 확인 시도 수는 유지(재발송으로 잠금 직전 횟수를 되돌리지 못하게).
- 시각: `Z`·`±hh:mm`이 있으면 그대로, 없으면 한국 시간. 읽을 수 없는 `now`는 `RangeError`, 행의 날짜를 읽을 수 없으면 `invalid_row`로 막는다. 같은 청구의 기존 행이 날짜 불량이면 새 링크도 막는다.
- 동의 엔진(#17)의 `parseConsentTime`과 같은 시각 규칙을 이 모듈에 따로 두었다(`parseSigningTime`). 둘 다 병합되면 공용으로 합친다.

## API(TASK-075)가 지켜야 할 것
- **2차 확인 결과는 조건부로 저장한다**: `UPDATE ... WHERE id = $id AND attempts = $previousAttempts AND status = 'opened'`, 0행이면 다시 읽고 재검증. 그냥 덮어쓰면 같은 행을 읽은 동시 요청 N개가 시도 1회로 N번 추측한다.
- 제출 때는 확인에 쓴 토큰의 해시를 `verifiedTokenHash`로 넘긴다. 재발송으로 토큰이 바뀌면 옛 세션의 제출은 거부된다.
- 행의 시도·발송 횟수·한도가 0 이상 정수가 아니거나(한도는 1 이상), 2차 확인 방식이 알 수 없는 값이면 `invalid_row`로 막는다. 대기·열람인데 시도 수가 이미 한도면 잠김으로 본다.

## 남은 것
제출 내용(서명·서류, 설계사 공개키로 브라우저 암호화, TASK-075), 문자 발송(F17), 청구 상태 연동(링크 발송 → `awaiting_signature`, 제출 → `signed`, claims-flow #13), 저장.
