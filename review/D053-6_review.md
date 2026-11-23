# D053-6 반박(적대적) 검토 — 0024 서명 후 draft 내용 변경 시 서명 무효(D-054)

- 대상: 커밋 `60c09a1`(부모 `6e64389`, origin/main `dbe6900`), 브랜치 `worktree-agent-affc6b81a3e966d45`
  - `back/db/migrations/0024_m9_claim_content_signature_invalidation.sql`
  - `back/db/test/m9-claim-content.test.ts`(신규 17건), `back/db/test/m9-claim-values.test.ts`(단언 1개 교체)
  - `back/api/src/modules/claims/routes.ts`(PUT /claims/:id/targets 무변경 생략), `back/api/test/claims-sensitive.test.ts`(단언 교체 1 + 신규 1)
  - `code/D053-6.md`, `plan/decisions.md` D-054, `docs/erd/*`
- 기준: `review/D053-T2-1_review.md` ⑥·M2·Info-3, 0007 내용 잠금·열 GRANT, 0011 감사 가드, 0015·0018·0020·0023, `plan/decisions.md` G1·G3
- 검토자: code-reviewer(opus, 별도 워커, 코드 수정 없음) / 2026-11-23

## 판정: **PASS(조건부)** — 차단(High) 0건

우회 경로는 찾지 못했다. bz_app이 UPDATE할 수 있는 열(0007 열 GRANT)을 전수 대조했을 때 서명 대상 열은 모두 덮인다. 열 GRANT가 claim_party·claim_target의 claim_id·role·insurer_id 변경을 막으므로 "행을 다른 청구로 옮기는" 우회도 앱 역할로는 불가능하다. 상태 왕복(draft→X→draft)은 0007 `claim_after_status`가 전부 무효화하고, 상태와 내용을 한 UPDATE에서 함께 바꾸는 경로는 0007 내용 잠금이 거부한다. DEFINER 위생·RLS·감사(값 0)·G3 모두 문제없다.
조건(M1)은 **T2-4(문서 조립) 머지 전 결정**이 필요한 항목이다. 이번 커밋 머지를 막지는 않는다.

## 실행 검증
- `npx vitest run back/db back/api --testTimeout=60000 --hookTimeout=180000 --maxWorkers=2`(커밋 60c09a1, PGlite): **Test Files 80 passed | 4 skipped (84), Tests 811 passed | 14 skipped (825), EXIT 0**, 623초. 탐침 파일은 이 실행에 들어가지 않았다(84개 = 탐침 제외 수).
- 탐침 `back/db/test/zz-probe-d0536.test.ts` 단독 실행: **8/8 통과**(아래 P1~P8의 주장이 모두 관측대로임을 확인). 실행 후 삭제했다.
  - P1 line+template_id 변경 → 무효 / P2 첨부 추가·삭제 후 서명 유지(M1) / P3 jsonb `1`→`1.0` 서명 유지, 저장 텍스트 변경(Info-2) / P4 draft→awaiting_signature→draft 왕복 시 무효 / P5 대상 status만 바꾸면 청구 행 미잠금 / P6 같은 트랜잭션 DELETE+INSERT 동일 대상도 무효 / P7 앱 4역할 EXECUTE 0 / P8 bz_app의 claim_party.claim_id 변경 거부, 슈퍼유저로 옮기면 원 청구 서명 유지(L3)
- characterize: `git show --stat 60c09a1`에 `back/api/test/characterize/**` 없음.
- 로컬 PostgreSQL 미사용. 띄운 vitest는 모두 정상 종료됐고, 남은 프로세스는 0개다.

## 기준별 확인(통과)

