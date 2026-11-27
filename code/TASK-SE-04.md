# TASK-SE-04 마이그레이션 0030(키 구조, 확장) — 구현 메모

기준: `plan/tasks.md` SE v2 표 SE-04 행, `plan/schema.md` v1.3 §11-0·§11-1, `plan/decisions.md` D-060. 번호 0030(0029는 SE-00).

## 변경 파일
- 신규 `back/db/migrations/0030_m9_se04_tenant_keys.sql`
- 신규 `back/db/test/m9-tenant-keys.test.ts` (13건)
- 수정 `back/db/test/m0-m1.test.ts` — enc_field_type 기대값에 9·252 추가
- 재생성 `docs/erd/{schema.dbml,keys.mmd,customers.mmd}` (`pnpm erd:write`)

## 객체 목록 (0030)
| 종류 | 객체 | 내용 |
|---|---|---|
| CHECK 교체 | `ref.kms_key_version_purpose_check` | 용도 `tenant_kek` 추가 |
| 시드 | `ref.enc_field_type` 9 `file_key`, 252 `refresh_pop` | |
| 열 | `app.data_key.scope`(`legacy_device`·`tenant`, 기본 legacy), `purpose`(`field`·`index`), `wrapped_kek`, `kms_key_version`(FK), `retired_at` | `owner_user_id`·`generation` NOT NULL 해제 |
| 제약 | `data_key_scope_shape` | tenant 행 = 용도·래핑본·KEK 버전 필수, 소유자·세대 NULL, created_by `server` / 옛 행 = 0003 모양 유지 |
| 제약 | `data_key_tenant_id_key` UNIQUE(tenant_id,id) | 0033 rrn 색인 키 복합 FK용 |
| CHECK 교체 | `data_key_status_check`(+`retiring`·`retired`), `data_key_created_by_check`(+`server`) | |
| 인덱스 | `data_key_tenant_active` UNIQUE(tenant_id,purpose) WHERE tenant·active | |
| 권한 | `data_key` bz_app SELECT 테이블→열 단위(`wrapped_kek` 제외). bz_crypto는 테이블 단위 유지 | |
| 함수 교체 | `data_key_generation_check()` | tenant 행은 세대 검사 생략 |
| 함수 신규 | `tenant_key_ensure(uuid,text,uuid,bytea,smallint)` → (id, wrapped_kek, kms_key_version) | DEFINER, 현재 테넌트 = p_tenant 필수, active `tenant_kek` 버전 필수, `ON CONFLICT DO NOTHING` 후 active 행 반환. READ COMMITTED 전제, 결과가 비면 예외(리뷰 L-1). EXECUTE: bz_crypto·bz_jobs |
| 함수 신규 | `assert_dek_tenant(uuid,uuid,text)` | DEFINER, scope tenant·purpose field·active·같은 테넌트만. 기기 래핑 DEK 거부(옛 분기 없음). PUBLIC·앱 역할 EXECUTE 없음(트리거·DEFINER 내부 전용) |
| 함수 교체 | `assert_dek_owner(...)` | **전환기 분기**(아래) |
| 열 | `file_object.file_key_enc app.enc_blob` + CHECK `file_key_enc_dek`(봉투 dek_id = data_key_id, field type 9) | bz_app SELECT 테이블→열 단위(`file_key_enc` 제외), INSERT(file_key_enc) bz_app·bz_crypto |
| 함수 교체 | `file_dek_owner()` | tenant DEK 파일은 `file_key_enc` 필수, 옛 DEK 파일은 금지 |
| 함수 신규 | `sigreq_submit(bytea,uuid,jsonb)` | 서버 경로 오버로드: DEK·래핑본 생성 없음, `assert_dek_tenant`, 서명 JSON에 `file_key_enc`(hex). 감사 meta에 `path:'server'`(리뷰 L-2). EXECUTE bz_app |
| 감사 코드 | `audit.action_code` `tenant_key_create`·`tenant_key_rewrap`(schema §11-2), `tenant_key_status`(신규, 상태 전이용 — schema §11-2에 추가 필요) | 리뷰 M-1 |
| 트리거 신규 | `tenant_key_audit` AFTER INSERT OR UPDATE OF status, wrapped_kek, kms_key_version ON data_key WHEN scope='tenant' → `app.tenant_key_audit()` | DEFINER, 테넌트 체인에 `audit.append`(actor system, purpose=용도, meta=KEK 버전·상태만, 키 값 없음). 경합에서 진 `tenant_key_ensure`는 INSERT가 없어 감사도 없음. 앱 역할 EXECUTE 없음 |

