# 멱등성 I-1~I-5 수정(0018) 반박 검토

- 일자: 2026-11-22 / 검증자: reviewer. 대상: 미커밋 작업 트리(docs/architecture/ 제외).
- 기준: refactor/idempotency-review.md §2·§4.1, Master 디스패치 중점 1~7.

## 판정: **FAIL (차단 1: I-2)**. I-1·I-3·I-4·I-5는 PASS(권고 있음)

| 항목 | 판정 | 요지 |
|---|---|---|
| I-1 첨부 `attach_file_once` | PASS | 삭제 후 재첨부·다른 청구 허용. 권고 2 |
| **I-2 재청구 `claim_one_open_reclaim`** | **FAIL** | "열림 = draft"가 너무 좁다. 서명 대기 중 재청구가 하나 더 생기고, 그 뒤 원래 재청구를 draft로 되돌리면 409가 난다(재현) |
| I-3 초대 `invitation_one_pending` | PASS | 회전 의도와 맞다. admin이 owner가 낸 admin 초대를 지울 수 있게 됐다(권고) |
| I-4 파일 `file_once` | PASS | 자연 키 판단이 맞다. 정상 재시도를 막지 않는다 |
| I-5 고객 클라이언트 id | PASS | 다른 테넌트 존재 확인은 UUID를 알아야만 된다. v7 강제가 없다(권고) |
| "0018을 빼면 새 단언이 실패한다" | **사실이 아니다(PGlite)** | 아래 실행 3 |

## 실행

| 명령 | 결과 |
|---|---|
| `npx vitest run back/api back/db` | 71 files(4 skipped), **649 passed**, 13 skipped, exit 0. concurrency-pg는 BZ_PG_URL이 없어 건너뜀 |
| `pnpm lint` / `pnpm typecheck` / `pnpm erd:check` | exit 0 / exit 0 / "ERD가 커밋본과 같다" |
| `BZ_MIGRATIONS_DIR=<0018을 뺀 사본> npx vitest run back/api/test/idempotency` | **5 files, 20 passed**(5 skipped). 0018 없이도 모두 통과한다 |
| 프로브 `review/scripts/R17-0018_probe.test.ts`(별도 config) | 아래 B-1 재현: `R2 201 NEW_DRAFT`, `REVERT 409 reclaim_exists`, `RECLAIMS 2` |
| characterize/ | `git status` 변경 0. 위 전체 실행에서 모두 통과 |

## 차단

### B-1 (I-2) "열린 재청구"를 draft로만 정의해 중복 재청구와 되돌리기 실패가 생긴다

- 전이표(0007:60~)를 보면 `awaiting_signature`·`signed`·`document_ready`는 모두 `draft`로 되돌릴 수 있는 "아직 보내기 전" 상태다. 인덱스와 API의 사전 확인은 `status = 'draft'`만 본다.
- 재현(프로브):
  1. 원본 sent → 재청구 R1(draft) → R1을 서명 대기로 옮긴다.
  2. 같은 원본을 다시 재청구하면 **새 draft R2가 201로 생긴다**. I-2가 막으려던 중복이다.
  3. R1을 `PATCH revertToDraft:true`로 되돌리면 **409 reclaim_exists**가 난다. 정상 흐름(서명 전 수정)이 막힌다. 0018 전에는 되돌리기가 됐으므로 **이번 변경이 만든 회귀**다.
- 수정 제안: 인덱스와 API 확인의 조건을 `status IN ('draft','awaiting_signature','signed','document_ready')`로 바꾼다. 재요청하면 그 재청구를 그대로 돌려준다. 테스트는 "서명 대기 중 재전송 → 같은 id"와 "되돌리기 200"을 추가한다.
- 제품 결정(Master에게 올릴 것): `sending`·`failed`·`partially_failed`(재전송 가능)인 재청구가 있을 때 새 재청구를 허용할지.

## 권고

