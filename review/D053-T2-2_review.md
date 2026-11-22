# D-053 T2-2 반박 검토(G1): 청구서 전달 기록(FN-065, N19 부분 확정)

- 대상(미커밋): `back/db/migrations/0020_m9_claim_transmission.sql`, `back/db/test/{m9-delivery.test.ts,fixtures-m9.ts}`, `back/api/src/adapters/delivery/**`, `back/api/src/modules/delivery/**`, `back/api/src/{app,audit}.ts`, `back/api/test/delivery.test.ts`, `back/api/openapi.json`, `docs/api/{delivery,README}.md`, `docs/erd/*`, `tooling/erd/groups.json`, `tooling/docs-api-check`, `front/web/src/platform/api/generated.ts`(재생성), `code/D053-T2-2.md`. 같은 트리에 있는 front/web/src/**(generated 제외), tooling/eslint, plan/log는 R39b 작업이라 범위 밖이다.
- 기준: D-053(T2-2 행, N19, G1~G5), N28-연계, D-034, AGENTS §8, 0007(claims·claim_target·via_claim_write·owner_visible/owner_writable), 0016~0018 관례(DEFINER search_path, bz_owner 소유, REVOKE PUBLIC, 적용된 마이그레이션 불변), `back/db/test/invariants.ts`, `plan/schema.md` §4(1107 "관리자는 비민감 열람 가능", 129 "자식에 owner_scope 상속", 1147 "#26 명령별 RESTRICTIVE 분리").
- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용), 2026-11-22

## 판정: **FAIL** (High 0, Medium 4)
보안 경계는 통과했다. DEFINER 트리거로 다른 테넌트나 남의 청구에 쓰는 경로는 없다. 다만 0020가 "DB가 강제한다"고 적은 규칙 두 가지가 실제로는 지켜지지 않는다(M1 대상 상태 우회, M3 폐기된 양식이면 기록 불가). 멱등 계약도 실제 동시 요청에서 깨진다(M2). 0020는 아직 어디에도 적용되지 않았으므로 지금 같은 파일에서 고치는 비용이 가장 작다. via_claim_write 결함(VW)도 0020의 읽기 정책 계약을 무력화하므로 함께 고칠 것을 권한다.

## 실행 검증
- `npx vitest run back/db back/api --testTimeout=60000 --hookTimeout=180000`: 71파일 통과, 3 skipped. **688 통과**, 8 skipped(EXIT 0). coder 보고와 같다. front 워커와 부하가 겹쳤지만 타임아웃은 없었다.
- `pnpm --filter @bozone/{api,db,web} typecheck`: 통과. `npx eslint`(delivery 모듈·어댑터, app·audit, delivery.test, m9-delivery, fixtures-m9): 오류 0. `npx prettier --check`(변경 파일): 통과.
- `npx vitest run tooling/docs-api-check tooling/erd`: 13/13.
- codegen 일치(G4): 임시 config로 `rtk-query-codegen-openapi`와 prettier를 다시 돌려 `generated.ts`와 비교했다. **동일**하다. 임시 파일은 즉시 지웠다.
- characterize(`back/api/test/characterize/**`): 변경 0(G3).
- 재현: 스크래치 임시 vitest(PGlite, db harness·fixtures)로 돌렸고 끝난 뒤 삭제했다. 결과는 각 항목에 적었다.
- 확인하지 못한 것: 실 PG의 READ COMMITTED 동시성은 로컬 금지라 추론만 했다(PGlite는 단일 연결).

## 중점 항목 판정
| # | 항목 | 판정 |
|---|---|---|
| ① | DEFINER가 다른 테넌트나 남의 대상·청구를 바꾸는 경로 | **통과**. 아래 Info 1 |
| ② | 집계·version 정합성과 경합 | 집계는 **통과**(청구 행 잠금으로 직렬화된다). 단 M1(우회로 생기는 집계)·L1(취소 경합)이 있다 |
| ③ | request_no 멱등과 오라클 | 다른 대상·사용자에게 내용은 새지 않는다. "키가 테넌트에 있다"는 사실만 드러난다(L3). 동시 재생은 M2 |
| ④ | 증빙 파일 우회 | **통과**. 남의 파일, 삭제된 파일, 다른 용도, 다른 테넌트 파일, 없는 파일 모두 거부된다(테스트와 재현) |
| ⑤ | 종결 불변·DELETE 없음·GRANT 열 | **통과**. INSERT 열 목록에 status·attempt·retry_of_id·completed_at·시각이 없다. UPDATE는 status만, DELETE 권한은 없다 |
| ⑥ | 유예(loss_pending) 중 기록 허용 | **타당**. 암호문이나 DEK를 새로 쓰지 않고, 증빙 신규 업로드는 기존 423 규칙이 막는다 |
| ⑦ | 결과 기록은 claim.write(MFA 불요), 전송 시작은 claim.send+MFA | **타당**. Info 4 참고 |

## 지적

### Medium
**M1. 대상 상태를 전송 기록 없이 직접 바꿀 수 있다. 이렇게 바뀐 상태로 청구 집계까지 만들어진다.** `0007:635`(`GRANT UPDATE (..., status) ON app.claim_target TO bz_app`), `0020:9`·`133`
- 원인: 0020는 대상 상태가 전송 기록을 따라 움직인다고 적었다(헤더 "DB가 강제하는 것"). 그러나 bz_app에는 0007의 `claim_target.status` UPDATE 권한이 그대로 남아 있다. `claim_target_guard`는 전이 표만 확인하고, 누가 바꾸는지는 보지 않는다.
- 재현(스크래치): sending 청구에서 planner(bz_app)가 `update app.claim_target set status=` `queued` → `sending` → `delivered`를 실행하면 **모두 성공**한다. 전송 기록은 0건이다. 그 대상에는 이후 기록할 수 없다(`target is delivered`). 다른 대상이 failed로 끝나면 청구가 **partially_failed**로 집계된다. 기록이 없는 성공이 집계에 들어간 것이다.
- 영향: 지금 API에는 이 경로를 쓰는 코드가 없다(`sensitive`의 document_ready는 bz_crypto). 그러나 SQL 한 줄 실수나 향후 코드가 DB 불변식을 조용히 깬다. 기록 없는 "전달 완료"는 감사 추적에서도 빠진다.
- 수정 제안(0020 안에서): `REVOKE UPDATE (status) ON app.claim_target FROM bz_app, bz_jobs;`. 0007 주석의 "대상 집계(jobs)"는 0020 트리거가 대신한다. bz_crypto의 document_ready 경로는 유지한다. 회귀 테스트: bz_app의 대상 status UPDATE가 42501로 거부되는지 확인한다.

**M2. 같은 requestNo의 동시 요청은 200 replayed가 아니라 409 `target_not_sendable`(또는 `claim_not_sending`)을 받는다.** `service.ts:92-115`, `repo.ts` `insertQueued`
- 원인(실 PG 추론): BEFORE INSERT 트리거(`claim_transmission_guard`)는 ON CONFLICT 판정보다 **먼저** 실행된다. T1이 대상 행을 `FOR UPDATE`로 잠근 동안 T2는 `findByRequestNo`에서 아무것도 보지 못하고(T1 미커밋) INSERT로 들어간다. T2의 guard는 같은 대상 잠금을 기다린다. T1이 커밋하면 대상은 `delivered`이므로 guard가 `required` 예외를 낸다. `ON CONFLICT DO NOTHING` 후 재조회하는 분기에 도달하지 못한다. 단건 재시도(순차)는 정상이다.
- 영향: `code/D053-T2-2.md`와 `docs/api/delivery.md`가 약속한 "동시 요청도 같은 결과" 계약이 깨진다. 네트워크 재시도나 더블 탭에서 사용자는 "기록할 수 없는 상태"를 보지만, 실제로는 기록이 성공한 상태다.
- 수정 제안: 트랜잭션 첫머리(`targetOf` 앞)에서 `select pg_advisory_xact_lock(hashtextextended(${tenantId} || ':' || ${requestNo}, 0))`로 같은 키를 직렬화한다. 그러면 뒤 요청의 `findByRequestNo`(READ COMMITTED 새 스냅숏)가 앞 행을 보고 replay한다. 다른 방법으로, guard 예외가 나면 같은 트랜잭션 밖에서 `findByRequestNo`를 다시 조회해 같은 내용이면 replay해도 된다. 실 PG 잡(`pg-real`)에 동시 2건 테스트를 추가하는 것을 권한다.

**M3. 대상의 양식(`form_layout`)이 `retired`가 되면 그 대상의 상태를 더 바꿀 수 없다. 결과 기록이 항상 409이고, 청구는 sending에 멈춘다.** `0007:402-407`(`claim_target_guard`가 모든 UPDATE에서 "게시된 양식"을 다시 확인한다), `0020:133`
- 재현(스크래치): sending 청구의 대상에 `LAYOUT_NL`(published)을 두고 운영자가 `published → retired`로 바꾼다(0007 `freeze_published`가 허용하는 정상 전이). 이후 `claim_transmission` INSERT는 `P0001 form layout … does not fit this claim/insurer`로 거부되고, API는 409 `delivery_rule`을 낸다. 빠져나가는 길은 청구 취소뿐이다.
- 영향: 양식 새 버전 발행과 옛 버전 폐기(D-017 seed import)는 정상 운영 절차다. 그때 문서가 이미 나간 청구들의 결과 기록이 전부 막힌다. 0007에서는 이 경로가 살아 있지 않았는데, 0020가 문서 생성 뒤 대상 UPDATE를 실제 경로로 만들었다.
- 수정 제안(0020에서 `CREATE OR REPLACE FUNCTION app.claim_target_guard`, 적용된 0007 파일은 고치지 않는다): 양식 확인은 `TG_OP = 'INSERT' OR NEW.form_layout_id IS DISTINCT FROM OLD.form_layout_id`일 때만 한다. 양식 변경은 이미 draft에서만 되므로 의미는 같다. 회귀 테스트: 양식 retire 뒤 결과 기록이 201인지 확인한다.

**VW. 0007 `via_claim_write`(claim_target·claim_attachment)가 SELECT에도 걸린다. owner·admin은 남의 청구의 대상, 문서, 전송 기록, 첨부를 볼 수 없다.** `0007:551-553`·`562-564`. 판정은 아래 별도 절.

### Low
- **L1. guard가 청구 행을 잠그지 않는다.** `0020:83`. 결과 기록과 `sending → canceled`(transitionClaim)가 동시에 일어나면 "청구 canceled + 대상 delivered(기록 있음)"가 남는다. rollup은 청구가 sending이 아니면 조용히 끝난다. 무결성 위반은 아니고 표시가 어긋날 뿐이다. 수정 제안: guard에서 `SELECT … FROM app.claim … FOR UPDATE`로 잠근다. 잠금 순서는 대상 → 청구이고, rollup도 같은 순서라 교착이 생기지 않는다. 만약 FOR SHARE를 쓰면, 두 트랜잭션이 SHARE를 잡은 뒤 둘 다 rollup의 FOR UPDATE로 올리려 해 **교착**이 생기므로 쓰지 않는다.
- **L2. guard가 RLS WITH CHECK보다 먼저 실행된다(BEFORE 트리거).** 그래서 쓰기 권한이 없는 같은 테넌트 구성원에게 P0001 문구로 청구·대상 상태가 드러난다. 재현: admin이 남의 canceled 청구 대상에 INSERT하면 `claim is canceled (start sending first)`, sending이면 42501이다. API는 `targetOf`(RLS)에서 먼저 404를 내므로 지금은 막혀 있고, DB 직접 접근에서만 드러난다. 수정 제안(선택): guard 첫머리에서 `app.owner_writable(cl.owner_user_id)`가 아니면 42501을 낸다. `app.current_user_id()`는 GUC라 DEFINER 안에서도 호출자를 가리킨다.
- **L3. request_no 존재 오라클과 선점.** 테넌트 전체 UNIQUE라서 보이지 않는 남의 키는 409 "이미 사용된 requestNo"가 된다. 키가 존재한다는 사실 말고는 드러나지 않는다. 클라이언트 키가 예측 가능하면 같은 조직 구성원이 선점(DoS)할 수 있다. 수정 제안: T2-5에서 `crypto.randomUUID()` 계열을 강제하고 docs에 적는다. 아니면 유일성을 `(tenant_id, recorded_by_user_id, request_no)`로 좁힌다.
- **L4. 오류 매핑이 예외 문구의 부분 문자열(`'required'` 등)에 기대고 있다.** `service.ts:34-47`. 문구가 바뀌면 조용히 `delivery_rule`로 떨어진다. 수정 제안: guard에서 `USING ERRCODE`(사용자 정의 SQLSTATE)나 `HINT`/`CONSTRAINT`에 코드를 실어 매핑한다. R30 `mapPgError` 때 정리해도 된다.

### Info
1. **DEFINER 3개: 통과.** 소유자 bz_owner, `prosecdef`, `search_path=pg_catalog, pg_temp`이고 bz_app·bz_jobs EXECUTE는 false다(재현: bz_app이 `claim_delivery_rollup` 호출 → 42501). 다른 테넌트 차단도 확인했다. guard의 `claim_target … FOR UPDATE`는 bz_owner의 UPDATE 정책(tenant_isolation)을 타므로 현재 테넌트 행만 잡는다. TA 세션에서 `tenant_id=TB`와 TB 대상으로 넣거나, `tenant_id=TA`와 TB 대상으로 넣으면 둘 다 `target … not found`다. 구분되는 문구가 없어 오라클도 없다. AFTER 트리거는 RLS WITH CHECK를 통과한 행에서만 돌고, 대상·청구 UPDATE도 tenant_isolation 안에서만 된다. bz_owner `internal_read`(USING true)는 교차 테넌트 SELECT를 허용하지만, 조회 키(대상·청구 id)는 이미 현재 테넌트로 확인된 값이다.
2. **집계 경합: 통과(추론).** rollup은 `claim … FOR UPDATE` 뒤에 VOLATILE 함수의 새 스냅숏으로 대상을 센다. 그래서 두 대상을 동시에 기록해도 뒤 트랜잭션이 앞 트랜잭션 결과를 보고 집계한다. 대상 잠금은 서로 다르고 청구 잠금이 두 번째라 교착도 없다. version은 rollup UPDATE에서 1 오른다(재현: sending v1 → sent v2). 응답에는 청구 version이 없으므로 T2-5는 기록 뒤 청구 쿼리를 무효화해야 한다(재시도 시 `transitionClaim`의 version).
3. 이력의 `db_role`은 `bz_owner`, actor는 기록자다(재현). 집계 전이를 구분하는 데는 오히려 유용하지만 docs에 한 줄 적어 둘 것을 권한다.
4. ⑦ MFA: `delivered`로 기록하면 청구가 `sent`(종결)로 갈 수 있다. 그래도 서버가 아무것도 보내지 않는 수기 사실 입력이고, 되돌리는 길(재청구 A03)이 있으며 감사가 남는다. claim.write로 두는 판단을 수용한다. T2-5에 "발송 완료로 기록" 확인 대화상자를 두기를 권한다.
5. 집계 의미: delivered와 canceled가 섞이면 `sent`, failed와 canceled가 섞이면 `failed`다. 지금은 취소 API가 없어 도달할 수 없다. 자동 채널을 들일 때 "취소 포함 시 partially?"를 결정해야 한다.
6. 증빙 파일은 "청구 소유자의 claim_attachment 파일"이면 다른 청구의 첨부도 쓸 수 있다. 파일 본문 업로드 여부는 확인하지 않는다(파일 모듈 관례와 같다). 문서의 live 판정은 `claim_document`의 superseded·invalidated만 보고 `file_object.deleted_at`(0018 파기)은 보지 않는다. 결과 기록은 사실 입력이므로 수용한다.
7. 테스트 공백: owner·admin 읽기 가시성 단언이 없다(있었다면 VW를 잡았을 것이다). 동시 재생과 양식 retire 테스트도 없다. 격리 API 테스트의 "같은 requestNo를 다른 테넌트가 씀" 주석에 해당하는 단언도 없다.

## via_claim_write 판정 (추가 조사)
- **결함이고 의도가 아니다.**
  - `plan/schema.md:1107`: owner_scope에서 owner·admin은 "비민감 열람 가능"이다.
  - `:129`: 자식 테이블은 같은 패턴을 상속한다.
  - `:1147`(#26): 쓰기 제한은 "INSERT/UPDATE/DELETE를 명령별 RESTRICTIVE로 분리해 **SELECT 정책을 깨지 않게**" 하라고 적혀 있다.
  - 같은 0007의 `claim_party`·`signature_request`는 이미 명령별로 나뉘어 있다(`via_claim_ins/upd/del`). 대상과 첨부만 `FOR` 없이(ALL) 만들어졌다. RESTRICTIVE ALL의 USING은 SELECT에도 AND로 붙는다.
  - 0020 `via_claim_read`는 "가시성은 청구와 같다(owner_visible)"를 의도했지만, 하위 조회가 claim_target RLS를 거치면서 이 의도가 무력화된다. 이 의도를 바꾼 결정(D-0xx)은 찾지 못했다.
- 재현(스크래치, sending 청구 + 전달 기록 1건): 아래 표의 값은 각 역할에 보이는 행 수다.

  | 역할 | 청구 | 대상 | 문서 | 전송 기록 |
  |---|---|---|---|---|
  | planner·assistant | 1 | 2 | 2 | 1 |
  | owner·admin | 1 | **0** | **0** | **0** |

  첨부: 픽스처 CLA에서 planner는 1건을 보고 owner·admin은 **0건**을 본다. API로 보면 owner·admin의 `GET /claims/{id}` targets가 `[]`, 목록의 `targetCount`가 0, `getClaimDelivery`가 `total:0`이 된다. 청구 상태와 모순되는 응답이다.
- 수정 검증(같은 스크래치 DB): `via_claim_write`를 지우고 `via_claim_ins`(INSERT WITH CHECK), `via_claim_upd`(UPDATE USING+WITH CHECK), `via_claim_del`(DELETE USING)로 나눈 결과는 다음과 같다.
  - owner·admin의 대상·문서·전송 기록이 각각 2·2·1로 planner와 같아졌다.
  - owner의 대상 UPDATE는 **0행**, owner·admin의 전송 기록 INSERT는 **42501**로, 쓰기 제한은 그대로다.
- 노출 위험: 대상(보험사·팩스 스냅숏·상태), 문서·첨부 메타(파일 id·해시)는 비민감이다. 본문은 암호문이고 복호화는 bz_crypto 소유자 전용이라 새로 열리는 민감 경로가 없다. characterize에는 owner·admin 대상 단언이 없어 G3 교체가 필요 없다(확인).
- **권고: 0020에 포함한다.**
  1. 0020는 아직 어디에도 적용되지 않았다. G2는 적용된 파일만 고치지 못하게 한다.
  2. 0020 자신의 `via_claim_read`(owner_visible) 계약이 이 수정에 기대고 있다.
  3. D-053이 정한 번호 순서(T2-2 → T2-3)를 흔들지 않는다.

  0020에 `claim_target`·`claim_attachment` 두 표 모두 `DROP POLICY via_claim_write` 후 명령별 3개 정책을 넣고, 헤더에 "0007 via_claim_write 분리(#26 패턴)"를 적는다. 테스트로 m9-delivery(또는 m5-claims)에 "owner·admin은 대상·문서·전송 기록·첨부를 보지만 쓰지 못한다"를 추가한다. 별도 0020으로 나누는 것은 Master가 추적성을 더 중시할 때의 대안이다. 이 경우 T2-3이 0021로 밀린다.

## 수정 요청 요약 (재검토 범위)
1. (필수) M1: 0020에서 `REVOKE UPDATE (status) ON app.claim_target FROM bz_app, bz_jobs` + 42501 회귀 테스트.
2. (필수) M3: 0020에서 `claim_target_guard` CREATE OR REPLACE(양식 확인은 INSERT 또는 form_layout_id 변경 시에만) + 양식 retire 뒤 기록 201 테스트.
3. (필수) M2: 요청 키 advisory lock(또는 guard 예외 뒤 재조회 replay). docs와 코드 주석의 동시성 문구를 실제 동작에 맞춘다.
4. (필수 권장) VW: 0020에 claim_target·claim_attachment `via_claim_write` 명령별 분리 + owner·admin 가시성 테스트. `docs/api/delivery.md:16` 가시성에 owner·admin 열람을 명시한다.
5. (선택) L1 guard 청구 `FOR UPDATE`, L2 guard 선행 writable 검사, L3 키 생성 규칙 문서화, L4 SQLSTATE 매핑.

## 재검토 — 2026-11-22

### 판정: **FAIL(경미)**. 차단 사유는 db typecheck 오류 1줄뿐이고, 고치면 PASS다
- 차단: `back/db/test/m9-delivery.test.ts:24` `type Role = 'bz_app' | 'bz_crypto'`인데, 새 M1 테스트(258행)가 `'bz_jobs'`를 넘긴다. 그래서 `pnpm --filter @bozone/db typecheck`가 **TS2345로 실패**한다. vitest는 타입을 지우고 돌아서 통과하지만, pre-push typecheck 게이트에서 막힌다. 수정: `type Role = 'bz_app' | 'bz_crypto' | 'bz_jobs'`(`inTenant`의 AppRole이 bz_jobs를 받는다). 재검토는 이 typecheck 통과 확인만 하면 된다.
- 내용 수정(M1·M2·M3·VW·L1·L4)은 모두 타당하다. 새 노출이나 새 회귀는 없다.

### 실행 검증
- `npx vitest run back/db back/api --testTimeout=60000 --hookTimeout=180000`: 71파일 통과·3 skipped, **693 통과**·8 skipped(EXIT 0). 이전 688에서 5건 늘었다.
- typecheck: `@bozone/api`·`@bozone/web` 통과, **`@bozone/db` 실패(위 1건)**.
- eslint(delivery 모듈·어댑터·delivery.test·m9-delivery·m5-claims·fixtures-m9): 0. prettier(변경 파일·delivery.md): 통과.
- `tooling/docs-api-check`·`tooling/erd`: 13/13. openapi와 generated.ts는 변경이 없다(계약 불변, coder 보고와 같다). characterize 변경 0.

### 항목별 확인
- **M1(REVOKE UPDATE(status) bz_app·bz_jobs): 해소.** API에서 대상 상태를 바꾸는 곳은 `sensitive`(bz_crypto, document_ready)뿐이고 bz_jobs 사용처는 0이다(grep). 전송 기록 트리거는 bz_owner(소유자)로 UPDATE하므로 영향이 없다.
  - **m5-claims 변경 판정: 정당한 교체이고 G3 위반이 아니다.** G3는 `back/api/test/characterize/**`에만 적용된다. 이 파일은 db 단위 테스트다. 게다가 전이 표 단언(pending→sending 거부 P0001, pending→document_ready·document_ready→queued 허용)은 그대로이고, 실행 역할만 바뀌었다. bz_app·bz_jobs의 42501 단언이 더해져 오히려 강화됐다. 이전 `queued` 단계를 bz_jobs로 돌린 근거는 0007 주석 "대상 집계(jobs)"였는데, 그 역할을 0020 트리거가 대신하므로 근거가 사라졌다.
  - 잔여(Info): bz_crypto는 여전히 `UPDATE(status)`를 가진다. 그래서 청구 소유자 본인의 민감 경로 세션이 직접 SQL로 document_ready→queued→…→delivered를 할 수 있다(m5 테스트가 queued까지 성공으로 보여 준다). API 코드에는 그런 경로가 없다. 막으려면 claim_target에 INVOKER 트리거 하나를 두는 방법이 있다. bz_crypto가 document_ready 이외로 바꾸면 거부하고, 전송 기록 트리거 안에서는 current_user가 bz_owner라 통과한다. 다음 마이그레이션에서 검토할 일이다.
- **M2(advisory lock): 해소(추론).** `lockRequest`가 `targetOf` 앞, 트랜잭션 첫머리에 있다. 키는 `hashtextextended('bz:delivery-req:'||tenant||':'||requestNo, 0)`로 테넌트를 포함하므로 테넌트 사이 간섭이 없다. READ COMMITTED에서 뒤 요청은 잠금을 얻은 뒤 `findByRequestNo`의 새 스냅숏으로 앞 행을 보고 replay한다. 탐침 트리거 테스트는 잠금 보유와 순차 replay를 고정한다. 실제 대기는 실 PG에서만 확인할 수 있고, `pg-real`에 동시 2건 테스트를 넣는 것은 선택이다. docs 문구도 실제 동작과 맞다.
- **M3(guard 교체): 해소, 약화는 1점(Low, 아래 R-L1).** 0007 본문과 diff하면 양식 확인 조건 한 줄만 다르다(나머지는 바이트 단위로 같다). 0008~0018에서 이 함수를 교체한 적이 없어, 다른 변경이 되돌아가는 일도 없다(grep). `CREATE OR REPLACE`라 소유자(bz_owner)·ACL·트리거 연결·search_path가 유지된다.
- **VW(명령별 분리): 해소. 새 노출 없음.**
  - 새로 보이는 범위는 같은 테넌트 owner·admin뿐이다(`owner_visible`). 배정되지 않은 assistant나 다른 planner는 여전히 0행이다. 다른 테넌트는 테스트에서 0으로 확인됐다.
  - 열리는 열은 모두 비민감이다. claim_target(보험사·양식·팩스 스냅숏·상태), claim_attachment(file_id·종류·순서·업로더·삭제 시각), 그에 딸린 claim_document 메타(파일 id·해시)다. 본문은 암호문이고 복호화는 bz_crypto 소유자 전용이라 schema §4 "관리자는 비민감 열람, 복호화 불가"와 맞다.
  - 쓰기 제한은 그대로다. INSERT·UPDATE·DELETE 각각에 `owner_writable`이 붙는다(0007 ALL 정책의 쓰기 의미와 같다). 테스트로 owner의 UPDATE 0행, admin 기록 거부, API owner 403을 확인했다. bz_crypto `owner_only_crypto`는 바뀌지 않았다.
- **L1(청구 FOR UPDATE, 대상 → 청구): 해소.** rollup, `sensitive`(대상 → 청구), transitionClaim(청구만, 대상을 건드리지 않음)과 잠금 순서가 맞아 교착 경로가 없다.
- **L4(SQLSTATE BZD01~08): 해소. 충돌 없음.** 저장소 안 사용자 정의 SQLSTATE는 이 8개뿐이다(그 밖에는 42501·P0002). TS 쪽 사용처도 delivery service 하나다. 매핑은 BZD03 → 404, BZD08 → 409 delivery_rule로 적절하다. 모르는 P0001도 409로 두어 이전 동작을 유지한다. Info: SQL 표준은 첫 글자 A~H 클래스를 표준 예약으로 둔다. `BZ`는 현재 정의된 클래스가 아니라 실제 문제는 없다. 다음에 코드를 더 만들 때는 구현 정의 범위(I~Z 시작, 예: `ZD001`)를 고려할 수 있다.
- L2·L3 메모 처리, delivery.md 가시성·키 생성 문구: 확인했다.

### 새 지적
- **R-L1(Low, 권장). guard 교체가 0007의 "document_ready 시점 양식 재확인"을 없앴다.** `0020:173`. 0007은 대상의 모든 UPDATE에서, pending→document_ready(bz_crypto)도 포함해 "청구 템플릿에 맞고 게시된 양식"인지 다시 확인했다. 지금은 그 확인이 INSERT와 양식 변경 때만 일어난다. 그래서 ① draft나 signed 동안 양식이 retired된 청구도 옛 양식으로 문서를 만들고 document_ready가 된다(이전에는 거부되어 재선택·재서명을 강제했다). ② DB 권한상 bz_app이 draft에서 `claim.template_id`를 바꿔도 대상 양식과 템플릿의 불일치를 document_ready에서 잡지 못한다. API PATCH는 템플릿을 바꾸지 않으므로 지금 도달할 수 있는 길은 ①뿐이다. 주석의 "의미 같음"도 정확하지 않다. 수정 제안: 조건을 `TG_OP = 'INSERT' OR NEW.form_layout_id IS DISTINCT FROM OLD.form_layout_id OR (OLD.status = 'pending' AND NEW.status = 'document_ready')`로 바꿔 문서 생성 시점 확인을 되살리고 주석을 고친다. ①을 의도적으로 허용한다면(이미 서명한 내용 보존) 결정으로 기록한다(Master 판단).
- Info: M3 테스트가 공유 DB의 `LAYOUT_NL`을 retired로 바꾼다. 지금 파일에서는 뒤 테스트가 이 양식을 쓰지 않아 문제가 없다. 테스트 순서에 기대고 있으므로 새 양식 행을 만들어 쓰는 편이 안전하다.

### 수정 요청
1. (필수) `m9-delivery.test.ts:24` Role 타입에 `'bz_jobs'` 추가 → `pnpm --filter @bozone/db typecheck` 통과.
2. (권장) R-L1: document_ready 전이 때 양식 확인을 되살리거나, 허용 결정을 기록하고 주석을 정정한다.
