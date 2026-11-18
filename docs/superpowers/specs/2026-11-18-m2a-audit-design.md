# TASK-013 M2a audit·outbox·role_can — 설계

날짜 2026-11-18 · 브랜치 `feat/TASK-013-m2a-audit`(TASK-036 위) · 파일 `0004_m2a_audit.sql` · 검증 PGlite

## 범위
schema v0.8 §3-9(D-032 해시 v2, S1) 감사 스키마 + extensibility E2(`app.outbox_event`) + E3(`ref.permission`·`ref.role_permission`·`app.role_can`).

## 결정(추천안 채택)
| 항목 | 채택 | 이유 |
|---|---|---|
| append 해시 함수 | `pg_catalog.sha256()`(내장) | `search_path = pg_catalog, pg_temp` 고정(DEFINER 불변식) 상태에서 pgcrypto 스키마 위치와 무관. `digest(.., 'sha256')`과 같은 값 |
| audit_log RLS | 공통 `tenant_isolation`(permissive) + `audit_read` RESTRICTIVE(owner/admin 전체, 그 외 본인 행위) | 격리 자동 테스트 패턴과 일치, schema §4 audit_read 의미 유지 |
| 기록 경로 | `audit.append`만(DEFINER, bz_owner). bz_app은 audit_log·chain_head 직접 쓰기 GRANT 없음 | 체인 직렬화·해시 계산을 우회하지 못하게 |
| 불변 | audit_log·anchor 문장 트리거로 UPDATE·DELETE·TRUNCATE 거부(42501, 슈퍼유저 포함) | schema §3-9 |
| 검증 잡 | bz_jobs: 컨텍스트 테넌트 체인 전부 SELECT, 그 체인 앵커만 INSERT | 체인 재계산은 본인 행위 제한 없이 전부 필요 |
| bz_operator | SELECT GRANT는 schema대로, 정책 없음 = 0행 | 운영 열람 범위는 TASK-017에서 결정 |
| outbox | bz_app INSERT만(SELECT·UPDATE 없음), bz_jobs SELECT·UPDATE(dispatched_at, attempts, last_error) | 앱이 이벤트를 조작해 후속 작업을 바꾸지 못하게. type `<aggregate>.<과거형>[.vN]` CHECK, payload 객체 CHECK |
| 격리 테스트 | bz_app이 tenant_id 열을 못 읽는 테이블은 명시 목록(`NO_APP_SELECT`)과 같아야 하고 행 검사는 건너뜀 | outbox처럼 읽기 자체가 없는 테이블을 허용하되 새 테이블이 조용히 빠지지 않게 |
| 권한 표 | 테넌트 역할만 시드(#19 카탈로그, D-030: admin = 비민감·소유자 전용 제외·key.loss_declare 제외). `ref.permission`에 sensitive·mfa | 이름 추가만 허용(FK), RLS·코드는 `app.role_can('…')` |
| 소유자 블록 | identity 시퀀스는 테이블을 따라가므로 제외 | `ALTER SEQUENCE … OWNER` 불가(0A000) |

## 검증
- `test/m2a-audit.test.ts`: append v2·S1·chain_head, 독립 TS v2 재계산 ok + 변조 위치(field↔purpose·내용·삭제), 불변(UPDATE·DELETE·TRUNCATE·앵커), 직접 쓰기 거부, 열람 범위, 검증 잡 앵커, outbox 롤백·권한·형식, role_can 표.
- 변이 6종(불변 트리거 삭제, 버전 원소 2→1, audit_read RESTRICTIVE 해제, bz_app outbox SELECT, admin key.loss_declare, 앵커 테넌트 조건 삭제) 모두 검출.
- shared 엔진(#23 v2) 교차 검증: 저장소에 커밋하지 않은 임시 테스트로 실행(엔진이 이 브랜치에 없음). #23 병합 후 상시 테스트로 옮긴다.
