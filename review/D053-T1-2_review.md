# D-053 T1-2 반박 검토 — 키 분실 선언·취소·파기(FN-057)

- 대상(미커밋): `back/db/migrations/0018_m9_key_shred.sql`, `back/db/test/{m9-shred,m9-enroll,fixtures-m9}.ts`, `docs/erd/*`, `back/api/src/modules/key-loss/**`, `back/api/src/{errors,keys,audit,rate-limit,app}.ts`, `back/api/test/key-loss.test.ts`, `back/jobs/src/{tasks/key-shred,object-store,cli,config}.ts`·`README.md`, `back/jobs/test/{key-shred,cli}.test.ts`, `back/api/openapi.json`, `docs/api/{key-loss,README,devices}.md`, `tooling/docs-api-check`, `front/web/src/platform/api/generated.ts`, `code/D053-T1-2.md`. 같은 트리의 front/web/src/{features,pages,state}·baseQuery·sensitive.ts·tooling/eslint(R39a)는 범위 밖이다.
- 기준: D-053(N31 (a)~(d), N25 B, G1~G5), D-030, D-024·D-028, AGENTS §8, 0017(key_loss_*·전이 트리거·assert_dek_owner), `review/D053-T0-2_review.md`(N3·N4·Info), `review/D053-T1-1_review.md`(형식)
- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용) / 2026-11-22

## 판정: **FAIL** (High 1건: 이번 TASK가 교체한 `device_first_setup`이 파기 뒤 키 슬롯을 MFA 없는 세션에 연다)

## 실행 검증
- `npx vitest run back/db back/api back/jobs --testTimeout=60000 --hookTimeout=180000`: 75파일 통과·3 skipped, **729 통과**·9 skipped(EXIT 0). coder 보고와 같다.
- `pnpm --filter @bozone/{api,db,jobs,web} typecheck` 통과. `npx eslint`(key-loss·errors·keys·audit·rate-limit·app·key-loss.test·back/jobs/src·test·m9-shred·m9-enroll·fixtures-m9·tooling/docs-api-check·generated.ts) 오류 0. `npx prettier --check`(변경 파일) 통과.
- `npx vitest run tooling/docs-api-check`: 8/8.
- codegen 일치(G4): 임시 config로 `rtk-query-codegen-openapi` + prettier를 돌려 커밋 전 `generated.ts`와 `diff` → 동일. 임시 파일은 지웠다.
- characterize `back/api/test/characterize/**` 변경 없음(G3). m9-enroll 2건 수정은 단언 약화가 아니라 0018 규칙(N3·bz_jobs 회수)을 더 엄격히 고정하는 교체다.
- 공격 재현: 스크래치 임시 vitest(PGlite, `startTestApp`·crypto-core 실키, db harness)로 돌렸고 끝난 뒤 삭제했다. 결과는 각 항목에 적었다.
- 확인하지 못한 것: 실 PG 동시성(begin과 링크 발급·DEK 생성, 동시 첫 기기 설정)은 로컬 금지라 추론만 했다.

## 지적

