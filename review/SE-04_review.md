# SE-04 반박 검토 — 마이그레이션 0030(테넌트 키 구조)

- 검토일: 2026-11-27 / 검토자: reviewer(반박, 독립 판정)
- 대상(미커밋): `back/db/migrations/0030_m9_se04_tenant_keys.sql`, `back/db/test/m9-tenant-keys.test.ts`, `back/db/test/m0-m1.test.ts`, `docs/erd/{schema.dbml,keys.mmd,customers.mmd}`, 메모 `code/TASK-SE-04.md`
- 기준: `plan/tasks.md` SE v2 SE-04 행·done_when 추가분, `plan/schema.md` §11-0·§11-1·§11-2(감사 코드), `plan/decisions.md` D-060, `back/api/src/modules/sensitive/keyring.ts`, `packages/shared/src/crypto-ports/index.ts`
- Master 결정 반영: `assert_dek_owner`의 기기 래핑 DEK 통과 분기(0017 규칙) 전환기 유지 — v2 행과의 차이로 인정, 이 검토에서 FAIL 사유로 삼지 않는다.

## 판정: 조건부 PASS

차단 결함 없음. 아래 M-1은 이 TASK 또는 SE-06 중 어디서 할지 Master가 정해 done_when에 넣는 조건. 나머지는 후속 TASK 인계 사항.

## 검증(실제 실행)
- `npx vitest run back/db/test/m9-tenant-keys.test.ts back/db/test/m0-m1.test.ts` → 2 files, 32 passed
- `pnpm verify` → (아래 "verify 결과" 참조)
- 실 PG(`BZ_PG_URL`): 미검증(로컬 PG 없음). CI postgres 잡에서 확인 필요

## 1. 테넌트 키 표 RLS·권한 (역할별)
| 역할 | data_key 읽기 | wrapped_kek | 쓰기 | 판정 |
|---|---|---|---|---|
| bz_app | 열 단위 SELECT(wrapped_kek 제외), `tenant_isolation`(0003, 역할 무지정)으로 현재 테넌트만 | 불가(테스트 42501) | INSERT 열 GRANT에 scope·purpose·wrapped_kek·kms_key_version 없음 → 테넌트 행 생성 불가(테스트). legacy 행에 `created_by='server'` 넣기도 shape CHECK가 막음. UPDATE GRANT 없음 | 이상 없음 |
| bz_crypto | 테이블 단위 SELECT, `tenant_isolation`으로 현재 테넌트만(테스트: 다른 테넌트 키 안 보임) | 현재 테넌트 것만 | 직접 INSERT·UPDATE GRANT 없음. `tenant_key_ensure` EXECUTE만 | 이상 없음 |
| bz_jobs | GRANT 없음 | 불가 | `tenant_key_ensure` EXECUTE(현재 테넌트 = p_tenant 강제) | 이상 없음. 재래핑용 읽기·UPDATE는 SE-13 몫 |
| bz_operator | GRANT 없음 | 불가 | 없음 | 이상 없음 |
| bz_owner(DEFINER 내부) | `internal_read` USING(true) | 함수 안에서만 | `internal_customer_link` INSERT WITH CHECK(true) — `tenant_key_ensure`·옛 `sigreq_submit` 안에서만 쓰이고 둘 다 테넌트·용도를 함수가 고정 | 이상 없음 |

- `tenant_key_ensure`: 현재 테넌트 일치, purpose 화이트리스트, active `tenant_kek` 버전 강제. `data_key_check_wrapped`(0003 지연 트리거)는 owner NULL이면 기기 0대로 통과, `data_key_generation_check`는 tenant 행 생략 — 모두 확인.
- file_object: bz_app SELECT를 열 단위로 바꾸며 0005 열 16개를 빠짐없이 유지(대조함). `file_key_enc`만 제외.

## 2. assert_dek_tenant ↔ assert_dek_owner 혼용
- 테넌트 행은 `owner_user_id IS NULL`이라 옛 분기(`k.owner_user_id = p_owner`)를 결코 통과하지 못한다. 기기 DEK는 `scope='legacy_device'`라 테넌트 분기로 가지 않는다. 두 분기 모두 `k.tenant_id = p_tenant` + 현재 테넌트 일치 검사 → **교차 테넌트 쓰기 경로 없음**.
- 색인 키(`purpose='index'`)·retiring·다른 테넌트 DEK 쓰기 거부(테스트 있음).
- `assert_dek_owner`는 0007:666에서 bz_app·bz_crypto·bz_jobs EXECUTE. 테넌트 분기 위임도 현재 테넌트 안의 존재 여부만 알려 주므로 새 오라클 아님.
- 참고: 테넌트 DEK 분기에는 소유자 구속이 없다(같은 테넌트 아무 구성원이 그 DEK로 쓸 수 있음). D-060 설계 의도와 일치하며 접근 통제는 행 RLS가 맡는다.