### 1) 우회
- **대상 열 대조**: bz_app의 `app.claim` UPDATE GRANT(0007:613-616) = status, 서명 대상 12열 + values_enc, commitment_hash, memo, paid_amount_krw, paid_at, deleted_at. 0024 WHEN(0024:68-75)은 0007 `claim_before_update` 내용 잠금 13열(0007:295-302)에서 values_enc만 뺀 12열과 정확히 같고, values_enc는 0023이 맡는다. 빠진 열(commitment_hash·memo·paid_*·deleted_at·status)은 서명 문서 내용이 아니다. owner_user_id·source·reclaim_of_id는 bz_app UPDATE 권한이 없다. has_sensitive_values는 생성 열이다.
- **자식 테이블**: claim_party UPDATE GRANT(0007:626-628)에 claim_id·role·tenant_id가 없고, claim_target UPDATE GRANT(0007:635)에 claim_id·insurer_id가 없다. 따라서 `UPDATE … SET claim_id = 다른 청구`로 서명된 청구에서 행을 빼내는 경로는 앱 역할에 없다(0024는 NEW.claim_id만 무효화하므로, 이 GRANT가 넓어지면 우회가 된다 → L3). TG_ARGV 제외 열(created_at·updated_at, 대상은 status 추가)은 내용이 아니다. 제외 목록이 "빼는 목록"이라 새 열이 생기면 기본으로 서명 대상이 되는 설계도 안전한 쪽이다.
- **상태 왕복**: draft→awaiting_signature→draft, draft→signed→draft 모두 0007 `claim_after_status`가 전부 무효화·회수한다(탐침 P4). 상태+내용 동시 변경은 `NEW.status <> 'draft'`면 0007이 P0001, X→draft면 claim_after_status가 처리(0024 WHEN의 `OLD.status = 'draft'`로 겹치지 않음, 기존 테스트).
- **UPDATE 분할**: 각 UPDATE가 독립으로 IS DISTINCT FROM 비교를 하므로 A→B→A로 나눠도 첫 단계에서 이미 무효다. AFTER UPDATE에 열 목록(UPDATE OF)이 없어 BEFORE 트리거가 바꾼 열도 놓치지 않는다(0023의 UPDATE OF values_enc보다 강함).
- **0023과의 순서**: AFTER 트리거는 이름순(claim_after_content < claim_after_status < claim_after_values_enc). 결합 변경 시 0024가 먼저 전부 무효화하고 0023은 0건(대리 감사만) — 테스트로 고정돼 있다.
- **같은 트랜잭션 DELETE+INSERT 동일 행**도 무효(탐침 P6). 그래서 API의 무변경 생략이 필요하고, 구현돼 있다.

### 2) DEFINER 위생
- 함수 3개 모두 `SECURITY DEFINER SET search_path = pg_catalog, pg_temp`(pg_temp 명시 후순위), 소유자 bz_owner(DO 블록), `REVOKE EXECUTE … FROM PUBLIC`. 앱 4역할 EXECUTE 0(테스트 + 탐침 P7). 함수 본문은 app.·audit. 스키마를 모두 한정했고 내장 함수만 비한정이다.
- `claim_content_invalidate`의 p_claim은 항상 호출자가 RLS(tenant_isolation + owner_writable RESTRICTIVE)를 통과해 쓴 행의 claim_id다. 자식 FK가 (tenant_id, claim_id)라 테넌트를 넘지 않는다. 쓰기가 0행이면 트리거도 돌지 않는다(owner 0행 테스트). 반환값이 없어 정보 노출도 없다.
- bz_owner 권한 사용: signature UPDATE(0007 internal_invalidate), signature_request UPDATE(internal_revoke), claim FOR NO KEY UPDATE(0007 internal_read + 0015 internal_customer_link). 새 정책·GRANT 없음. 권한 상승 없음: assistant가 할 수 있는 것은 이미 가능했던 "draft 복귀로 서명 무효화"와 같은 효과뿐이다.