### High
**H1. 파기 뒤 첫 기기 재설정(`device_first_setup` 교체)이 MFA가 오래된 아무 세션에나 열려, 그 세션이 사용자의 새 키 세대를 차지한다.** `0018:77-93`, `back/api/src/modules/devices/routes.ts:57-103`(`/devices/first`는 `authed`만)
- 원인: 0012의 첫 기기 등록은 "키가 한 번도 없던 사용자"에게만 열렸다(가입 직후의 짧은 창). 0018은 "모든 세대가 shredded"에도 열었는데 API 게이트는 그대로 액세스 토큰뿐이다. 파기 시작(`key_shred_begin`)은 **기기에 묶인 세션만** 폐기하므로(0017 `device_key_revoke_cleanup`) 기기에 묶이지 않은 세션(다른 PC·공용 PC, 탈취한 refresh 쿠키)은 살아남는다. 그 세션은 `GET /v1/key-loss`로 `shredded`가 되는 순간도 볼 수 있다.
- 재현(스크래치, `startTestApp`): P의 다른 브라우저 세션(login + login/mfa, dev 없음) → P 본인이 선언 → 유예 경과 → begin/batch/finish(`shredded`). 파기 뒤 **살아 있는 세션 1개**. 6분 경과(`/key-loss/request`는 `mfa_required`) 상태로 그 세션이 `POST /v1/devices/first` → **201**. 이어서 정상 사용자의 재설정은 **409 `keys_already_set_up`**. 조직 owner의 `GET /recipient-keys?ownerUserId=P`는 **그 세션이 만든 기기만** 돌려준다. 재시작 알림 메일 0건.
- 영향: ① 이후 같은 조직 owner·assistant가 P 담당 고객에 저장하는 민감값(새 DEK)은 그 기기로만 래핑된다. 미래 데이터를 열람할 수 있다. ② 정상 사용자는 기기 추가 승인을 그 기기에 받아야 하므로 잠긴다. 다시 빠져나오려면 선언(TOTP + 메일 + 24시간)을 반복해야 한다. D-053 N25 근거("비밀번호만 탈취한 공격자가 … 자기 기기를 등록할 수 있다")가 막으려던 경로이고, 파기 뒤 재시작은 사실상 "기기 승인"과 같은 효력인데 TOTP 없이 열려 있다.
- 수정 제안(같은 TASK, 0018은 미커밋이라 고칠 수 있다):
  1. (필수) `/devices/first`: 사용자에게 이전 세대가 있으면(재시작) `isMfaFresh` 필수 → 403 `mfa_required`. 처음 등록(세대 0개)은 기존대로 둔다(가입 흐름은 기기 등록 뒤에 TOTP를 등록한다).
  2. (필수 권장) `key_shred_begin`에서 그 사용자의 **모든** 살아 있는 `auth_session`을 폐기한다(`revoke_reason`은 기존 값 중 하나 또는 새 값). TOTP가 등록된 사용자는 다시 로그인할 때 TOTP를 거친다.
  3. (권장) 재시작 시 메일 알림("새 키로 다시 시작됨, 본인이 아니면 …") + 감사 `device_register {method:'restart'}`.
  4. 회귀 테스트: 위 재현(파기 뒤 MFA가 오래된 비기기 세션 → 403, 최근 TOTP → 201, 파기 뒤 남은 세션 0).

### Medium
**M1. draft 청구의 서명은 파기 뒤에도 '살아 있는' 상태로 남는다. 획은 NULL이고 이미지는 삭제됐는데, 같은 역할의 재서명은 유일 인덱스에 막힌다(N31 (c) "재서명 필요" 위반).** `0018:166-170`·`244-248`
- 원인: 진행 중 청구의 서명 무효화는 `claim_after_status`(상태가 **바뀔 때만** 실행)에 맡겼다. 이미 draft인 청구는 `status = 'draft'` UPDATE가 상태를 바꾸지 않으므로 무효화가 일어나지 않는다. 대면 서명은 draft에서 받으므로 부분 서명 상태의 draft가 정상적으로 존재한다.
- 재현(스크래치, m9-shred 픽스처 CLD): 파기 뒤 `SIG`는 `{live:true, stroke NULL, image deleted}`이다(기존 테스트도 `live: true`를 단언한다). 세대 2 DEK·새 이미지 파일로 같은 역할(`claimant`)에 재서명 INSERT → **23505 `signature_live`**. 그 역할은 상태를 한 바퀴 돌리기 전에는 다시 서명할 수 없고, API가 '모든 역할 서명 완료'를 판정하면 빈 서명으로 draft → signed가 될 수 있다.
- 수정 제안: 선택된 청구마다 (상태와 무관하게) `UPDATE app.signature SET invalidated_at = now() WHERE claim_id = r.id AND invalidated_at IS NULL`을 먼저 실행하고, 획 NULL 루프는 그 뒤에 별도 UPDATE로 둔다. 이렇게 하면 각 UPDATE가 열 하나씩만 바꿔 `signature_immutable`의 두 예외를 각각 통과한다. 테스트의 `live: true` 단언은 `live: false` + 재서명 성공으로 교체한다.