## 3. field type 9·252, file_key_enc, sigreq_submit 3인자
- `file_key_enc_dek` CHECK: 봉투 dek_id = `data_key_id`, offset 4 = 9(schema §1-1 offset 4 = field_type_id와 일치). `file_dek_owner`가 테넌트 DEK 파일엔 봉투 필수·기기 DEK 파일엔 금지 — 테스트 7가지 경우 확인.
- `sigreq_submit(bytea, uuid, jsonb)`: 0015판과 비교해 DEK·래핑본 생성만 빠지고 `assert_dek_tenant(p_data_key_id, c.tenant_id)` 추가. 링크 검증·역할 검사·전 역할 서명·상태 전이·감사·컨텍스트 해제는 그대로. 공개 경로 호출자(토큰 보유자)가 바꿀 수 있는 것은 api가 넘긴 값뿐이고, DB는 "그 청구 테넌트의 active field DEK + 같은 DEK·type 9 봉투"만 받는다 → 다른 테넌트 키·색인 키·기기 DEK 오용 불가(테스트).
- 오버로드 인자 수가 달라(3 vs 5) 해석 모호성 없음.

## 4. 감사·불변식·롤백 불가 지점
- 불변식 테스트: 열 권한(42501), 교차 테넌트, 모양 CHECK(23514), active 하나(23505), bz_app 실행 불가 — 충분.
- 기존 데이터 위에 적용: 새 NOT NULL 열은 DEFAULT 'legacy_device', shape CHECK의 ELSE 분기는 0003 행(shredded 포함) 모양과 같아 기존 행이 모두 만족. `UNIQUE(tenant_id,id)`는 PK 상위라 실패 없음. 적용 시 data_key·file_object 전체 스캔(CHECK 검증)만 발생 — 현 규모에서 문제없음.
- 롤백 불가 지점은 메모의 서술이 정확하다(테넌트 행·file_key_enc·tenant_kek 행 생긴 뒤 원복 불가). 앞으로만 가는 마이그레이션 관례와 맞음.

## 지적

### M-1 (중) 테넌트 키 생성 감사 누락
- `0030:72-89` `tenant_key_ensure`가 새 행을 넣어도 감사를 남기지 않고, `audit.action_code`(0004, FK)에 `tenant_key_create`·`tenant_key_rewrap`이 없다. schema §11-2 감사 코드 목록에 두 코드가 있다. 메모의 "사양에 없어 넣지 않음"은 사실과 다르다.
- 개선안: 0030에서 `audit.action_code`에 두 코드를 넣고, `tenant_key_ensure`가 INSERT에 성공했을 때만(`GET DIAGNOSTICS`/`FOUND`) `audit.append(p_tenant, 'system', NULL, 'tenant_key_create', 'data_key', p_id, NULL, p_purpose, …)`. 아니면 SE-06 done_when에 넣는다(Master 결정).

### L-1 (하) tenant_key_ensure 격리 수준 의존
- `0030:84-88` INSERT … DO NOTHING 뒤 SELECT가 경합에서 진 쪽에 이긴 행을 보여 주려면 READ COMMITTED여야 한다(REPEATABLE READ면 빈 결과 → keyring `ensureActive`가 undefined). 주석에 "READ COMMITTED 전제"를 적거나 빈 결과면 예외를 던지게 한다.

### L-2 (하) sigreq_submit 감사에 경로 구분 없음
- `0030:186` 메타가 0015판과 같아 서버 경로·옛 브라우저 경로를 감사에서 구분할 수 없다. 전환기 추적용으로 `'path','server'` 정도를 메타에 더하면 SE-20 제거 판단이 쉬워진다. 선택.

### 인계(이 TASK 결함 아님)
- SE-06/SE-09: `file_object`의 `owner_only_crypto`(0005:310) 때문에 bz_crypto는 파일 소유자 본인 것만 `file_key_enc`를 읽는다. 서버 복호 경로(관리자·assistant 열람)를 열 때 이 정책을 다시 봐야 한다.
- SE-06: `ENC_FIELD_TYPE_IDS`(crypto-ports)에 9 `file_key` 없음, `TenantKeyRecord`에 `kmsKeyVersion` 없음, `tenant_kek` 행 bootstrap 없음 — 메모에 적힌 대로 SE-06·jobs에서.
- SE-06·SE-20: Master 결정대로 `assert_dek_owner` 옛 분기 제거를 done_when에 넣는다. 제거 후 "기기 래핑 DEK로 트리거 경로 쓰기 거부" 테스트를 `m9-tenant-keys.test.ts:139`(현 "전환기" 케이스)의 기대값 반전으로 둔다.
- SE-13: bz_jobs의 data_key 읽기·UPDATE(재래핑) 정책은 거기서.

## 5. keyring 용도 이름 ↔ DB 상수
- `TENANT_KEY_DB_PURPOSE = {tenant_dek:'field', tenant_index:'index'}` ↔ 0030 `purpose IN ('field','index')`·`tenant_key_ensure` 화이트리스트 일치.
- KEK 버전 용도 `tenant_kek` 하나(0030 CHECK) — schema §11-1 "[확인필요] KEK 하나면 충분"과 맞음. TS 쪽에 아직 `tenant_kek` 상수가 없다(인계 참조).
- field type 9·252: schema §11-1 SQL과 코드·설명 일치, 253~255(기기 증명 254·255)와 겹치지 않음.

## verify 결과
- `pnpm verify` exit 0 — Test Files 189 passed / 5 skipped, Tests 2358 passed / 17 skipped. openapi·codegen 일치.