### 3) 감사
- meta = {reason, source, op, fields(열 이름), invalidated, revoked}. 값·평문·암호문·이름 0(테스트가 평문 미포함을 단언). fields에 `rrn_enc`·`account_enc` 같은 **열 이름**은 들어가지만 값이 아니므로 허용 범위다.
- 0011 가드: p_tenant = 청구 tenant = 호출자 current_tenant(RLS로 보장), actor = app.current_user_id()라 가드와 맞는다. 무효·회수 0건이면 기록하지 않으므로 0018 파기 잡(테넌트 컨텍스트가 다를 수 있음)에서는 호출되지 않는다(서명 무효화·링크 회수를 먼저 함, 0018:176·223).
- 이중 감사: 결합 변경에서 0024 1행 + 0023 0행. 대리 작성일 때 0023의 delegate 감사가 따로 남는 것은 다른 사실(대리 민감 값 변경)이라 중복이 아니다.

### 4) 잠금·교착
- 청구 UPDATE 경로: UPDATE 자체가 이미 청구 행을 잠그므로 추가 대기 없음.
- 자식 경로: 자식 행 잠금 → 청구 FOR NO KEY UPDATE. 서명 삽입(0023 FOR SHARE)은 자식을 잠그지 않으므로 순환 없음. 자식 INSERT의 FK 검사(FOR KEY SHARE)는 NO KEY UPDATE와 호환.
- T2-4 문서 조립(`sensitive/index.ts` 대상 status UPDATE → 청구 status UPDATE): 대상 status만 바뀌면 diff가 비어 **청구를 잠그지 않는다**(탐침 P5). 청구 status 변경은 0024 WHEN 밖. 순서 변화 없음.
- 0018 파기 잡: 청구 FOR UPDATE를 먼저 잡고 같은 트랜잭션에서 0024가 다시 잠그므로 자기 교착 없음. 다른 트랜잭션과의 순서 역전은 L1.

### 5) PUT targets 무변경 생략
- 생략 조건 = draft AND want==have AND `app.owner_writable(owner_user_id)`. 쓸 권한이 없으면 기존 경로(삭제 0행 → INSERT RLS 위반 → 403)를 그대로 타며 테스트가 403을 고정한다. draft가 아니면 기존 경로(가드 P0001 → 409).
- 노출: have는 loadClaim이 이미 돌려주는 대상 목록과 같은 RLS 범위, want는 공개 ref 테이블이다. 생략 경로는 쓰기 없이 `cur`를 돌려주므로 새 정보가 없다.
- 기존과 같은 계산(양식 최신 게시본·팩스 스냅숏)을 want로 먼저 구한 뒤 INSERT에 재사용하므로 계산이 두 번 달라질 여지도 없다.

### 6) G3
- 바뀐 단언 2곳(`back/db/test/m9-claim-values.test.ts` 0023 commitment 테스트, `back/api/test/claims-sensitive.test.ts` "비민감 값 변경" 테스트)은 `back/api/test/characterize/**` 밖이다. `git show --stat`로 characterize diff 0을 확인했다. 두 단언 모두 약화가 아니라 D-054 새 동작을 고정하는 단언으로 교체됐고(유지 → "같은 값은 유지 + 바뀌면 무효 + 감사 meta 정확 일치"), 커밋 메시지·code 메모에 근거(D-054)가 있다. G3 저촉 없음.

## 지적