**M2. 한 세대의 배치가 결정적으로 실패하면 그 세대는 영원히 shredding에 머물고, 실행 전체가 중단돼 다른 사용자의 파기(래핑본 삭제)와 객체 삭제까지 멈춘다.** `0018:211-213`(그리고 166-168·187-188 같은 형태), `back/jobs/src/tasks/key-shred.ts:99-158`
- 원인 ①(DB): `UPDATE … SET rrn_enc = CASE WHEN … THEN NULL ELSE rrn_enc END`는 값을 바꾸지 않아도 `UPDATE OF rrn_enc` 트리거를 실행한다. 0005 `guard_customer_rrn`은 `NEW.rrn_enc IS NOT NULL AND 플래그 off`이면 예외를 낸다. 주민번호를 저장한 뒤 테넌트의 `customer_rrn_storage`를 끈 경우(N1 법률 결과로 끌 수 있다), 고객의 medical_note가 이번 배치 DEK이고 rrn이 다음 배치 DEK이면 배치가 실패한다.
- 재현(스크래치): 플래그 on → CA1 `rrn_enc`를 KA2로 → 플래그 off. 선언·유예 경과·begin 뒤 `key_shred_batch(PA,1,1)`(KA) → **`customer_rrn_storage disabled for tenant (N1)`**. `p_limit=100`(둘 다 같은 배치)이면 통과한다. 운영 기본 배치는 100이므로 DEK가 100개를 넘는 사용자에게 생긴다. DEK 순서가 고정이라 매 실행 같은 곳에서 실패한다.
- 원인 ②(jobs): `runKeyShred`는 세대별 예외를 잡지 않는다. `key_shred_due`가 유예 기한 순이라 막힌 세대가 늘 맨 앞에 오고, 뒤 세대의 begin(분실 기기 래핑본 삭제·세션 폐기, 보안상 핵심 단계)과 객체 삭제가 실행되지 않는다.
- 수정 제안: ① 비우는 열만 SET하도록 열마다 조건부 UPDATE로 나눈다(customer는 필수, claim·claim_party도 같은 형태로 맞추기 권장). ② jobs는 세대마다 try/catch로 격리하고 실패 수를 보고(stderr warn, 실패가 있으면 종료 코드 1)한 뒤 다음 세대와 객체 단계를 계속한다. 가능하면 모든 due 세대의 begin을 먼저 돌리고 배치를 나중에 돈다. ③ 회귀 테스트: 위 재현 + "앞 세대 실패가 뒤 세대 begin을 막지 않음".

### Low
- **L1. 유예 중 분실 기기 세션·래핑본 열람(T0-2 Info 이관)을 판단하지 않았다.** 선언 뒤 24시간 동안 분실 기기에 묶인 세션은 살아 있다. 민감 열람은 최근 TOTP가 필요하지만 TOTP 앱이 같은 폰에 있는 흔한 경우에는 막히지 않는다. 수정 제안: 선언 시점(`key_loss_declare`)에 그 세대 기기에 묶인 세션을 폐기한다. 기기와 래핑본은 남으므로 취소하면 다시 로그인해 쓸 수 있다. 아니면 "열람은 막지 않는다"를 결정으로 기록한다(Master 판단).
- **L2. 부모가 삭제됐거나 이미 보낸 청구에 '재입력 필요' 표시가 생긴다.** `0018:233-241`·`251-261`. 고객 필드는 삭제된 고객을 건너뛰지만, 계좌는 고객 삭제 여부를 보지 않는다. 파일(claim_attachment 등)은 삭제된 청구나 sending 이후 청구의 첨부에도 표시된다. 이런 청구는 내용이 잠겨 해결할 수 없으므로 목록에 영구 노이즈로 남는다. 수정 제안: 부모(고객·청구)가 살아 있고 청구가 draft로 돌아간 경우에만 표시한다.
- **L3. 동시 재설정 두 건은 23505 → 500이 된다.** `0018:85-89`. 두 트랜잭션이 모두 "전부 shredded"를 보고 같은 `max+1`을 INSERT한다. 무결성 문제는 없다. 수정 제안: 사용자 행 잠금(`FOR UPDATE` 대상이 없으므로 `pg_advisory_xact_lock`) 또는 API에서 23505를 409로 매핑한다.
- **L4. 선언 커밋 뒤 메일 발송이 실패하면 응답은 500인데 선언은 확정돼 있다.** `service.ts:104`. 재시도하면 400 `key_loss_link_invalid`가 나와 혼란스럽고, 취소 링크 메일도 없다(세션 취소는 가능). 수정 제안: 메일 실패는 로그만 남기고 200으로 응답하며, 응답에 "취소 메일 발송 실패, 로그인해서 취소할 수 있음" 표시를 싣는다. request 경로도 같다.
- **L5. 배치마다 테넌트 표 전체를 `enc_dek_id()` 술어로 훑는다.** `0018:150-252`. 식 인덱스가 없어 DEK 수/배치 × 테넌트 크기다. 지금 규모에서는 문제가 없다. 실측 뒤 `enc_dek_id(col)` 부분 인덱스를 검토한다.