KEK 버전 결정(SE-03 미결 2): 용도는 `tenant_kek` **하나**. KEK 하나가 field·index 키를 래핑하고 KEK 문맥 purpose(`tenant_dek`·`tenant_index`)로 가른다. DB purpose 값은 `TENANT_KEY_DB_PURPOSE`(field·index)와 같다. SE-06 저장소 구현 때 `TenantKeyRecord`에 `kmsKeyVersion`을 더하고, `ref.kms_key_version`의 `tenant_kek` 행은 jobs bootstrap(totp 행과 같은 방식)이 넣어야 한다.

## 전환기 분기 — **SE-06 뒤 제거**(Master 결정 2026-11-27; 늦어도 SE-20·0035)
- 기존 트리거(0005 customer·계좌·파일, 0007 claim·claim_party·signature, 0023)는 계속 `assert_dek_owner`를 부른다. 교체판은 DEK가 `scope='tenant'`면 `assert_dek_tenant`로 넘기고, 아니면 0017 규칙(소유자·테넌트·active·세대 active)을 그대로 쓴다. → 브라우저 암호화 경로·back/api 테스트가 그대로 돈다.
- 옛 `sigreq_submit(bytea,uuid,int,jsonb,jsonb)`(고객 브라우저 래핑) 유지.
- **v2 done_when과의 차이(Master 확인 필요)**: v2 행은 "기기 래핑 DEK로 쓰기 시도는 `assert_dek_tenant`가 거부"다. `assert_dek_tenant` 함수 자체는 거부한다(테스트). 그러나 디스패치 지시("옛 분기 유지·pnpm verify exit 0")에 따라 기존 트리거 경로의 기기 래핑 DEK 쓰기는 아직 허용된다. 트리거를 `assert_dek_tenant`로 바로 바꾸면 back/api 테스트 약 14개 파일과 현 브라우저 경로가 깨져 파일 영역(back/db) 밖 수정이 필요하다. Master 결정: 분기는 유지하고 **SE-06 전환 뒤 제거**한다. 제거는 `assert_dek_owner`를 `assert_dek_tenant` 위임만 남기는 교체이고, 그때 `m9-tenant-keys.test.ts`의 "전환기" 케이스 기대값을 거부(P0001)로 뒤집는다.

## 롤백 불가 지점
- 앞으로만 적용(down 없음). 되돌리려면 새 마이그레이션이 필요하다.
- `scope='tenant'` 행이 한 건이라도 생기면 `owner_user_id`·`generation` NOT NULL 복원, status·created_by CHECK 원복이 불가(행 삭제 필요 — 그 DEK를 참조하는 암호문·파일이 있으면 FK로 삭제 불가, 데이터 손실).
- `file_key_enc`가 채워진 파일이 생기면 열 DROP은 파일 키 소실 = 파일 본문 복호 불가.
- `ref.kms_key_version`에 `tenant_kek` 행이 생기면 purpose CHECK 원복 불가.
- 열 단위 GRANT 전환(data_key·file_object)은 되돌릴 수 있으나 되돌리면 bz_app이 `file_key_enc`를 읽게 되어 불변식 테스트가 실패한다.

## 검증
- `pnpm verify` exit 0 (Test Files 189 passed / 5 skipped, Tests 2359 passed; erd:check 포함, M-1·L-1·L-2 반영 후 재실행)
- `vitest back/db/test/m9-tenant-keys.test.ts` 13 passed(감사 3종·체인 순번 연속·sigreq path 포함)
- 실 PG(`BZ_PG_URL`): **미검증** (로컬에 PG·docker 없음). CI postgres 잡에서 확인 필요.

## 남은 이슈
- 감사 코드 `tenant_key_status`는 schema §11-2 목록에 없다 → architect가 schema에 추가(이 TASK는 schema 쓰기 영역 아님).
- 인계(리뷰): SE-06/SE-09 `file_object.owner_only_crypto`(0005) 때문에 bz_crypto는 파일 소유자 본인 것만 `file_key_enc`를 읽음 — 서버 복호 경로 열 때 재검토. SE-06: `ENC_FIELD_TYPE_IDS`에 9 `file_key`, `TenantKeyRecord.kmsKeyVersion`, `tenant_kek` 상수·bootstrap 행. SE-13: bz_jobs data_key 읽기·UPDATE 정책(재래핑 시 `tenant_key_rewrap` 감사는 트리거가 자동 기록, 테넌트 컨텍스트 필요).
- bz_jobs의 data_key 읽기 권한(KEK 재래핑 SE-13)은 그 TASK에서.
