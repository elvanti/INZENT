# PR #18 검수 — 비대면 서명 링크 엔진(F16) (feat/signing-links, 39b0979, 작성 elvanti)

- 검수일: 2026-11-18 / 검수: code-reviewer(독립 반박 검토, AGENTS.md §8)
- 기준: scope-draft F16, schema `app.signature_request`(:790-807)·§5-2 sigreq 전이(:1160)·§미결 3(:1252), extensibility §8 R2, plan/tasks.md TASK-075, packages/shared/AGENTS.md
- 작성자 자체 점검·CI 초록은 판정 근거로 쓰지 않았다. 아래 검증은 이 검수에서 직접 실행한 것이다.

## 판정: PASS (엔진 코드) — 차단 이슈 없음. 비차단 6건. 사용자 결정 1건(스키마), TASK-075 이관 조건 3건.

## 1. 직접 실행한 검증

| 명령(PR worktree, Node 22.14.0) | 결과 |
|---|---|
| `npx vitest run --testTimeout=60000` (전체) | 14 files / 254 passed, 1 failed = `tooling/eslint/boundaries.test.mjs` CLI 케이스. **main 작업 트리에서도 같은 실패**(pnpm 출력 "Scope: all"이 JSON 앞에 섞임) → 로컬 환경 문제, PR 무관 |
| `npx vitest run packages/shared/test/signing-links.test.ts` | 37 passed |
| `npx eslint packages/shared/src/signing-links packages/shared/test` | exit 0 |
| `tsc --noEmit -p packages/shared/tsconfig.json` | exit 0 |
| `gh pr view 18 --json mergeable` | MERGEABLE CLEAN (index.ts export 줄 충돌은 판정 제외, 사실만: 다른 엔진 PR과 같은 자리) |
| PoC(`test/poc/signing-links`) 빌드·smoke | **미검증**(이 검수에서 실행하지 않음) |

## 2. 변이 테스트(8종, 7 검출 / 1 생존)

| # | 변이 | 결과 |
|---|---|---|
| M1 | 잠금 조건 `>=` → `>`(verify.ts:71) | 검출 |
| M2 | 재발송에서 `tokenHash` 교체 제거(verify.ts:116) | 검출(2건) |
| M3 | 만료 경계 `<=` → `<`(lifecycle.ts:45) | 검출(5건) |
| M4 | 제출 시 토큰 해시 비교 제거(verify.ts:88) | 검출 |
| M5 | 재발송 시 attempts 0으로 초기화 | 검출 |
| M6 | CSPRNG → `Math.random`(token.ts:36) | **생존** — 비차단(아래 N4) |
| M7 | 한도 도달 행의 locked 판정 제거(lifecycle.ts:44) | 검출 |
| M8 | 휴대폰 형식 검사 제거(verify.ts:66) | 검출 |

## 3. 중점 항목 판정

| 항목 | 판정 | 근거 |
|---|---|---|
| 토큰 엔트로피·생성원 | 충족 | token.ts:36 `crypto.getRandomValues(new Uint8Array(32))` = 256비트, base64url 43자(:16-24, 패딩 없음 계산 확인). 저장은 sha256 hex만(:30-33), schema `token_hash bytea`와 일치 |
| 상수 시간 비교 | 충족(의미는 제한적) | token.ts:41-46. 비교 대상이 이미 sha256이라 타이밍 누출 가치가 낮고, 실제 API는 `WHERE token_hash = $1` 조회가 될 것. 해롭지 않음 |
| 2차 확인 시도 제한·잠김 우회 | 엔진 안에서는 우회 경로 없음 | 형식 불량 미집계(verify.ts:66)는 정답이 될 수 없는 입력만 해당(정규화 결과가 null). 6/8자리 모두 YYMMDD로 비교해 형식으로 시도 수를 늘릴 수 없음. 잠긴 행은 맞아도 거부, 재발송으로 attempts 초기화 안 됨(M5 검출), 잠긴 행은 재발송 불가. **동시 요청 우회는 엔진이 막을 수 없음** → TASK-075 조건(아래 T1) |
| 재발송 후 이전 토큰 무효 | 충족 | 해시 교체(verify.ts:116), 옛 세션 제출 거부(:88). M2·M4 검출 |
| 만료 | 충족(엔진) / DB 정합 주의 | 같은 시각 포함 만료(lifecycle.ts:45). 단 시간 만료는 상태를 저장하지 않음 → 아래 N1 |
| R2 경계 | 충족 | DOM 타입 없이 WebCrypto 최소 선언(token.ts:3-11). main의 coverage-analysis/normalize.ts:39에 같은 선례 있음. 다른 내부 패키지 import 없음 |
| 공개 API | 추가만 | `export * from './signing-links/index.js'` 1줄. `SIGREQ_STATUSES`·`PARTY_ROLES` 재사용, 기존 export 변경 없음 |