### Info
- **DEFINER 6개: 통과.** 모두 owner `bz_owner`, `prosecdef`, `search_path=pg_catalog, pg_temp`, EXECUTE는 bz_jobs만(bz_app·PUBLIC false, 재현 확인). 대상 선택을 DB가 쥔다(유예 경과 loss_pending → shredding은 0017 트리거가 DB 시각으로 다시 확인하고, 배치는 shredding 세대만, purged는 shredded DEK 파일만). 다른 테넌트·사용자 행은 `enc_dek_id ∈ 이 사용자 DEK`일 때만 건드린다. 남의 DEK 헤더로 암호문을 쓰는 것은 0005·0007 `assert_dek_owner`(행 소유자 = DEK 소유자)가 막으므로, 남의 데이터를 파기 대상으로 끌어들이는 경로는 없다.
- **bz_jobs 축소: 확인.** `sensitive_reentry` INSERT는 표·열 모두 false다(표 단위 REVOKE가 0017의 열 GRANT도 회수). file_object·data_key UPDATE와 customer SELECT 권한도 없다.
- **`signature_immutable` 예외: 일반 경로에서 악용할 수 없다.** 조건은 bz_owner + stroke_enc만 NULL로 + DEK 세대가 실제 shredding이다. bz_app이 부를 수 있는 DEFINER 중 signature를 UPDATE하는 것은 무효화 트리거(invalidated_at만)뿐이다. 함수에 search_path가 없는 것은 0007 원본과 같다(pg_temp 함수·연산자는 검색되지 않음).
- **`key_loss_cancel_for` 세대 미대조(0017 Info): 현재 악용 불가.** 미사용 토큰은 request·cancel·begin에서 모두 소비되고, 재시작은 모든 세대가 shredded일 때만 되므로 gen N 취소 토큰이 gen N+1 유예와 공존할 수 없다. 다음 마이그레이션에서 `AND g.generation = t.generation`을 방어적으로 추가할 것을 권한다.
- 유예 우회: 기한·선언 시각은 DB `now()`이고 bz_app UPDATE는 회수돼 있다. 메일 토큰은 256bit, 1회용, 해시 저장이고 fragment(`#token=`)로 전달돼 서버 로그·Referer에 남지 않는다(본문 로깅 금지 규칙). 세션 취소는 유예가 끝난 뒤에도 잡이 begin하기 전까지 가능하다(무해, 행 잠금으로 직렬화). 다만 응답 문구 "이때까지 취소 가능"과 맞지 않으므로 문서에 한 줄 적는 것을 권한다.
- 세션 취소는 N31 원문 "남은 기기"가 아니라 "최근 TOTP 세션"이면 된다. 취소는 파괴적이지 않아 위험이 낮다. 의도라면 docs에 명시한다.
- 423/409 오라클: 423 `keys_loss_pending`은 같은 테넌트에서 그 담당자 데이터를 쓸 수 있는 구성원에게만 "담당자가 분실 선언 중"을 알린다. 업무상 필요한 정보라 수용한다. 공개 서명 경로는 P0001을 모두 `link_unusable`로 바꾸므로 고객에게는 드러나지 않는다. key-loss anon 경로의 거부는 모두 같은 400이다.
- 파기 완전성: 래핑본(기기 폐기 + 배치 DELETE), *_enc 6종(고객 2·계좌·청구 2·당사자 2·획), 파일(삭제 표시 → 객체 삭제 → purged)을 다룬다. outbox 사용처는 0이다. 보낸·삭제된 청구의 암호문은 래핑본이 없어 crypto-shred로 남는다(결정과 일치). S3 어댑터가 없는 것은 coder가 보고한 대로다.
- 감사·메일: meta는 허용 목록(`SHRED_AUDIT_KEYS`, `checkAuditMetaKeys`)과 수치·코드값만이다. 메일 본문·제목에 이름·이메일·id가 없다(테스트).
- 재실행 멱등: begin·finish(`changed`)·batch(빈 결과)·purged(false)·객체 삭제(force)가 확인된다. 다만 M2의 실패 격리는 없다.
- 구조: `errors.ts`(공통)가 `keys.ts`를 import한다. R30에서 `core/` 오류로 옮길 때 정리할 것. jobs `FsObjectStore`는 api 어댑터의 복제다(키 규칙 동일). shared로 옮길 후보다.
- 범위 밖 관찰: 재현 중 조직 owner의 `GET /recipient-keys?ownerUserId=P`는 keys는 주지만 `generation: null`이었다. `key_generation` RLS가 본인만(0003 `self_read`) 보이게 하기 때문으로 보인다. 담당자가 아닌 구성원(assistant·owner)의 새 DEK 생성에 영향이 있는지 별도 확인이 필요하다(기존 동작, 이번 diff와 무관).

