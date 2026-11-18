# PR #23 검수 — 감사 로그 해시 체인 엔진(S03) (feat/audit-chain, b686821, 작성 elvanti)

- 검수일: 2026-11-18 / 검수: code-reviewer(독립 반박 검토, AGENTS.md §8)
- 기준: scope-draft S03(:84), schema §3-9 audit(:967-1048), extensibility §8 R2, tasks TASK-013·TASK-017
- 작성자 자체 점검·CI 초록·작성자 측 PGlite 대조는 판정 근거로 쓰지 않았다. 아래 PGlite 대조는 이 검수에서 따로 돌린 것이다.

## 판정: PASS (엔진 코드) — 차단 이슈 없음. 비차단 4건. **schema 결함 1건 발견(PR 밖, architect 전달)**. 사용자 결정 1건.

## 1. 직접 실행한 검증

| 명령(PR worktree, Node 22.14.0) | 결과 |
|---|---|
| `npx vitest run --testTimeout=60000` (전체) | 14 files / 238 passed, 1 failed = `tooling/eslint/boundaries.test.mjs` CLI 케이스(**main에서도 같은 실패**, 로컬 환경 문제, PR 무관) |
| `npx vitest run packages/shared/test/audit-chain.test.ts` | 21 passed |
| `npx eslint packages/shared/src/audit-chain packages/shared/test` / `tsc --noEmit` | exit 0 / exit 0 |
| **독립 PGlite 대조**: scratchpad에 `@electric-sql/pglite@0.2.17`을 따로 설치, schema §3-9의 `audit.append` **함수 전체**(chain_head 잠금·INSERT·UPDATE 포함)를 만들어 5행(2개 체인: IPv6 압축·IPv4 매핑 `/128`·`::1`·`fe80::`·`0.0.0.0`, UA 안 `\|`, 빈 bytea·`00ff`, 중첩 jsonb·한글 키·이스케이프·`1.0`·`1e2`, NULL 칸 다수) 기록 → `meta::text`·`to_char(at UTC)`로 읽어 `verifyAuditChain`에 투입 | **두 체인 모두 ok:true**(checked 1, 4). 엔진이 실제 함수 출력과 같은 바이트 |
| 같은 환경에서 `concat_ws('|','a',NULL,'rrn')` vs `concat_ws('|','a','rrn',NULL)` sha256 | 같음(충돌 확인), 엔진에서도 field↔purpose 맞바꾼 행이 같은 해시 |
| PoC(`test/poc/audit-chain`) smoke | **미검증** |

대조용 스크립트·출력: `/private/tmp/claude-501/-Users-osqtr-Documents-bozone/29c0a82c-0db2-471b-ac72-aab8235091b2/scratchpad/tools/pg-audit.mjs`, `.../scratchpad/tools/pg-rows.json`(임시, 세션 정리 시 사라짐). PGlite는 PG 내장 `sha256()`으로 `digest(..,'sha256')`를 대체(같은 결과).

## 2. 변이 테스트(8종, 8 검출)

행 없는 앵커 건너뛰기 / prev 연결 검사 제거 / NULL 건너뛰기 제거 / jsonb 키 정렬을 기본 sort로 / IPv4 매핑 판정 변경 / 순번 정렬 제거 / 1970 이전 초 내림 제거 / chain_mixed 검사 제거 — 모두 1~3건 실패로 검출. 테스트가 실패를 실제로 잡는다.

## 3. 중점 항목 판정

