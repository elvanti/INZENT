# 감사 로그 해시 체인 엔진 설계 (S03)

상태: 자동 진행 규칙에 따라 추천안 채택(2026-11-18) · 브랜치 `feat/audit-chain`

## 의도
`plan/schema.md` §3 `audit.append`가 DB에서 만드는 해시 체인을 **같은 바이트로** 재계산해, 검증 잡(TASK-017 "체인 검증 CLI", schema "검증 잡: 체인을 처음부터 재계산해 row_hash·anchor 일치 확인")과 열람 화면이 쓸 수 있게 한다.

## 목표
1. 정규화 문자열 — **2026-11-18 D-032로 v2로 교체**: `jsonb_build_array(2, chain_id, chain_seq, tenant_id, actor_type, actor_id, action, entity_type, entity_id, field, purpose, request_id, host(ip), user_agent, hex(credential_id), meta, to_char(at UTC, …US))::text`(NULL은 `null`로 자리 유지, 첫 원소 = hash_version). 아래는 최초 v1 기록: `concat_ws('|', chain_id, chain_seq, tenant_id, actor_type, actor_id, action, entity_type, entity_id, field, purpose, request_id, host(ip), user_agent, hex(credential_id), meta::jsonb::text, to_char(at UTC, 'YYYY-MM-DD"T"HH24:MI:SS.US'))`를 그대로 재현 — NULL은 건너뜀, uuid 소문자, IPv6 압축, jsonb 키 순서(바이트 길이 → 바이트)·`", "`/`": "` 구분자·이스케이프, 마이크로초 반올림.
2. `row_hash = sha256(prev_hash ‖ utf8(정규화 문자열))`, 첫 행 prev = 0x00×32.
3. 체인 검증: 순번 1부터 빈틈 없음, `prev_hash` = 앞 행 `row_hash`, `row_hash` 재계산 일치, 한 체인만, 앵커(일 1회 외부 고정) 일치. 처음 깨진 위치와 이유.
4. 다음 행 계산(`appendAuditRow`) — 테스트·PoC용.
5. meta 허용 키 검사(schema: "개인정보 금지(허용 키 목록으로 검사)").

## 검증 근거
PostgreSQL이 없어(환경 대기) **PGlite(PostgreSQL 16 wasm)로 같은 SQL 식을 실행해 골든 값**을 뽑아 `test/fixtures/audit-chain-golden.json`에 고정했다(정규화 문자열 3행 + jsonb 2 + inet 8 + 시각 4). 저장소 의존성·lockfile은 바꾸지 않았다.

## 발견한 설계 약점 → schema 제안
- `concat_ws`는 **NULL을 구분자째 건너뛴다**. 예: (`entity_type`=NULL, `field`='x')와 (`entity_type`='x', `field`=NULL)이 같은 문자열 → 같은 해시. 값 안의 `|`(User-Agent 등)도 경계를 흐린다. 엔진은 호환을 위해 그대로 재현하고, **v2 정규화(각 칸을 JSON 배열로 직렬화 등) 도입을 제안**한다. 체인 변조 탐지 자체(앞뒤 연결)는 유지되지만, "어느 칸이 바뀌었는지"를 해시만으로 구분 못 하는 경우가 생긴다.

## 비목표
DB 함수·트리거·S3 앵커 업로드, 열람 API.

## 반목표
- DB와 1바이트라도 다르게 계산하는 것(검증 잡이 거짓 경보를 내거나 변조를 놓침).
- 정확히 재현할 수 없는 값(소수 숫자 meta 등)을 조용히 근사하는 것 → 거부.

## 결정
- meta의 숫자는 안전 정수만 허용(jsonb numeric 텍스트를 JS에서 정확히 재현할 수 없는 소수·지수 표기 차단). 그 외는 `unsupported_meta` 오류.
- 시각 입력은 오프셋 필수(`Z`/`±hh:mm`), 소수 초 6자리까지(리뷰에서 7자리 이상의 PG 반올림이 double rint라 재현 불가로 확인 → 거부).
- meta는 DB의 `meta::text` 원문(`metaText`)을 우선 사용.
- `verifyAuditChain`은 검증할 `chainId`를 필수로 받고, 앵커는 건너뛰지 않는다.
- `ip`는 IPv4·IPv6·IPv4 매핑 IPv6 문자열, PG `host()`와 같은 표기로 정규화. 해석 불가면 오류.

## 부록: 골든 재생성
v2(2026-11-18): `packages/db`의 PGlite로 schema §3-9 v2 식(`jsonb_build_array(...)::text`, sha256(prev ‖ convert_to(…)))을 골든 입력마다 실행해 `canon`·`rowHash`를 다시 뽑았다. v1(최초): 임시 폴더에서 `npm i @electric-sql/pglite@0.2.17` 후 `SELECT concat_ws(...)`(위 식) · `$1::jsonb::text` · `host($1::inet)` · `to_char(...)`를 실행.