## (가)(나)(다) 판정

**(가) `key.loss_declare` RBAC 검사 추가(Master 기본안: 활성 테넌트, 거부 우선) → 반대. 추가하지 않는 것(coder 안)이 맞다.** 단, D-030 해석은 결정으로 기록한다.
- 키 세대·기기·선언 API는 사용자 단위이고 tid가 필요 없다. "활성 테넌트" 검사는 어느 조직을 골랐는지에 따라 결과가 달라진다. 그런데 가입하면 누구나 solo 테넌트의 owner다(`signup_solo`). 그래서 활성 테넌트 검사는 solo로 전환하면 항상 통과하고(무의미), 전 멤버십 거부 우선은 **어느 조직에서든 admin이나 assistant인 사용자를 잠근다**. assistant도 `key.loss_declare`가 없다(matrix.ts). 이들도 solo 테넌트나 planner 시절의 DEK를 가진다. 기기를 모두 잃으면 재설정(세대가 남아 409)도, 기기 추가(승인 기기 없음)도, 선언도 못 하는 영구 잠금이 된다. "허용 우선(하나라도 있으면)"은 solo owner 때문에 항상 참이라 아무것도 막지 않는다.
- 보안 이득도 없다. 파기되는 데이터는 그 사용자 기기로만 래핑된 DEK의 암호문이라 기기를 다 잃은 시점에 이미 아무도 열 수 없다. 남이 선언하는 위협은 N25 B(최근 TOTP) + 메일 + 24시간 유예 + 취소가 맡는다. D-030·PR-019 N3의 원래 취지("admin은 보호할 키가 없다")와도 충돌하지 않는다.
- 조직 쪽 통제가 필요하다면 거부 대신 **알림**으로 한다. 선언과 파기 시작 때 그 사용자가 DEK를 가진 테넌트의 owner에게 "구성원 키 분실 선언 → 재입력 필요 예정" 알림을 보낸다(개인정보 없이 수치만). 이것은 후속 TASK로 한다.