| 항목 | 판정 | 근거 |
|---|---|---|
| 정규화 모호성 | **schema 수준 약점, 엔진은 충실 재현** | canonical.ts:229 NULL 건너뛰기 + `\|` 구분자. 값에 `\|`(UA는 공격자가 정함)나 NULL 위치 이동으로 서로 다른 행이 같은 문자열이 됨(§1에서 실측). 의미: bz_owner 권한자가 **해시를 바꾸지 않고** 칸 귀속을 바꾸는 수정은 체인·앵커 모두 못 잡는다 → §6 결정 |
| 변조·삭제·재정렬 검출 | 충족 | 내용 변경 hash_mismatch(chain.ts:121), 중간 삭제 seq_gap(:102), 해시까지 위조 prev_mismatch(:106), 순번 맞바꿈은 seq가 해시 입력이라 mismatch, 중복 seq_duplicate(:94), 다른 체인 chain_mixed(:89). 끝 잘림은 앵커 이후 구간 탐지 불가(작성자 명시) |
| 앵커 검증 | 충족 | 행이 없으면 anchor_missing_row(:145), 해시 다르면 anchor_mismatch(:151), 다른 체인 anchor_other_chain(:139). 빈 목록 + 앵커도 탐지(통째 삭제). `start` 이전 앵커만 범위 밖(:143) |
| PGlite 골든 = 실제 PG 바이트? | 높은 신뢰, 보장은 아님 | PGlite는 PG 16 백엔드 C 코드(jsonb 출력, `host()`, `to_char`, `concat_ws`)를 wasm으로 컴파일한 것이라 같은 함수 경로. 이번 독립 대조에서 함수 전체로도 일치. 남는 차이 요인: 운영 PG 메이저 버전, `clock_timestamp()` 해상도(PGlite 출력은 ms까지, 실제 PG는 µs — 엔진은 6자리 처리하므로 문제없으나 골든에 µs 실측값은 없음), 드라이버 변환. TASK-013/017에 **실제 PG 통합 테스트**(audit.append 기록 → 엔진 검증)를 done_when으로 넣을 것 |
| R2 / 공개 API | 충족 / 추가만 | WebCrypto·TextEncoder만(chain.ts:5-11, main의 선례와 같음). export 1줄, 기존 export 변경 없음 |

## 4. PR 밖 발견 — schema 결함(차단 대상은 TASK-013)

**S1 [상] schema §3-9 `audit.append`가 그대로는 실행되지 않는다** — schema.md:1014 `INSERT INTO audit.chain_head VALUES (v_chain, 0, '\x'||repeat('00',32))`는 text 식이라 PG 16에서 `column "last_hash" is of type bytea but expression is of type text`(42804)로 실패한다(PGlite에서 실측). 수정안: `decode(repeat('00',32),'hex')` 또는 `'\x0000…'::bytea`. 이 PR의 골든은 SQL 식만 돌려 이 결함을 지나쳤다. architect에 전달 필요.

## 5. 비차단 이슈

- N1 [중] `at`의 PG 기본 텍스트 형식을 거부 — canonical.ts:131 TS_RE는 `T`와 `±hh:mm`/`Z`를 요구. `at::text`(`2026-11-18 03:46:56.578+00`)를 넣으면 bad_time(실측). 드라이버 Date 변환은 µs를 잃는다. README 규칙에 "검증 잡은 `to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US')||'Z'`로 읽는다"를 `metaText` 규칙 옆에 추가 권장.
- N2 [중] 끝 잘림 — 마지막 앵커 이후 삭제·잘림 탐지 불가. `chain_head`도 같은 DB라 owner가 함께 고칠 수 있으므로, 앵커 주기(일 1회)가 곧 탐지 공백임을 TASK-017 설계에 적을 것.
- N3 [하] `start.prevHash`를 신뢰 출처에서 받는 것은 호출자 책임(chain.ts:78 주석). 타입으로 강제할 수 없으니 CLI가 앵커에서만 가져오도록 TASK-017 조건으로.
- N4 [하] 작성자 명시 잔여: `+16:00`~`+23:59` 오프셋 허용(PG는 거부, 실제 DB 행엔 나올 수 없음), 점이 들어간 meta 키와 중첩 키 구분 불가(checkAuditMetaKeys).

## 6. 사용자 결정 — [schema 제안] 정규화 v2

| 선택지 | 내용 | 장단 |
|---|---|---|
| A | v1(`concat_ws`) 유지, 한계 문서화 | 변경 없음. 칸 귀속 변경을 해시로 못 잡는 약점이 영구화 |
| **B (추천)** | TASK-013 마이그레이션 전에 v2로 교체: `jsonb_build_array(v_chain, seq, p_tenant, …, p_meta, to_char(...))::text`(NULL은 `null`로 자리 유지, 문자열은 JSON 이스케이프) + `hash_version smallint NOT NULL DEFAULT 2` | 운영 데이터가 아직 없어 이전 비용 0. 엔진은 이미 `pgJsonbText`가 있어 재현 쉬움. 버전 칸으로 이후 개정 가능 |
| C | v2 = 칸별 길이 접두(`length(x)||':'||x`) | 모호성 제거는 같으나 SQL·엔진 양쪽 구현이 B보다 번거로움 |

추천 B, S1 수정과 같은 schema 개정에서 처리. 엔진은 v2 채택 시 `hash_version`별 분기만 추가하면 된다. PR 본문 ②(`meta::text` 원문 사용)·③(`chain_head` 대조)은 TASK-017 done_when으로 넘기는 데 동의.