### Medium
**M1. 첨부(claim_attachment)와 "서명 문서가 실제로 읽는 원천"이 결정되지 않았다 — T2-4 머지 전 결정 필요**
- 사실: 0007 헤더(0007:5)는 "청구 내용·당사자·대상·**첨부**는 서명·문서가 덮는 내용"이라고 적고 첨부도 draft에서만 바뀌게 잠근다. 0024는 첨부를 뺐고 D-054는 "이번 범위 밖"이라고만 적었다(decisions.md D-054 영향 줄). 서명 후 draft에서 첨부를 추가·삭제(`deleted_at`)해도 서명이 살아 있다. `kind = 'id_card'`(신분증 사본) 첨부도 마찬가지다.
- 또 문서 조립(T2-4, 브라우저 PDF)은 아직 구현 전이고, 어떤 원천을 읽을지 정해져 있지 않다. PDF가 `app.customer`·`app.customer_bank_account` 같은 **스냅숏이 아닌 원천**(피보험 고객 레코드의 이름·연락처·주소, 고객 계좌)을 읽으면 그 수정은 0024가 전혀 보지 못한다.
- 영향: fax_bundle에 첨부가 들어가면 "서명자가 본 묶음"과 "전송된 묶음"이 달라질 수 있다. ⑥이 막으려던 분쟁 시나리오의 일부가 남는다.
- 재현: 탐침 P2 — draft 청구에 서명 1건 → `insert into app.claim_attachment (…, kind 'id_card', …)` → live 1 유지 → `update app.claim_attachment set deleted_at = now()` → live 1 유지.
- 권고(택1, D-054 보완 기록):
  - (a) 첨부를 서명 대상에 넣는다: `claim_attachment`에 같은 `claim_child_after_content('created_at')` 트리거(INSERT·UPDATE·DELETE). 고객 업로드(uploaded_by='customer')가 서명 흐름 안에서 생기는지 먼저 확인한다(awaiting_signature에서는 0007 가드가 막으므로 실제로는 draft 업로드뿐).
  - (b) 넣지 않는다면 근거(첨부는 증빙 자료이고 서명 문서는 청구서·동의서·위임장뿐)를 D-054에 적고, T2-4 요건에 "청구서·동의서·위임장은 첨부 목록·장수를 표시하지 않는다"와 "서명 후 첨부 변경은 감사(건수만)" 중 하나를 넣는다.
  - 어느 쪽이든 T2-4 요건에 **"서명 문서는 claim·claim_party·claim_target(+첨부 결정) 스냅숏만 읽고 customer·customer_bank_account 원천을 읽지 않는다"**를 명시한다.

### Low
**L1. 자식 행 → 청구 잠금 순서가 0018 파기 잡(청구 → 당사자)과 반대다**
- 0018은 청구 `FOR UPDATE OF c` → 당사자 UPDATE 순서이고, 0024는 당사자 행 잠금 → 청구 FOR NO KEY UPDATE 순서다. 같은 청구에서 사용자 트랜잭션의 당사자 UPDATE와 파기 잡이 겹치면 교착 탐지로 한쪽이 중단된다(code 메모가 인정한 "청구→당사자 vs 당사자→청구"와 같은 종류). 지금은 당사자를 쓰는 API가 없어 실제 발생 경로가 없다.
- 재현: PGlite는 단일 연결이라 재현 불가(분석). 실 PG에서 세션 A `begin; update app.claim_party set job_text='x' where claim_id=:id;`(트리거가 청구 잠금 대기 전 단계까지 진행) ↔ 세션 B 파기 잡이 청구를 먼저 잠근 상태면 B의 당사자 UPDATE와 A의 청구 잠금이 서로 기다린다.
- 권고: 당사자 쓰기 API를 만들 때 핸들러 첫머리에서 `select … from app.claim where id = $1 for no key update`로 청구를 먼저 잠그도록 요건화하거나, `claim_party_guard`(BEFORE)의 `assert_claim_draft`에서 잠금을 미리 잡는다. 파기 잡은 교착 시 재시도하는지 확인한다.

**L2. 민감 값 단독 변경(0023 경로)은 열린 서명 요청을 회수하지 않는다 — 두 경로의 규칙 비대칭**
- 비민감 변경은 pending·opened 링크를 회수하지만 values_enc 단독 변경은 그대로 둔다(신규 테스트가 `links: ['pending']`로 고정). API는 링크 발급 시 awaiting_signature로 바꾸므로 draft에 열린 링크가 남는 경로는 직접 SQL뿐이지만, DB 규칙으로는 비대칭이다.
- 재현: `m9-claim-content.test.ts` "민감 값만 바뀌면 0023 경로만" 테스트 그대로.
- 권고: 0023 함수에 같은 회수(또는 0024 WHEN에 values_enc 포함 + 0023은 commitment 증거만)로 맞추는 후속 TASK. ⑥ 원안의 "0023을 흡수"와 같은 방향이다.