**(나) `device_first_setup` 교체(파기 뒤 다음 세대) → 수용하되 조건부. 지금 그대로는 새 공격 경로를 연다(H1).** 교체가 없으면 파기된 사용자가 영구히 민감 기능을 못 쓰므로 교체 자체는 필요하다. 조건: 재시작 시 최근 TOTP 필수, begin에서 사용자의 모든 세션 폐기, 재시작 알림 메일 + 감사, 회귀 테스트. 비밀번호와 TOTP를 모두 가진 공격자가 선언 → 파기 → 재설정까지 가는 경로는 N31이 수용한 위험(메일 확인 + 24시간 + 취소 메일)의 연장이다. 다만 재시작 알림 메일은 이 경우에도 마지막 경보가 된다.

**(다) 고객 계좌 NULL 대신 삭제 표시 + 재입력 표시 → 타당.** 남는 `account_enc`는 래핑본이 없어 아무도 열 수 없다(서버는 DEK 원문을 본 적이 없다). 남는 평문은 `bank_code`·`label`뿐이고, 이는 마스킹 주민번호를 유지하는 결정과 같은 수준이다. NOT NULL 해제나 0005 가드 교체보다 변경 범위가 작다. 조건(비차단):
- ① bz_app에 `UPDATE (deleted_at)` GRANT가 있어 DB상 되살리기가 가능하다. 지금은 계좌 API가 없다. 계좌 API를 만들 때 삭제 취소를 두지 않거나, shredded DEK 계좌의 `deleted_at` 해제를 트리거로 막는다.
- ② 재입력 해결은 "새 계좌 행 생성 + 옛 계좌 표시 resolved"라는 의미를 T2 API 설계에 적는다.
- ③ L2(삭제된 고객의 계좌 표시)를 함께 정리한다.
- ④ 잔여 암호문의 물리 삭제는 N41/TASK-084 파기 잡 범위로 기록한다.

## 기준별 확인 (통과 항목)
- N31 (a): 선언에는 최근 TOTP(`mfa_required` 테스트)와 메일 링크(30분·1회)가 필요하고, 24시간 유예는 DB가 강제한다. 유예 중 민감 쓰기는 423, 새 DEK는 409, 링크 발급은 423이다(N4, 5xx 아님). 세션·메일 취소 후 세대는 유지된다(테스트).
- N31 (b): 재입력 표시는 shredding 세대일 때만 생성되고(N3, 트리거), 생성 경로는 DEFINER뿐이다.
- N31 (c): signed·awaiting·document_ready → draft로 돌리고 서명·문서를 무효화하며 링크를 회수한다. 보낸 청구는 이력을 유지하고 파일만 열람 불가로 만든다. **단 이미 draft인 청구는 M1.**
- N31 (d): 감사는 수치와 코드값만, 플랫폼 체인과 테넌트 체인으로 나뉜다.
- G1 대상 전부(0018 DEFINER·RLS 정책·교체 3건, key-loss 모듈, errors·keys)를 검토했다. G2: 0017 이하 파일 미수정, 0018은 전진 마이그레이션이다. G3 변경 없음. G4 openapi·codegen 일치. G5 ① 메일·감사·로그(본문 로깅 금지)에 토큰·개인정보 없음 ② `no-store`(서버, front `keepUnusedDataFor: 0`은 T1-3) ③ `mfa_required` 테스트.

## 수정 요청 요약 (재검토 범위)
1. (필수) H1: `/devices/first` 재시작은 최근 TOTP 필수, `key_shred_begin`에서 사용자 전 세션 폐기, 재시작 알림 메일 + 감사, 회귀 테스트(위 재현).
2. (필수) M1: 선택된 청구의 살아 있는 서명을 상태와 무관하게 무효화한 뒤 획을 NULL로. 테스트의 `live: true`는 무효화 + 같은 역할 재서명 성공으로 교체한다.
3. (필수) M2: 비우는 열만 SET(최소 customer), jobs 세대별 실패 격리(+ begin 우선), 회귀 테스트(플래그 off 재현, 앞 세대 실패가 뒤 세대를 막지 않음).
4. (권장) L1 결정 또는 선언 시 기기 세션 폐기, L2 재입력 표시 범위, L3·L4. L5는 선택.
5. (Master 결정) (가)는 RBAC 검사를 넣지 않는 쪽으로 D-030 해석을 기록하고, 필요하면 조직 owner 알림을 후속 TASK로 등록한다. (다)의 조건 ①~④를 T2 범위에 적는다.