## 4. 비차단 이슈

- **N1 [중] 시간 만료 행이 DB 부분 유니크 인덱스와 어긋남** — lifecycle.ts:78-84는 시간이 지난 `pending/opened` 행을 "열리지 않음"으로 보고 새 링크를 허용한다(테스트 signing-links.test.ts:121). 그러나 DB 행의 `status`는 여전히 `pending`이라 `sigreq_one_open`(schema:807, `WHERE status IN ('pending','opened')`)이 INSERT를 거부한다. 개선: 엔진이 "먼저 `expired`로 바꿀 행 목록"을 돌려주거나, TASK-075 done_when에 "생성 전 같은 청구의 시간 만료 행을 `expired`로 갱신(같은 트랜잭션)"을 넣는다. 한도 도달로 계산상 `locked`인 행(lifecycle.ts:44)도 같다.
- **N2 [중] 2차 확인 통과 상태를 저장할 곳이 없음** — 성공 시 행이 바뀌지 않고(verify.ts:68), 제출은 호출자가 주는 `ctx.verified`를 믿는다(verify.ts:83-90). schema에 `verified_at`(또는 세션 테이블)이 없어 API가 서버 측 상태를 어디에 둘지 정해지지 않았다. 스키마 정리 때 함께 결정 권장(§6).
- **N3 [하] 재발송마다 유효기간 재시작** — verify.ts:119. maxSends 5 × 72h = 최대 약 15일 열린 링크. 정책상 의도라면 문서에 명시, 아니면 최초 생성 기준 상한을 둔다.
- **N4 [하] CSPRNG 사용을 테스트가 고정하지 않음** — M6 생존. `vi.spyOn(globalThis.crypto, 'getRandomValues')` 호출 확인 1줄 추가 권장.
- **N5 [하] 정책 값 미검증** — planSigningLink(lifecycle.ts:69) `ttlHours<=0`, `maxAttempts<1`이 그대로 행이 됨(뒤에 invalid_row로 막히긴 함). 작성자도 "남긴 사소한 것"에 적음.
- **N6 [하] 시각 해석 중복** — time.ts는 #19의 `src/time/kst.ts`, #17 `parseConsentTime`과 같은 규칙의 세 번째 사본. 병합 순서상 뒤에 들어가는 쪽이 kst.ts로 합친다.

## 5. TASK-075로 넘길 필수 조건(엔진이 막을 수 없음)

- T1: 2차 확인 결과 저장은 `UPDATE ... WHERE id=$id AND attempts=$previousAttempts AND status='opened'` 조건부, 0행이면 재조회·재검증(verify.ts:25-29 주석). 동시 요청 N개로 시도 1회에 N번 추측하는 것을 막는 유일한 장치 → 통합 테스트로 고정.
- T2: N1의 만료 행 상태 저장.
- T3: 고객 페이지 경로에 IP·토큰 단위 레이트 리밋(엔진의 5회 제한은 링크 단위).

## 6. 사용자 결정 — [스키마 정리 제안] `signature_request.locked_until`

| 선택지 | 내용 | 장단 |
|---|---|---|
| **A (추천)** | `locked_until` 삭제. 5회 실패 = 영구 잠김, 설계사가 새 링크 발송 | §5-2 전이(locked는 종착)와 일치. 생년월일 추측 공간이 작아(schema §미결 3) 시간 잠금 후 재개는 공격자에게 기회만 늘림 |
| B | 칼럼을 남기고 쓰지 않음 | 변경 비용 0이나 "쓰지 않는 보안 칼럼"이 오해를 부름 |
| C | 단계 잠금 도입(예: 3회 → 15분, 5회 → 영구) | 고객 오타 관용↑, 전이표·엔진·테스트 개정 필요 |

추천 A. 같은 스키마 개정에서 N2(통과 상태 저장: `verified_at` + 확인에 쓴 `token_hash` 또는 별도 세션) 추가 여부를 architect가 함께 판단하도록 권장한다.
PR 본문의 나머지 판단 항목: ② 휴대폰 뒷4자리 병행 기본 꺼짐 — 동의(링크를 받은 휴대폰 소지자에겐 효과 없고 전달·유출 링크만 막음, 선택값 유지로 충분). ③ 조건부 UPDATE — 위 T1로 TASK-075 done_when에 넣을 것. ④ 시각 모듈 통합 — N6.