**L3. 무효화 대상이 NEW.claim_id 한 쪽뿐이다 — 열 GRANT에 기대는 불변식**
- `claim_child_after_content`의 UPDATE는 `NEW.claim_id`만 무효화한다. 지금은 bz_app에 claim_id UPDATE 권한이 없어 안전하지만(0007:626·635), 0007 가드도 NEW 쪽만 draft 검사한다. 누가 GRANT를 넓히면 "서명된 청구에서 당사자·대상을 빼내기"가 조용히 가능해진다.
- 재현(탐침 P8): bz_app으로는 권한 오류로 거부된다(정상). 슈퍼유저 세션에서 `update app.claim_party set claim_id = :other where claim_id = :signed` 하면 :signed의 서명이 유지된다.
- 권고: UPDATE에서 `OLD.claim_id IS DISTINCT FROM NEW.claim_id`면 예외(또는 양쪽 무효화). 최소한 code 메모·테스트에 "claim_id UPDATE GRANT 없음" 불변식을 단언으로 고정한다.

### Info
- **Info-1** 잠금 실패의 fail-open: `claim_content_invalidate`는 청구 행을 못 찾으면(`c.id IS NULL`) 조용히 반환한다. bz_owner의 FOR NO KEY UPDATE는 0015 `internal_customer_link`(이름상 다른 용도의 정책)에 기대므로, 그 정책이 바뀌면 무효화가 조용히 꺼진다. 현재는 기존 테스트가 잡는다. 정책 주석에 0024 의존을 적거나 NOT FOUND를 예외로 바꾸는 것을 권한다(연쇄 삭제 경로는 서명 FK가 CASCADE가 아니라 서명 있는 청구에서 생기지 않는다).
- **Info-2** jsonb 수치 표기: `values` `{"a":1}` → `{"a":1.0}`은 jsonb 동등(IS NOT DISTINCT)이라 서명이 유지되지만 저장 텍스트는 `1.0`으로 바뀐다(탐침 P3). PDF가 values를 원문 표기로 찍으면 표기만 다른 문서가 나온다. T2-4에서 수치 포맷을 정규화하면 무시해도 된다.
- **Info-3** PUT targets "같은 목록"은 현재 ref 값(최신 게시 양식·보험사 팩스)으로 다시 계산한 결과와 비교한다. 서명 뒤 보험사 팩스나 양식 새 버전이 게시되면 같은 보험사 목록으로 저장해도 서명이 무효가 된다. 양식은 문서 내용이므로 맞고, 팩스 번호는 안전한 쪽이다. front 확인 문구(⑥ 후속)에 반영할 것.
- **Info-4** AFTER 트리거 이름순 의존(claim_after_content < claim_after_values_enc)은 결합 테스트가 고정한다. 새 AFTER 트리거를 추가할 때 이 순서를 깨지 않도록 0024 주석이 이미 설명하고 있다.
- **Info-5** 서명·링크가 없는 draft에서도 자식 행 쓰기마다 청구 행을 FOR NO KEY UPDATE로 잠근다. 같은 청구의 자식 쓰기가 직렬화되지만 청구 단위라 성능 영향은 무시할 수준이다.
- **Info-6** 테스트 공백(차단 아님): `line`·`template_id` 변경 무효화가 신규 테스트에 없다(탐침 P1로 동작 확인). 다음 손볼 때 열별 목록에 추가 권장.

## 권고 요약
1. (M1) 첨부 포함 여부와 "서명 문서 원천 = 스냅숏만"을 D-054 보완으로 결정·기록하고 T2-4 요건에 넣는다. T2-4 머지 전.
2. (L1) 당사자 쓰기 API를 만들 때 청구 행 선잠금을 요건화한다.
3. (L2) 0023 경로도 열린 링크를 회수하도록 맞추는 후속 TASK.
4. (L3) claim_id 변경 금지를 트리거나 불변식 테스트로 고정한다.
5. (Info-6) line·template_id 변경 테스트 추가.