## 재검토 — 2026-11-22

- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용). 근거: `code/D053-T1-2.md` "반박 검토 반영 — 2026-11-22"와 현재 미커밋 트리
- 범위: 1차 지적 H1·M1·M2·L1~L4, 0017 Info 보강(취소 토큰 세대 대조), `modules/devices/routes.ts`의 `/devices/first` 확장(Master 수용). front(R39a)는 범위 밖이다.

### 판정: **PASS** (차단 이슈 없음, 새 지적은 Low 1·Info)

### 실행 검증
- `npx vitest run back/db back/api back/jobs --testTimeout=60000 --hookTimeout=180000`: 75파일 통과·3 skipped, **733 통과**·9 skipped(EXIT 0).
- `pnpm --filter @bozone/{api,db,jobs,web} typecheck` 통과. eslint(key-loss·devices·errors·keys·key-loss.test·back/jobs/src·test·m9-shred·m9-enroll) 오류 0. prettier(변경 소스·문서) 통과. `tooling/docs-api-check` 8/8.
- codegen을 다시 생성해 비교했고 커밋 전 `generated.ts`와 같다(G4, 임시 파일 삭제). OpenAPI는 이번 반영에서 바뀌지 않았다.
- characterize: `back/api/test/characterize/**` 변경 0(git status). devices 특성화도 전체 실행에서 통과했다(G3).
- 변이 확인: 작업 트리는 건드리지 않았다. `back/db`·`back/api`·`back/jobs`를 스크래치에 복사해 변이를 넣고 해당 테스트만 돌렸으며, 끝난 뒤 삭제했다.

| 변이 | 결과 |
|---|---|
| (기준) 복사본 그대로 | m9-shred 15/15, key-loss 12/12 통과 |
| M1: 청구 루프의 서명 선무효화 줄 제거 | m9-shred **2건 실패**(draft 청구 서명 `live`, 세대 2 재서명) |
| M2: 고객 UPDATE를 `SET medical_note_enc = NULL, rrn_enc = rrn_enc`로(옛 형태) | beforeAll의 batch(1)가 `customer_rrn_storage disabled`로 실패 → **EXIT 1** |
| H1(DB): begin의 전 세션 폐기 제거 | m9-shred **1건 실패**(`sessions: 1`) |
| H1(API): `/devices/first` TOTP 게이트 끔 | key-loss **1건 실패**(`expected 500 to be 403`. 아래 R1 참고) |
| L1: 선언 시 세션 폐기 무력화 | m9-shred **2건 실패** |
| jobs: 배치 실패 격리 제거(`throw e`) | key-shred **1건 실패**(U3 실패가 U4를 막지 않음) |

### 항목별 확인
- **H1 해결(이중 방어).**
  - `key_shred_begin`이 그 사용자의 모든 살아 있는 세션을 `key_loss`로 폐기한다(`0018:180-182`, CHECK 허용값).
  - `/devices/first`는 재시작(세대가 있고 전부 shredded)이면 최근 TOTP가 없을 때 403 `mfa_required`다(`devices/routes.ts:83-90`). 1차 재현(MFA가 오래된 비기기 세션 → 201)은 회귀 테스트에서 403이다.
  - 무상태 액세스 토큰이 10분 남는 문제: 폐기된 세션의 토큰은 ① step-up(`auth_session_mfa`가 `revoked_at IS NULL`을 요구)으로 MFA를 새로 얻을 수 없다. ② TOTP 재설정은 409 `totp_already_enabled`다. ③ 게이트를 통과해도 `auth_session_bind_device`가 살아 있는 세션을 요구해 트랜잭션 전체가 롤백된다(위 API 변이에서 500으로 확인).
  - 재시작 외 경로에서 그 10분 동안 할 수 있는 것은 기존과 같은 비민감 조회뿐이다. 민감 열람은 최근 MFA가 필요하고 ①이 막는다. 새 위험은 없다.
  - 처음 등록(세대 0)은 바뀌지 않았다(characterize 그대로). 살아 있는 세대가 있으면 DB 거부 → 409로 기존 동작이다. 알림 메일은 커밋 뒤 보내고 개인정보가 없으며, 실패해도 warn만 남긴다. 감사는 `method:'restart'`.