| ID | 심각도 | 위치 | 문제 | 제안 |
|---|---|---|---|---|
| R17-1 | 권고(중) | 0018 전체, back/db 테스트 | PGlite 스위트는 API의 잠금 뒤 사전 확인만 검증한다. 인덱스 4개는 실 PG의 I-3에서만 실제로 검증된다. 인덱스의 WHERE 경계와 23505를 제약 이름으로 매핑하는 경로(`attachment_conflict`·`reclaim_exists`·`file_conflict`·`invitation_pending`)를 고정하는 테스트가 없다 | back/db에 인덱스별 테스트를 추가한다. 직접 INSERT로 중복이 거부되고(제약 이름 단언), 정상 흐름(삭제 후 재삽입, 비열림 재청구, 수락된 초대, 삭제된 파일)은 허용되는지 확인한다 |
| R17-2 | 권고(중) | tenants/routes.ts:263 | 재초대 DELETE가 역할을 가리지 않는다. `admin_write_del`은 admin에게 모든 초대 삭제를 허용한다. 그래서 **admin이 같은 이메일을 planner로 재초대하면 owner가 낸 admin 초대가 지워지고 교체된다.** 지금까지는 초대 삭제 API가 없어서 생기지 않던 경로다. D-030의 경계(admin은 admin 초대를 다루지 않음)에 어긋난다(코드 대조, 미재현) | 지우려는 대기 초대의 role이 actor가 낼 수 없는 것이면 409나 403을 낸다. 또는 DELETE 조건에 `role in ('planner','assistant')`를 붙인다(admin일 때) |
| R17-3 | 권고 | customers/routes.ts body `id` | `z.uuid()`는 모든 버전과 nil·max UUID를 받는다. 클라이언트가 nil 같은 고정 id를 쓰면 전역 PK 하나를 선점한다. 다른 테넌트의 id를 알면 409와 201의 차이로 존재 여부를 알 수 있다. RLS GET은 404만 주므로 새로 생긴 신호다. 다만 UUID를 알아야 하므로 실위험은 낮다 | `z.uuid({ version: 'v7' })`로 v7을 강제한다(프론트가 이미 uuidV7을 쓴다) |
| R17-4 | 참고 | claim-files·files 잠금 키 | 잠금 키에 경로·본문의 UUID 문자열을 그대로 쓴다. 트리거 키는 `claim_id::text`(소문자)다. 대문자 UUID로 요청하면 잠금이 갈리고, 결과는 중복이 아니라 409가 된다 | 키를 만들 때 `.toLowerCase()`를 붙인다 |
| R17-5 | 참고 | claim-files 삭제 경로 | 첨부 삭제 UPDATE는 advisory lock을 잡지 않는다(트리거는 `deleted_at IS NULL`일 때만 잡는다). 그래서 남은 첨부가 없으면 "삭제 중인 같은 파일 재첨부"가 삭제 커밋 전 스냅숏을 보고 201(이미 첨부됨)을 낸 뒤 실제로는 첨부가 없어질 수 있다. 교착은 없다(아래) | 삭제 경로도 시작할 때 같은 키로 잠근다 |
| R17-6 | 참고 | customers replay 비교 | 재전송을 같은 요청으로 판정할 때 owner·이름·전화·생년월일·성별만 비교한다. 응답을 잃은 뒤 메모 등을 고쳐 다시 보내면 첫 행이 201로 오고 수정분은 조용히 버려진다. 폼의 `createId`가 고정이라 `customer_id_conflict`가 나면 새로고침 말고는 빠져나갈 방법이 없다 | 정규화한 fields 전체를 비교하거나, 409가 나면 기존 고객으로 이동한다 |
| R17-7 | 참고 | invitations.test | "이전 링크는 무효"를 주석으로만 말하고, 실제로 이전 토큰으로 수락이 거부되는지는 단언하지 않는다 | 이전 토큰으로 수락하면 `invitation_invalid`가 나는지 단언 1건 |

## 중점별 근거

1. **WHERE 경계**
   - 첨부: `deleted_at IS NULL`이라 삭제 후 재첨부가 허용된다(테스트 있음). 키가 `(claim_id, file_id)`라 같은 파일을 다른 청구에 쓰는 것도 허용된다.
   - 재청구: 삭제된 draft는 제외된다(테스트 있음). 진행 중 상태 문제는 B-1이다.
   - 초대: 수락된 초대는 제외된다. 만료·취소된 초대는 API가 지운 뒤 다시 넣는다(취소는 행 삭제뿐이다). 그 밖에 `insert into app.invitation`을 하는 곳은 tenants/routes.ts 하나다.
   - 파일: soft delete된 파일은 제외된다.