## 탐침
- 임시 파일 `back/db/test/zz-probe-d0536.test.ts`(P1~P8)를 만들어 실행한 뒤 삭제했다(커밋 없음). 재현이 필요하면 각 지적의 "재현" 절차를 그대로 따른다.

---

## 재검토(5f09b63)

- 대상: 커밋 `5f09b63`(부모 `60c09a1`). 범위는 M1 (a)·L3·Info-6 반영분이다.
  - 0024: 첨부 트리거, claim_id 불변 검사
  - `back/api/src/modules/claim-files/routes.ts`: lockClaim, 같은 순서 PUT order 생략
  - 테스트: `m9-claim-content`, `claim-files`
  - 문서: D-054 보완, `code/D053-6.md`
- 검토자: code-reviewer(opus, 별도 워커, 코드 수정 없음) / 2026-11-23

### 판정: **PASS** (High 0건, Medium 0건)

앞 판정의 조건이던 M1은 (a)안으로 해소됐다. L3과 Info-6도 해소됐다. L1·L2는 D-054 보완에 후속 TASK로 기록됐으므로 조건으로 두지 않는다.

### 실행 검증
- 관련 테스트(`--maxWorkers=2`): **8파일, 103 통과 / 1 skip**
  - db: `m9-claim-content`, `m5-claims`, `m9-shred`, `m9-claim-values`
  - api: `claim-files`, `characterize/claim-files`, `idempotency/claim-attachments`, `claims-sensitive`
- 불변식·마이그레이션 테스트: `invariants`, `migrate`, `m9-audit-guard` **3파일, 33 통과**
- 임시 API 탐침 `back/api/test/zz-probe-d0536b.test.ts`(Q1·Q2)는 실행 후 삭제했다. 결과는 아래 3)·4)에 적었다.
- PGlite만 사용했다. 남은 vitest 프로세스는 0개다.

### 항목별 확인
1. **첨부 트리거와 감사**
   - `claim_child_after_content('created_at')`라서 page_order·kind·image_mode·deleted_at(소프트 삭제)·file_id·page_count·uploaded_by가 모두 내용으로 잡힌다. file_id·page_count·claim_id는 0007 가드가 원래 불변으로 막는다.
   - 감사 source가 `claim_attachment`(TG_TABLE_NAME)라서 다른 자식 테이블과 규칙이 같다. 채택은 타당하다.
   - 삭제 API는 소프트 삭제 뒤 번호를 다시 매긴다. 첫 UPDATE(`fields: ['deleted_at']`)에서 무효화되고 감사가 1행 남는다. 이어지는 재번호 UPDATE는 0건이라 기록되지 않는다. 그래서 감사 op는 `update`가 되며, 테스트가 이 동작을 고정한다.
   - 같은 파일을 다시 첨부하는 멱등 응답은 쓰기가 없으므로 서명이 유지된다.
2. **claim_id 불변**
   - UPDATE 첫머리에서 `NEW.claim_id IS DISTINCT FROM OLD.claim_id`면 P0001로 거부한다. 당사자·대상·첨부 세 테이블에 모두 적용된다(첨부는 0007 가드가 먼저 거부).
   - 테스트는 bz_app의 42501과 슈퍼유저 직접 변경 시의 P0001을 함께 확인한다. 열 GRANT에만 기대던 L3의 불변식이 트리거로 고정됐다.