- **M1 해결.** 선택된 청구마다 살아 있는 서명을 먼저 무효화한다(`0018:223`, 이미 draft인 청구 포함). 그 뒤 상태 복귀, 그 뒤 획 NULL을 각각 별도 UPDATE로 하므로 `signature_immutable`의 두 예외를 따로 통과한다. 회귀 테스트가 `live:false`와 같은 역할 재서명 성공을 고정한다.
- **M2 해결.**
  - DB: 열마다 조건부 UPDATE(`0018:228-259`·`269-286`). 상태 복귀(225)가 값 NULL(229·236)보다 먼저라 내용 잠금(0007)을 통과한다.
  - jobs: begin을 먼저 전부 돌리고, 세대마다 try/catch로 격리한다. 실패는 `failed` 수와 stderr 한 줄(200자, URL 가림)로 남기고, 실패가 있으면 종료 코드 1이다.
- **L1·L2·L3·L4 해결.**
  - L1: 선언 때 그 세대 기기에 묶인 세션만 폐기한다.
  - L2: 삭제된 고객의 계좌는 표시하지 않는다. 첨부는 draft로 돌아온 살아 있는 청구일 때만 표시한다. 같은 배치에서 청구 루프가 파일 루프보다 먼저 돌아 판정이 맞다.
  - L3: 사용자 단위 advisory 잠금 + API에서 23505를 409로.
  - L4: 커밋 뒤 메일 실패 시에도 202·200을 유지하고, 로그에는 오류 이름만 남긴다.
- **0017 보장 약화 없음.**
  - `key_loss_declare`: 0017 본문과 같고 세션 폐기 1문장만 추가됐다.
  - `key_loss_cancel_by_token`: 세대 대조가 추가돼 더 엄격하다. 거부 시 토큰 소비는 롤백된다.
  - `device_first_setup`: 잠금만 추가됐다.
  - `signature_immutable`·`sensitive_reentry_check`: 1차와 같다.
  - CREATE OR REPLACE는 기존 GRANT를 유지하고, 새 함수 6개의 EXECUTE는 bz_jobs뿐이다(1차 재현과 같은 구조). search_path 고정과 owner bz_owner도 그대로다.

### 새 지적 (비차단)
- **R1 (Low). 폐기된 세션의 토큰이 최근 MFA를 가진 채 재시작하면 500이다.** 예: 정상 사용자가 begin 직전 5분 안에 step-up한 경우. `bind device: session not found`가 매핑되지 않아 생긴다(`devices/routes.ts` catch). 보안 문제는 아니고(롤백된다), 수정 제안은 이 메시지를 401 `unauthorized`(재로그인 안내)로 매핑하는 것이다. `/devices/:id/use`는 이미 catch-all 404다.
- **Info.** L1 때문에 선언하면 "남은 기기"의 세션도 폐기된다. 세션으로 취소하려면 다시 로그인(TOTP)해야 한다. docs/api/key-loss.md에는 적혀 있다. T1-3 화면이 선언 뒤 401 → 재로그인 → 취소 흐름을 처리해야 한다.
- **Info.** 요청(request) 메일이 실패해도 202다. 사용자는 메일을 받지 못하고 재요청(5회/시간) 한도 안에서 다시 시도한다. 응답만으로는 구분할 수 없다. 화면 문구에 "메일이 오지 않으면 다시 요청"을 넣길 권한다.
- **Info.** jobs stderr의 PG 메시지(최대 200자)에는 트리거 문구의 uuid가 들어갈 수 있으나 개인정보는 없다.

### 수정 요청 요약
- 필수 없음. R1은 다음 커밋이나 T1-3에서 매핑을 추가하길 권한다.
- (다) 조건 ①②④와 조직 owner 알림은 code 문서의 남은 이슈로 T2·후속 TASK에 넘어갔다. 확인함.
