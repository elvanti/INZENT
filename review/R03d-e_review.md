# R03d(A-5)·R03e(B-1 1차) 검수, §8 반박 검토 겸함

- 일자: 2026-11-20 / 검증자: reviewer. 대상: 미커밋 `git diff`
  - `apps/api/src/modules/signing/routes.ts`, `apps/api/src/modules/sensitive/index.ts`
  - characterize 테스트 `signing.test.ts`, `sensitive.test.ts`
  - `code/R03d-e.md`
- coder 메모는 참고만 했다. 판정은 코드, 마이그레이션 0007·0015 대조, 직접 실행으로 했다.

## 판정

| TASK | 판정 | 차단 | 권고 |
|---|---|---|---|
| **R03d** (A-5) | **PASS** | 0 | 2 |
| **R03e** (B-1 1차) | **PASS** | 0 | 1 |

## 실행 결과

| 명령 | 결과 |
|---|---|
| `npx vitest run apps/api` | 34 files, 232 passed, exit 0 |
| `pnpm lint` / `pnpm typecheck` | exit 0 / exit 0 |
| `git diff -- apps/api/openapi.json` | 0줄(openapi.test 포함 통과) |
| reviewer 프로브 `review/scripts/R03d-e_probe.test.ts` | 3 passed. 출력 `review/scripts/R03d-e_probe_output.txt` |

## R03d: A-5 공개 제출의 익명 저장소 쓰기

### 1. 해소 여부: 해소(익명 경로가 닫혔다)

사전 검사 `select 1 from app.sigreq_recipient_keys(hash)`(routes.ts:339–341)는 put(:343)보다 앞에 있다. 함수 동작은 0015:30–37과 :89–101이다.

| 링크 상태 | 사전 검사 | put | 근거 |
|---|---|---|---|
| DB에 없음 | sigreq_lock에서 RAISE(:31) | 0 | 테스트 signing.test.ts:311 |
| pending(열람 전)·opened(생년월일 확인 전) | `status <> 'opened' OR verified_at IS NULL`에서 RAISE(:95) | 0 | 프로브 P2(opened, 미확인) |
| locked | 같음 | 0 | 테스트 :323 |
| 만료 | sigreq_lock이 expired로 바꾼 뒤(:33–35) :95에서 RAISE. 같은 함수 안이라 expired 전환도 롤백(publicSignKeys와 같음) | 0 | 테스트 :335 |
| submitted(재제출) | :95에서 RAISE | 0 | 테스트 :346 |

- **정보 노출: 없다.** 모든 RAISE는 기본 SQLSTATE P0001이고, callDb(routes.ts:187–191)가 메시지를 버리고 같은 `UNUSABLE()`(400 link_unusable, 고정 문구)로 바꾼다. "없음"과 "상태 불가"를 응답으로 구분할 수 없다.
  - 시간 차이는 행 잠금 유무 정도다.
  - 토큰이 256비트 무작위라 열거 공격에 의미가 없다.
- **rate limit 안에서 돈다.** `publicLimit(req, reply)`가 핸들러 첫 줄(:322)이고 요청당 1회만 센다. 봉투 헤더 검사(DB 없음)가 사전 검사보다 앞이라 "틀린 봉투" 요청은 DB에 닿지 않는다.

### 2. "남는 고아 객체는 확인된 링크 보유자로 좁혀졌다": 맞다. 다만 보유자 1명이 만들 수 있는 양에는 상한이 없다

- 사전 검사를 통과하려면 유효한 링크 토큰과 피보험자 생년월일 확인이 모두 있어야 한다. 그래서 공격자 범위는 "익명 누구나"에서 "링크와 생년월일을 아는 사람"으로 줄었다. 이것이 오픈 차단을 풀기에 충분한 변화다.
- 그러나 확인된 보유자가 **실패하는 제출을 반복**하면, 링크가 opened로 남아 있는 동안 계속 고아 객체가 생긴다.
  - 역할 혼합: 0015:121 raise. 프로브 P2에서 서명 5개 제출 3회로 put 15회였고, 실패 뒤에도 링크는 opened였다(테스트 :282–296과 같다).
  - 잘못된 wrap: 프로브 P3에서 없는 deviceKeyId로 400 link_unusable, put 1회.
  - 요청 역할 누락(0015:130)과 claim 상태 불가(0015:113)도 put 뒤에 실패한다.
- 한도는 이전과 같다(링크 수명 72시간 동안 IP당 15분 120회 × 요청당 최대 약 750KB, 추정).
- 경쟁 구간(사전 검사와 submit tx 사이의 상태 변화)으로 생기는 고아는 이보다 훨씬 작은 문제다.

### 3. tx 1→2와 REFACTOR_PLAN §4.3 "트랜잭션은 요청당 한 곳"

**충돌로 보지 않는다. 예외로 인정하고 규칙 문구에 조건을 다는 것을 권한다.**
- §4.3 규칙의 근거는 두 가지다. 컨텍스트 중첩 금지(`withTenant`)와, 다른 풀에서 열면 원자성이 깨진다는 것이다. 이번 사전 검사 tx는 둘 다 해당하지 않는다.
  - 중첩이 아니라 순차다.
  - **쓰기가 없다.** 성공 경로에서 남는 변경이 없다. 실패 경로의 expired 전환은 같은 함수 안에서 롤백된다.
  - 그래서 원자성 단위는 여전히 sigreq_submit tx 하나다.