3. **lockClaim(청구 행 FOR NO KEY UPDATE)을 핸들러 첫머리로**
   - **잠금 순서**: 추가·순서·삭제 세 경로 모두 청구 행 → advisory(`claim_attachment:<id>`) → 첨부 행 → 트리거 재잠금(같은 트랜잭션이라 대기 없음) 순서다.
     - `claim_attachment`를 쓰는 곳은 이 세 핸들러뿐이다. jobs·0018·서명 경로에는 쓰기가 없다(grep으로 확인). 그래서 advisory → 청구 순서로 잠그는 경로가 없고 순환도 없다.
     - 서명 삽입(FOR SHARE)과 PATCH·PUT targets(청구 행만 잠금)도 advisory를 잡지 않으므로 교착이 없다.
     - 0018은 청구 FOR UPDATE를 먼저 잡고 첨부는 쓰지 않는다.
   - **RLS 0행**
     - FOR NO KEY UPDATE에는 UPDATE 정책(owner_writable)이 걸린다. 그래서 쓸 수 없는 청구에서는 0행이 나오고 잠금 없이 기존 경로로 간다.
     - 탐침 Q1(같은 조직 owner, 쓰기 권한 없음, 서명 1건): 같은 순서 PUT은 200, 다른 순서 PUT도 200이지만 순서는 [1,2] 그대로였고, 삭제는 404였다. 서명은 1건이 유지됐다. 403·404·409 응답 형태는 변경 전과 같다.
     - 쓸 수 없는데 PUT order가 200을 주는 조용한 무변경은 변경 전부터 있던 동작이다(Info-7).
   - 쓸 수 없는 경로에서는 RLS 때문에 쓰기가 0행이라 트리거가 돌지 않는다. 따라서 advisory를 잡은 뒤 청구를 잠그는 상황도 생기지 않는다.
4. **PUT attachments/order "같은 순서면 쓰지 않음"**
   - 생략 조건은 `claim?.draft`, 즉 lockClaim이 행을 돌려줬고(= 쓸 수 있음) 그 행이 draft일 때다. 여기에 400 검증(전부를 한 번씩)을 통과하고 순서가 현재와 같아야 한다.
   - 생략 경로는 쓰기 없이, 이미 RLS로 볼 수 있는 목록만 돌려준다. 그래서 조건이 어떻게 판정되든 권한 우회나 정보 노출은 없다.
   - 탐침 Q2(signed 청구에 같은 순서 PUT): 409 `claim_locked`가 나왔고 서명이 유지됐다. 생략 경로를 타지 않고 기존 DB 잠금 응답이 그대로 나온다.
5. **D-054 보완 문구**
   - 다음 내용이 정확하게 기록돼 있다.
     - 첨부 포함과 근거(0007 잠금)
     - source 규칙과 잠금 순서
     - 같은 순서 생략
     - T2-4 요건: 스냅숏 4개 테이블만 읽고 `app.customer`·`app.customer_bank_account` 원본은 읽지 않는다
     - claim_id 불변
     - 후속 TASK L1(당사자 API의 청구 선잠금)과 L2(0023 경로의 링크 회수)
   - 요약표의 D-054 보완 행과 본문이 일치한다.

### 새 지적(Info, 차단 아님)
- **Info-7**: 쓰기 권한이 없는 사용자의 PUT attachments/order는 RLS로 0행이 갱신되는데 200과 현재 목록을 돌려준다. 같은 조건에서 DELETE는 404, 추가는 403이다. 변경 전부터 있던 동작이고 이번 변경과 무관하다.
  - 재현: 탐침 Q1. owner 토큰으로 `PUT /v1/claims/:id/attachments/order {ids:[b2,b1]}`를 보내면 200이 오고 page_order는 그대로다.
  - 권고: 후속으로 lockClaim이 0행이면 403(보이지 않으면 404)을 돌려준다. characterize 단언이 있으면 G3 절차대로 교체한다.
- **Info-8(절차)**: 이 검토서 `review/D053-6_review.md`가 커밋 5f09b63에 함께 커밋됐다. 검토자는 커밋하지 않도록 지시받았으므로, 검토서를 커밋할지는 Master 판단에 맡긴다. 이번 재검토 절은 커밋하지 않은 수정으로 남겨 두었다.
- 앞 검토의 Info-1~5는 그대로 유효하다(차단 아님).