2. **잠금**
   - 첨부 키 `claim_attachment:<id>`는 트리거(0007:428)와 같은 문자열이다(대소문자는 R17-4). 같은 tx 안에서 다시 잡으므로 재진입이다.
   - 재정렬·삭제는 먼저 행 잠금을 잡은 뒤 트리거에서 advisory lock을 잡는다. 첨부 추가는 advisory lock을 잡은 뒤 INSERT만 한다. 기존 행 잠금이 필요 없고, advisory lock 없이 쓰인 튜플은 삭제(partial index 밖)뿐이라 교착 순환이 없다.
   - 재청구(`claim_reclaim:`)·파일(`file_register:`) 키는 다른 경로에서 쓰지 않는다.
   - 모두 `xact` 잠금이라 tx 경계(§3.1) 안에서 풀린다. mapDbError는 각 라우트의 `run`과 catch에 있고, 제약 이름(`customer_pkey`·`data_key_pkey`는 PG 기본 이름)이 맞다.
3. **초대**
   - 해시만 저장하므로 회전이 곧 재발송이다. 이전 링크를 무효로 만드는 것은 의도에 맞다.
   - 동시 요청: 한쪽은 대기 행 잠금 뒤 0행을 지우고 INSERT하다가 23505 → 409 invitation_pending으로 끝난다. 중복이 없다(실 PG 테스트가 고정한다).
   - `mailSent:false`는 관리자 전용 응답이다. 관리자가 이미 아는 이메일에 대한 발송 성공 여부뿐이라 열거 문제가 없다. 역할 경계 문제는 R17-2다.
4. **고객 id**
   - PK가 전역 UNIQUE라 다른 테넌트 id와 충돌하면 23505가 난다. 이어서 RLS로 다시 읽으면 보이지 않으므로 409가 된다. 존재 신호는 UUID를 알아야만 얻는다(R17-3).
   - 클라이언트가 고른 PK가 위험하지는 않다. 테넌트·소유자는 서버가 정하고, RLS의 WITH CHECK가 적용된다.
5. **I-4**
   - AES-GCM은 nonce가 무작위라 같은 (DEK, 암호문 sha256)은 같은 업로드다. 재시도 경로(새 dataKey 재전송, dataKeyId 재전송)는 같은 fileId를 돌려준다.
   - `data_key_exists`는 "같은 DEK id로 다른 암호문"일 때만 나므로 정상 재시도를 막지 않는다. 기존에는 500이었으므로 개선이다.
6. **fixture 3개**
   - m5·m6: 해시를 무작위로 바꾸고 첨부마다 새 파일을 쓴다. 단언(50장 합계 23514, 남의 파일, draft만)은 그대로다.
   - m2: 넣기 전에 이전 대기 초대를 지운다. 같은 이메일로 대기 초대 두 개를 전제로 한 단언은 없다.
   - D-030 테스트: 이메일만 분리했고 42501 단언은 그대로다.
   - **의미가 약해지지 않았다.** 특성화 테스트는 수정 0건이고 전부 통과했다.
7. 위 실행 표. "0018을 빼면 실패한다"는 실 PG의 I-3 동시성에만 해당한다(R17-1).

## 검증하지 못한 것

- `concurrency-pg.test.ts`(실 PG, N=6). 로컬에 PG가 없다. CI db-postgres에서 확인할 것.
- R17-2는 코드와 RLS 정책을 대조해서만 판정했다.

프로브 파일(`review/scripts/R17-0018_probe.test.ts`, `R17-0018_probe.vitest.config.mts`)은 커밋 대상이 아니다.

---

## 재검수 (2026-11-22)

### 판정: **PASS (차단 0)**. B-1 해소, R17-1~7 해소. 새 권고 R17-8(중, 사용자 결정과 연동) 1건

### 실행

| 명령 | 결과 |
|---|---|
| `npx vitest run back/api back/db` | **660 passed**, 13 skipped, exit 0 |
| `pnpm lint` / `pnpm typecheck` / `pnpm erd:check` | exit 0 / exit 0 / "ERD가 커밋본과 같다" |
| 0018을 뺀 마이그레이션 + m9 인덱스 테스트 | **4 failed / 4**. 4건 모두 `expected 23505 <제약 이름>, but succeeded`다. 0018을 넣으면 4 passed |
| 0018을 뺀 마이그레이션 + back/api idempotency | 1 failed(`OPEN_RECLAIM_STATUSES`와 인덱스 WHERE의 대조 테스트), 30 passed |
| 프로브(review/scripts/R17-0018_probe.test.ts) | B-1 경로: `B1 201 SAME`(같은 재청구 반환). partially_failed 경로는 R17-8 |