- 이미 tx가 2개 이상인 핸들러가 있다(user(pre) + tenant, registerClaimDocuments 3개). 규칙의 실제 의미는 "쓰기 tx는 한 곳"으로 읽는 것이 맞다.
- **대안(한 tx 안에서 검사, put, submit)은 더 나쁘다.**
  - 저장소 I/O(최대 5 × 약 150KB) 동안 `FOR UPDATE` 행 잠금과 anon 풀 연결을 잡고 있게 된다. 공개 엔드포인트라 연결 고갈의 표면이 커진다.
  - put 뒤에 tx가 롤백되면 고아는 여전히 남는다. 없어지는 것은 경쟁 구간뿐이고, 위 2번의 주 경로(반복 실패)는 그대로다.
- 조치:
  - baseline.md:219의 tx 표에서 publicSignSubmit을 `anon(사전 검사, 읽기) → put → anon(sigreq_submit)`, 2개로 고친다.
  - §4.3 규칙에 "쓰기 없는 검증 tx는 예외로 하되 표에 기록"을 덧붙인다. architect·planner 영역이다.

### R03d 권고

| ID | 내용 | 시점 |
|---|---|---|
| R03d-R1 | 확인된 보유자의 반복 실패로 생기는 고아(위 2번)를 줄인다. ① 사전 검사에서 링크의 `roles`를 함께 받아, put 전에 "제출 역할 ⊆ 요청 역할이고 요청 역할 전부 포함"을 앱에서 확인한다(0015:121·130 규칙을 앞에서 거르는 읽기 확인이라 트리거 중복 문제가 작다). ② A-5 원래 권고대로 고아 객체 정리 잡을 만든다 | 오픈 후(중간) |
| R03d-R2 | baseline tx 표와 §4.3 예외 문구를 반영한다(위 3번) | R03 커밋과 함께 또는 직후 |

## R03e: registerClaimDocuments 고아 DEK(제안 1)

### owner_user_id 조건

- 사전 조회 조건 `c.owner_user_id = a.sub`(index.ts:403–405)는 crypto 풀 정책 `owner_only_crypto ON app.claim … USING (owner_user_id = app.current_user_id())`(0007:525–526)와 같은 범위다. claim_target은 부모 claim이 보이는지로 정해진다(0007:554–556). 그러므로 사전 조회에서 보이는 대상과 crypto tx에서 보이는 대상이 같다.
- **owner·admin이 남의 청구에 요청하면 예전과 같은 404이고, DEK는 이제 남지 않는다.** 프로브 P1에서 owner(기기, 최근 MFA)가 planner 소유의 signed 청구에 요청했더니 404 not_found, owner DEK 0행이었다.
  - 예전 코드였다면 tenant 풀(owner_visible)에서 DEK가 커밋되고, crypto에서 404가 나며 DEK가 남았을 것이다(정책 대조 기준).
  - 조건이 없으면 이 경로가 고아로 남으므로 조건을 넣은 것이 맞다.
- **정상 경로는 그대로다.** 프로브 P1에서 planner 본인은 201이었고, 테스트 sensitive.test.ts 성공 케이스도 통과했다.
- **tx 수·풀·순서 유지.** user(pre) → tenant(조회 + insertDataKey) → crypto 그대로다. 새 tx는 없다. crypto 안의 기존 검사(:407·:412)는 경쟁 대비로 남았다.

### 참고

- 오류 우선순위가 바뀌었다. 예전에는 insertDataKey 오류(잘못된 wrap·세대의 400 invalid 등)가 청구 검사보다 앞이었는데, 이제는 404·bad_target이 먼저 난다. 둘 다 틀린 요청에서만 차이가 나고 OpenAPI 계약은 같다. 이를 고정한 테스트는 없다.
- 409 rule_violation(draft 등)과 사전 조회·crypto 사이의 경쟁은 그대로 남는다. 1차 범위와 메모 서술에 맞다. 근본 해결은 제안 2(R9 결정)다.

### R03e 권고

| ID | 내용 |
|---|---|
| R03e-R1 | owner_user_id 조건의 근거(owner·admin이 남의 청구에 요청하면 404이고 DEK 0)를 고정하는 테스트가 없다. 이 조건이 빠지는 회귀를 지금 테스트로는 잡지 못한다. 프로브 P1과 같은 테스트 1건을 sensitive.test.ts에 추가할 것 |

## 4. 테스트 질: "수정 전 코드에서 34건 중 8건 실패" 주장을 코드 대조로 확인

- R03d 4건(signing.test.ts:311·323·335·346): 수정 전에는 사전 검사가 없어서 put이 무조건 일어난다(옛 :338). 네 테스트 모두 `putSpy` not called 단언에서 실패한다. **납득된다.**
- R03e 2건:
  - 404(sensitive.test.ts:133): 수정 전에는 tenant tx에서 DEK를 커밋하므로 `dekExists === false`에서 실패한다. **납득된다.**
  - 성공 테스트 안의 bad_target(:150–154): 같은 이유로 실패하고, 이 테스트는 거기서 중단된다.
- 연쇄 2건(claimDocumentReady):
  - 첫 테스트는 문서가 없어서 exists 검사를 통과하고 document_ready로 가 버려 409 기대에서 실패한다.
  - 둘째 테스트는 `uploaded`가 undefined라 실패한다.
  - **납득된다.** 다만 B 검수 때 지적한 순서 의존(성공 테스트 안에 오류 경로를 넣은 것)이 연쇄 실패의 원인이다. 리팩터 때 원인을 짚기 어렵게 만드므로 bad_target 분리를 다시 권한다(B 권고 4).
- 너무 느슨하거나 빡빡한 단언은 없다. 만료 테스트는 `expires_at = created_at + 1ms`로 시계에 의존하지 않는다.

## 검증하지 못한 것

- 수정 전 코드에서의 실제 실패 재현은 하지 않았다(작업 트리의 제품 파일을 되돌리면 코드 수정 금지에 걸린다). 위 4번은 코드 대조로만 판정했다.
- 실제 S3 어댑터 동작(FakeObjectStore로만 확인).
