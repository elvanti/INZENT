# audit-chain — 감사 로그 해시 체인 (S03)

`plan/schema.md` §3 `audit.append`가 DB에서 만드는 해시 체인을 **같은 바이트로** 재계산한다. 검증 잡(TASK-017 체인 검증 CLI)·열람 화면용.

| 이름 | 하는 일 |
|---|---|
| `auditCanonicalText(fields)` | 해시 v2(D-032) `jsonb_build_array(2, chain, seq, …, meta, at)::text` 재현: NULL은 `null`로 자리 유지, 문자열 JSON 이스케이프, uuid 소문자, `host(inet)`, credential hex, meta는 중첩 jsonb, `to_char(at UTC, ...US)`. `hashVersion`(생략 = 2) 외 버전은 `bad_version` |
| `pgJsonbText` / `pgInetHost` / `pgTimestampUs` | PG `jsonb::text`(키: UTF-8 바이트 길이 → 바이트, `", "`·`": "`) / `host()`(IPv6 압축, IPv4 매핑) / 마이크로초 반올림 |
| `computeAuditRowHash(prev, fields)` | `sha256(prev ‖ utf8(문자열))`, 첫 prev = `AUDIT_GENESIS_HASH`(0×64) |
| `appendAuditRow(head, fields)` | 다음 행 계산(테스트·도구·PoC) |
| `verifyAuditChain(rows, { chainId, start?, anchors? })` | 순번 1부터 빈틈·중복 없음, **지정한 체인만**, prev 연결, 재계산 일치, 외부 앵커 일치(행이 없거나 다른 체인 앵커도 문제로 보고). 처음 깨진 곳에서 멈추고 이유 |
| `checkAuditMetaKeys(meta, allowed)` | meta 허용 목록 밖 키(중첩 `a.b`) |

## 근거
PostgreSQL이 없어 **PGlite(PostgreSQL 18 wasm)로 audit.append v2와 같은 SQL 식을 실행해 골든 값**(`test/fixtures/audit-chain-golden.json`)을 뽑아 테스트로 고정했다. 저장소 의존성은 늘리지 않았다.

## 규칙
- 검증 잡은 DB에서 `meta::text`를 그대로 읽어 `metaText`로 넘긴다(드라이버가 `1.0`을 `1`로 바꾸는 등 JS 값으로는 PG 표기를 되살릴 수 없어 거짓 변조 경보가 날 수 있음). `metaText`가 없을 때만 `pgJsonbText(meta)`.
- 소수 초는 6자리까지만(PG `timestamptz`는 마이크로초. 7자리 이상의 PG 반올림은 double rint라 재현 불가 → 거부). 1970년 이전도 처리.
- `start.prevHash`는 앵커처럼 검증된 출처에서 가져온다(행 자체에서 가져오면 검증 의미가 없음). `start` 이전 순번의 앵커는 범위 밖.
- 정확히 재현할 수 없는 값은 근사하지 않고 `AuditCanonicalError`(`unsupported_meta`·`bad_ip`·`bad_time`…). meta 숫자는 안전 정수만, 시각은 오프셋 필수.
- 체인 전체를 다시 쓰면 체인 안에서는 잡을 수 없다 — 외부 앵커(S3 Object Lock, `audit.anchor`)로 확인한다.

## 해시 v2 (D-032)
v1(`concat_ws('|', …)`)은 NULL을 구분자째 건너뛰고 값 안의 `|`가 칸 경계를 흐려, (`entity_type`=NULL, `field`='x')와 (`entity_type`='x', `field`=NULL)이 같은 해시가 됐다(#23 검수 §6). D-032로 운영 데이터 없이 v1을 폐기하고 v2(`jsonb_build_array`)와 `audit_log.hash_version` 칸을 도입했다. 이 엔진은 v2만 재현하며, 칸 맞바꿈·구분자 주입이 다른 해시가 됨을 테스트로 고정했다.