- `back/db/test/harness.ts`는 `MIGRATIONS_DIR`을 고정 경로로 쓰고 `BZ_MIGRATIONS_DIR`을 읽지 않는다. 그래서 환경 변수만으로는 0018을 뺄 수 없다.
- 그래서 하네스·fixture·m9 테스트를 `review/scripts/r17_m9db/`에 복사했다. 마이그레이션 경로만 `R17_MIG`로 주입하게 바꿔 돌렸다.
- 저장소 파일은 하나도 바꾸지 않았다. 0018을 뺀 사본은 scratchpad에 두었다.

### 지난 사유와 권고 대조

| ID | 판정 | 근거 |
|---|---|---|
| B-1 | 해소 | 인덱스 WHERE와 `OPEN_RECLAIM_STATUSES`가 같다(draft·awaiting_signature·signed·document_ready·sending·failed). 두 목록이 같은지 테스트가 단언한다. 서명 대기 중에 재전송하면 같은 id를 돌려준다(프로브) |
| R17-1 | 해소 | 위 실행: 0018을 빼면 4건 모두 실패한다. WHERE 밖 허용(삭제·끝난 상태·수락)도 단언한다 |
| R17-2 | 해소 | `INVITABLE_BY`(owner: admin·planner·assistant / admin: planner·assistant)가 `admin_write_ins`(0002:221)와 같다. owner 초대는 CHECK로 원래 불가다. 대기 초대 중 actor가 낼 수 없는 역할이 있으면 DELETE 전에 403을 내고 tx를 롤백한다. 경쟁: 확인과 DELETE 사이에 다른 tx가 넣은 초대는 커밋 전이면 보이지 않는다. 이 경우 INSERT가 23505로 막혀 409가 되므로 우회되지 않는다. 초대 행은 UPDATE 권한이 없어 역할이 바뀌지 않는다. 테스트가 있다(invitations.test:96) |
| R17-3 | 해소 | `z.uuid({ version: 'v7' })`. nil·v4가 400인지 테스트가 확인한다 |
| R17-4 | 해소 | 세 키 모두 `.toLowerCase()` |
| R17-5 | 해소 | 추가·재정렬·삭제가 모두 **첫 문장으로** 같은 advisory lock을 잡는다. 재정렬은 잠금 뒤에 목록을 읽는다. 트리거의 잠금은 같은 tx 안에서 다시 잡는 것이라 재진입이다. 이제 모든 쓰기 경로가 "advisory → 행 잠금" 한 순서라 교착 순환이 없다. 경로 밖에서 claim_attachment를 UPDATE하는 곳은 없다(grep: migrations·api·jobs 0건) |
| R17-6 | 해소 | `CustomerFields` 16개 키 모두를 비교하고, 그 키는 모두 COLUMNS에 있다. 날짜는 `::text`라 같은 형식이다 |
| R17-7 | 해소 | 이전 토큰이면 400 `invitation_invalid`, 최신 토큰이면 수락됨을 단언한다 |

### 새 권고

| ID | 심각도 | 문제 | 제안 |
|---|---|---|---|
| R17-8 | 권고(중), 사용자 결정 연동 | partially_failed를 "닫힘"으로 두었다. 그런데 전이표에는 `partially_failed → sending`(재발송)이 있다. 재현(프로브): R1을 partially_failed로 둔 상태에서 새 재청구 R2(draft)를 201로 만든 뒤 R1을 sending으로 옮기면 **23505 claim_one_open_reclaim**이 난다. API에서는 transitionClaim이 409 reclaim_exists로 막힌다. 프로브는 transitionClaim이 MFA를 요구해서 DB에서 직접 UPDATE로 확인했다. B-1과 같은 종류다 | partially_failed 결정 때 함께 정한다. ① 열림에 넣는다. 그러면 부분 실패 중에는 새 재청구 대신 재발송만 된다. 가장 단순하고 일관된다. ② 닫힘을 유지한다면, 열린 재청구가 있는 청구의 재발송을 명시적으로 막고 안내 문구를 준다. 지금의 409 reclaim_exists는 사용자가 원인을 알기 어렵다 |

### 프로브

`review/scripts/R17-0018_probe.test.ts`, `R17-0018_probe.vitest.config.mts`, `r17_m9db/`, `r17_m9db.vitest.config.mts`는 모두 커밋 대상이 아니고, **삭제해도 된다.**
