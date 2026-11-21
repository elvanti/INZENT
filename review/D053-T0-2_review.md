# D-053 T0-2 반박 검토 — 0017 기기 등록·분실 기반

- 대상: `back/db/migrations/0017_m9_device_enrollment.sql`(미커밋), `back/db/test/{m9-enroll,fixtures-m9,isolation,m0-m1,m2-keys}.test.ts`, `tooling/erd/groups.json`, `docs/erd/*`, `code/D053-T0-2.md`
- 기준: D-024, D-028, D-049 D3, D-053(N29 1~5, N31 (a)~(d), G1~G5), AGENTS §8, 0003·0004·0015·0016 관례
- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용) / 2026-11-21

## 판정: **FAIL** (High 1건. 수정은 한 줄 수준이라 그 부분만 다시 검토하면 PASS 가능)

## 실행 검증
- `npx vitest run back/db/ --testTimeout=60000`: 18/21 파일, 315 통과, 2 실패. 실패 2건은 환경 문제다. m9-auth는 다른 워커의 node_modules 갱신 중 drizzle `node-postgres` ENOENT가 났고, invariants는 hook 60초 타임아웃이 났다. 대상 6파일(m9-enroll·m2-keys·m0-m1·isolation·invariants·m9-auth)만 `--hookTimeout=180000`으로 다시 돌려 **108/108 통과**했다.
- 공격 재현: /tmp 임시 vitest(PGlite)로 bz_app·bz_jobs 역할과 컨텍스트를 직접 걸어 SQL을 시도했다. 임시 파일은 삭제했다.
- 확인하지 못한 것: 실 PG(`db-postgres`, READ COMMITTED 동시성)는 로컬 금지라 돌리지 않았다. `pnpm erd:check`는 이 환경 node에 TS 타입 제거가 없어(ERR_NO_TYPESCRIPT) 실행하지 못했다. CI에서 확인해야 한다.

## 지적

### High
**H1. 배정 assistant가 재래핑 슬롯을 쓰레기 래핑본으로 선점한다. 그 결과 정상 재래핑이 막히고, 복호화할 수 없는 기기가 활성화된다.** `0017:114-125`(120-121행 pending 분기)
- 0003의 `submit_by_dek_owner` 정책은 "DEK 소유자 또는 배정 assistant"에게 INSERT를 허용한다. 0003에서는 active 기기만 래핑 대상이었고, 기존 DEK의 active 기기 슬롯은 DEK를 만들 때 이미 채워진다. 그래서 선점이 불가능했다(0003:239 주석이 막으려던 공격이다). 0017이 pending(rewrapping) 기기를 래핑 대상으로 열면서 이 전제가 깨졌다.
- 재현: PA가 등록 → verify(DA2) → confirm 순으로 rewrapping에 들어간다. 이때 SA(assistant, TA)가 `insert into app.data_key_wrap (KA, 새기기, …, '\xdead','\xdead')`를 넣으면 **성공**한다. 이어서 PA가 정상 래핑본을 넣으면 `data_key_wrap_pkey` 충돌이 난다. `device_enroll_missing`은 빈 목록을 돌려주고 `device_enroll_activate`는 **성공**해 새 기기가 active가 된다. 새 기기는 KA를 열 수 없다. 기존 기기를 폐기하면 그 DEK는 영구 손실된다. bz_app에는 래핑본 UPDATE·DELETE 권한이 없어 사용자가 복구할 수도 없다.
- 수정 제안(검증함): pending 분기에 `AND d.user_id = app.current_user_id()`를 추가한다. 같은 재현에서 assistant INSERT는 거부되고 소유자 INSERT는 통과했다. 가능하면 테스트 1건(assistant 선점 거부)도 추가한다.

### Medium
**M1. 승인 기기를 인자로만 받는다. 세션 기기와 묶여 있지 않다.** `0017:236-244`, `273-284`, `334-348`
- `withUser`는 `app.device_id`를 걸지 않는다. 따라서 그 사용자의 세션이면 어느 것이든 `p_approver_device`에 본인의 아무 active 기기 id(SELECT로 볼 수 있음)를 넣어 verify→confirm을 진행할 수 있다. 재현에서는 기기 컨텍스트 없이 DA2 명의로 code_verified·rewrapping까지 성공했다. 쓰레기 래핑본(H1 수정 후에도 본인 세션이면 가능)을 넣어 activate하면 공격자 기기가 active가 되고, **이후 새 DEK가 모두 그 기기로도 래핑된다**. 서버는 래핑본 내용을 검증할 수 없다.
- D-024는 이 게이트를 "토큰 dev = 요청 기기"로 API가 맡는다고 정했으므로 차단 사유로 보지 않는다. 다만 0017 머리말은 "DB가 강제"라고 쓰고 있다. 수정 제안: ① T1-1 done_when에 "approver = access 토큰 `dev`, 인자 무시" 테스트를 명시한다. ② 방어 심층화로 등록 함수를 `app.device_id`를 거는 컨텍스트에서 부르게 하고 `p_approver_device = app.device_id`를 검사한다(0003 `own_device_wrap`과 같은 방식).

**M2. 유예 중 '민감 쓰기'가 막히지 않는다(N31 구현 범위 2).** `0007:240-250` `assert_dek_owner`
- loss_pending 상태에서 OB가 기존 active DEK로 `customer.medical_note_enc`를 UPDATE하면 **성공**한다. 차단되는 것은 새 DEK뿐이다. N31 ②-2는 "24시간 유예 동안 민감 쓰기·비대면 링크 발급을 차단"이라고 정했다. 유예 중 저장한 값은 shred 때 사라지므로 데이터 유실로 이어진다.
- T0-2 done_when 범위(새 DEK·링크)는 충족한다. 이 항목을 T0-2와 T1-2 중 어디서 맡을지 Master가 정해야 한다. DB에서 막는다면 `assert_dek_owner`에 `EXISTS(key_generation g … g.status='active')`를 추가하는 CREATE OR REPLACE가 가장 작은 수정이다.

### Low
- **L1. 진행 중이던 등록이 분실 선언 뒤에도 살아 있다.** `0017:392-409`. loss_pending 중에도 confirm과 새 기기 재래핑 INSERT가 **성공**하고, 취소하면 바로 activate가 성공한다(재현함). 수정 제안: `key_loss_declare`에서 열린 등록을 cancelled로 바꾼다. 그러면 closed 트리거가 pending 기기와 부분 래핑본을 정리한다.
- **L2. code_verified·rewrapping 단계에는 기한이 없다.** `0017:250`의 만료 검사는 pending 단계만 본다. 코드를 대조하고 몇 시간 뒤에 지문 확인을 해도 통과한다. 수정 제안: confirm에 `code_verified_at > now() - interval '10 minutes'` 같은 기한을 둔다. 재래핑 재개는 기한 없이 유지해도 된다.
- **L3. 기존 loss_pending 행의 cooldown이 NULL이면 즉시 shredding할 수 있다.** `0017:107`. `NULL > now()`는 NULL이라 검사가 건너뛰어진다(재현: 0017 이전 형태의 행에서 shredding 허용). 수정 제안: `COALESCE(OLD.loss_cooldown_until, 'infinity') > now()`.
- **L4. 소급 선언 시각을 받아들인다.** `0017:99-102`. `loss_declared_at = now()-25h`, `cooldown = now()-1h`로 진입하면 유예 0이 된다(m2-keys 테스트가 이 경로를 쓴다). 지금은 bz_owner 함수만 UPDATE할 수 있어 실제 위험은 낮다. 이후 shred 경로(T1-2)가 같은 트리거를 신뢰하므로 `NEW.loss_declared_at >= now() - interval '1 minute'` 또는 `= now()`를 강제할 것을 제안한다. 그렇게 하면 m2-keys 헬퍼는 트리거 비활성 또는 shred 전용 경로로 바꿔야 한다.
- **L5. bz_app이 device_key를 직접 쓰는 경로가 남아 있어 함수 검증을 우회한다.** `0003:220-223`, `272-274`. pending 기기를 직접 INSERT할 수 있다(공개키 형식 검사·라벨 절단 없음, 유예 중에도 가능, 재현함). 직접 UPDATE로 `revoke_reason='generation_shred'`를 쓸 수도 있다(`device_revoke`의 사유 제한 우회, 재현함). API는 직접 쓰기를 쓰지 않는다(`devices/routes.ts`는 `device_first_setup`만 사용). 수정 제안: key_generation과 같은 원칙("함수로만")으로 `self_insert`·`self_update`를 DROP하고 INSERT·UPDATE GRANT를 회수한다.
- **L6. 서명 링크 가드와 선언 사이에 경합이 있다(실 PG READ COMMITTED).** `0017:187-197`. 가드는 세대 행을 잠그지 않는다. 선언 UPDATE는 FOR NO KEY UPDATE 잠금이라 FK의 KEY SHARE와 충돌하지 않는다. 그래서 선언과 동시에 커밋된 링크가 통과할 수 있다. 0003 `data_key_generation_check`에도 같은 경합이 있다(기존 문제). 수정 제안: 가드에서 `… FOR SHARE OF g`. N31 (c)의 shred 시 링크 폐기가 2차 방어선이다.
- **L7. 재입력 표시의 정합성 검사가 없다.** `0017:462-463`. bz_jobs가 TA 컨텍스트에서 TB의 DEK와 OB를 가리키는 행을 INSERT하면 **성공**한다. 수정 제안: 트리거로 `data_key.tenant_id = tenant_id`, `owner_user_id`·`lost_generation` 일치를 검사한다.
- **L8. 해결된 재입력 표시를 다시 고칠 수 있다.** `0017:458-459`. 이미 해결된 행의 resolved_at·resolved_via를 임의 값으로 바꿀 수 있다(재현함). 수정 제안: USING에 `resolved_at IS NULL`을 추가한다.
- **L9. 코드 해시가 6자리를 평문 sha256한 것이라면 DB가 유출됐을 때 즉시 역산된다.** `0017:23`. API(T1-1)는 서버 페퍼나 enrollment id를 섞은 HMAC을 쓰고, 그 내용을 컬럼 주석에 적을 것을 제안한다.

### Info
- 코드 무차별 대입 질문에 대한 답: 새 요청이 이전 등록을 취소하면서 시도 횟수가 초기화되지만, 코드를 모르는 쪽(승인자)이 추측해서 얻는 이득은 없다. 요청을 만든 쪽은 자기 코드를 이미 안다. 증폭 경로는 없다. 다만 비밀번호만 가진 공격자가 정상 등록을 계속 취소시키는 DoS와 pending 기기 행 무제한 증가는 가능하다. T1-1에서 요청 빈도 제한과 감사로 다룬다.
- 지문 대조는 DB 입장에서 "verify가 돌려준 값을 다시 보내는 단계"다. 사람이 실제로 대조했는지는 UI(T1-3)의 몫이다.
- 데드락 가능성: activate·verify(등록 → 기기 순)와 device_revoke(기기 → 등록 순)가 반대 순서로 잠근다. 데드락이 나면 PG가 40P01로 한쪽을 중단시키므로 무결성 문제는 없다. API가 재시도하면 된다.
- 유예 중에도 분실 대상 기기의 bz_crypto 래핑본 열람은 막히지 않는다. N31에 명시된 요구는 아니다. T1-2에서 판단할 사항이다.
- `key_loss_cancel_for`는 토큰의 세대를 대조하지 않는다. 현재는 토큰 만료와 일괄 무효화로 문제가 생기지 않는다.

## 기준별 확인 (통과 항목)
- N29-1: 해시 저장(32바이트 CHECK), 5회 후 locked(종착), 10분 CHECK, 지문 단계를 건너뛴 래핑 불가. 확인함.
- N29-2: rewrap_total·done과 missing 페이지로 재개할 수 있다. 확인함.
- N29-3 활성화 원자성: 세대 행 FOR UPDATE가 FK KEY SHARE와 충돌하고, 활성화 뒤 커밋하는 DEK는 deferred `check_wrapped`가 새 snapshot으로 막는다. 두 방향 모두 직렬화된다(추론, 실 PG 미실측). shredded·loss_pending 세대와 다른 세대 DEK는 거부됨을 확인함.
- N29-4 상한 3대: INSERT·UPDATE 트리거와 세대 잠금. 슈퍼유저 경로도 거부함을 확인함. revoked→active 재활성은 0003 전이 표가 막는다.
- N29-5 폐기: 래핑본 삭제, 세션 폐기, 열린 등록 취소. 확인함.
- N31 (a): `key_generation`의 bz_app UPDATE 회수가 완전하다. bz_app·bz_crypto·bz_jobs·bz_operator 모두 UPDATE 권한이 없다. 메일 토큰은 1회용이고, 선언 30분, 취소는 유예 끝까지 유효하며, 컨텍스트 없는 함수는 `auth_assert_no_context`를 호출한다. 오류 문구가 같아 존재 여부 오라클이 없다.
- DEFINER 함수: 새 함수 전부 `search_path = pg_catalog, pg_temp`, 소유자 bz_owner, PUBLIC EXECUTE 없음, bz_app에는 공개 함수 11개만 열려 있다(내부 `device_ctx_user`·`key_loss_cancel_for`는 닫힘). 확인함.
- CREATE OR REPLACE 2건: 0003 원본 대비 검사를 추가하기만 했다. `data_key_wrap_check`는 pending 분기만 늘었으며 H1 외에 약화된 부분은 없다.
- sensitive_reentry: 테넌트 격리(isolation 자동 테스트 포함), 담당자 가시성 범위(owner·admin 읽기, 해결은 owner_writable), bz_app INSERT 불가, 되돌리기 불가. 확인함.
- 테스트 변경(G3 취지): m0-m1은 같은 단언을 0016까지만 적용한 DB로 옮긴 것으로 약화가 아니다. m2-keys는 전이 표 단언을 유지하고 진입값만 바꿨다. 다만 거부 단언이 SQLSTATE만 보는 것은 기존 약점이다(메시지 대조 권장, Low). characterize 파일 변경은 없다.

## 수정 요청 요약 (재검토 범위)
1. (필수) H1: `data_key_wrap_check` pending 분기에 `d.user_id = app.current_user_id()`를 추가하고 assistant 선점 거부 테스트를 넣는다.
2. (권장, 같은 커밋) L1 선언 시 열린 등록 취소, L3 NULL cooldown, L5 device_key 직접 쓰기 회수, L8 해결 행 재수정 금지.
3. (결정 필요) M2 민감 쓰기 차단을 T0-2와 T1-2 중 어디서 맡을지. M1은 T1-1 done_when에 명시한다.

## 재검토 — 2026-11-22

- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용). 근거: `code/D053-T0-2.md`의 "반박 검토 반영"·"Low 반영" 절과 현재 미커밋 0017(md5 a88042a3…, 07:38 수정, 이후 바뀌지 않음)
- 범위: 1차 지적 H1·M2·L1~L8·머리말 정정. M1·L9는 T1-1로 넘겨 판정에서 뺐다. front/**(R47)는 범위 밖이다.

### 판정: **PASS** (차단 이슈 없음)

### 실행 검증
- `npx vitest run back/db --testTimeout=60000 --hookTimeout=180000`: 20파일 통과·1 skipped, **335 통과**·5 skipped.
- `npx vitest run back/api --testTimeout=60000 --hookTimeout=180000`: 39파일 통과·2 skipped, **263 통과**·3 skipped. DEK·sensitive·files·claims·claim-files·signing·signature-stroke·customers·devices가 모두 녹색이다. 0017 교체(assert_dek_owner·data_key_wrap_check)와 L5 REVOKE 때문에 active 세대 정상 경로나 `device_first_setup`이 깨진 곳은 없다.
- `npx tsc -p back/db --noEmit`, `npx eslint back/db`, `npx prettier --check back/db docs/erd tooling/erd`: 모두 통과.
- 공격 재현: 스크래치 임시 vitest(PGlite)로 돌렸고, 끝난 뒤 삭제했다. 결과는 아래 항목별 확인에 적었다.
- 확인하지 못한 것: 실 PG(`db-postgres`, READ COMMITTED에서 L6 잠금의 실제 대기)는 로컬 금지라 돌리지 않았다. `pnpm erd:check`는 이 환경의 node 22.22가 TS import를 처리하지 못해(ERR_UNKNOWN_FILE_EXTENSION) 실행하지 못했다. **둘 다 CI에서 확인해야 한다.** ERD 산출물은 새 3개 테이블(device_enrollment·key_loss_token·sensitive_reentry)을 keys 묶음에 담고 있고, dbml·keys.mmd에도 들어가 있는 것을 눈으로 확인했다.

### 항목별 반영 확인
- **H1 해결.** `0017:131`의 pending 분기에 `d.user_id = app.current_user_id()`가 들어갔다. 테스트 `재래핑 자리는 소유자만 채운다`가 assistant 거부와 소유자 통과를 함께 본다. 추가 재현도 모두 거부됐다. ① 배정 assistant가 새 DEK를 만들면서 pending 기기에도 래핑하는 변형 ② 다른 테넌트 OB가 KA를 PA의 pending 기기로 래핑 ③ bz_crypto의 래핑 INSERT(42501). 공개 서명 경로(0015 `sigreq_submit`)는 사용자 컨텍스트가 없어서 pending 기기로 래핑할 수 없다. 이 DEK는 누락 목록에 남고 소유자가 재래핑한다(의도대로다).
- **M2 해결. 0007 원본보다 약해지지 않았다.** `0017:139-153`은 0007의 두 검사(테넌트 컨텍스트 일치, 소유자 active DEK)를 문구와 순서까지 그대로 두고 세대 active 검사 하나만 덧붙였다. DEFINER·`search_path`·소유자 bz_owner는 유지된다. EXECUTE 권한도 CREATE OR REPLACE라 그대로다(bz_app·bz_crypto·bz_jobs true, bz_operator false 확인). 호출하는 트리거는 모두 "값이 바뀌고 NULL이 아닐 때"만 검사한다. 그래서 유예 중에도 청구 상태 전이나 비민감 필드 수정은 막히지 않고, `*_enc = NULL`(T1-2 shred)도 통과한다(재현함). 배정 assistant의 대리 쓰기도 같은 검사로 거부된다(재현함). bz_owner의 key_generation 읽기는 0003의 internal_read가 살아 있어 문제없다.
- **L1 해결.** `key_loss_declare`가 열린 등록을 cancelled로 바꾸고, 정리 트리거가 pending 기기와 부분 래핑본을 폐기한다. 선언 뒤 취소해도 되살아나지 않는다. 테스트가 있다.
- **L2 해결.** confirm에 코드 대조 후 10분 기한이 들어갔고, 메시지까지 대조하는 테스트가 있다. 재래핑 재개에는 기한이 없다(의도대로다).
- **L3 해결.** `COALESCE(OLD.loss_cooldown_until, 'infinity')`. 기한이 NULL이면 거부, 유예가 지나면 허용된다. 테스트가 있다.
- **L4 유지(추천 채택). 테스트 약화(G3)는 아니다.** `session_replication_role = replica`는 두 헬퍼(m2-keys `set`, m9-enroll `setGrace`)에서 **기한 열 하나를 과거로 옮기는 시간 이동에만** 쓴다. 검사 대상인 상태 전이 UPDATE는 모두 트리거를 켠 상태로 실행된다. m2-keys는 진입을 정상 값으로 트리거를 통과시킨 뒤에만 시간을 옮긴다. 거부 케이스(`shredded → *`, 건너뛰기, 세대 번호 변경)는 첫 UPDATE에서 바로 P0001이 난다. 트리거를 켠 채로 확인하는 반대 방향 단언도 따로 있다. 기한 변경 거부(`cannot be changed`), 24시간 미만과 소급 선언 거부(`24 hour grace`), NULL 기한과 유예 미경과 시 shredding 거부가 그것이다. 시간 이동이 없으면 shredding 허용 경로를 시험할 방법이 없으므로 이 방식이 타당하다. 실 PG 모드도 슈퍼유저 URL이라 그대로 동작한다.
- **L5 해결. 회귀 없음.** `self_insert`·`self_update`를 DROP하고 INSERT·UPDATE를 REVOKE했다. 테이블 단위 REVOKE라 0003의 열 단위 GRANT도 함께 회수된다(`has_any_column_privilege`가 false임을 테스트로 확인함). 다른 역할도 확인했다. bz_crypto·bz_jobs·bz_operator 역시 device_key INSERT·UPDATE가 false이고, bz_jobs의 직접 UPDATE는 42501이다. 이것은 원래 권한이 없던 것이다. `device_first_setup`은 DEFINER이고 0012의 `internal_setup` 정책으로 쓰므로 영향이 없다. api devices 테스트도 녹색이다. back/api/src·test·back/jobs·packages에 device_key 직접 쓰기는 없다(grep).
- **L6 해결.** `FOR SHARE OF g`. bz_owner가 key_generation UPDATE 정책(`internal_device_enroll`)과 소유권을 가지고 있어 RLS·권한 문제가 없다. xmax 테스트가 잠금 보유를 검증하고, coder 기록에 변이 확인도 있다. 실제 대기는 실 PG에서만 재현된다(CI).
- **L7 해결.** `sensitive_reentry_check`가 테넌트·소유자·세대 불일치를 거부한다. 테스트가 있다.
- **L8 해결.** USING에 `resolved_at IS NULL`을 넣었다. 되돌리기와 경로 변경이 모두 0행인 것을 테스트가 확인한다.
- **머리말 해결.** 6행(승인 기기 대조는 API), 15·16행(M2·L5)이 실제 동작과 맞는다.
- 회귀 범위: 기존 마이그레이션(0000~0016)과 characterize 파일은 바뀌지 않았다(git status).

### 새 지적 (모두 비차단)
- **Low N1. 열 수 없는 DEK 하나가 새 기기 활성화를 막을 수 있다.** `0017:396-402`. 활성화하려면 그 세대 active DEK 전부에 새 기기 래핑본이 있어야 한다. 그런데 배정 assistant가 만든 DEK의 기존 기기 래핑본이 깨져 있으면(악의 또는 클라이언트 버그) 승인 기기가 그 DEK를 풀 수 없다. 그러면 누락이 0이 되지 않는다. bz_app은 data_key 상태를 바꿀 수 없어서 DB에는 우회로가 없다. 0017 이전에는 이런 경우 그 DEK만 못 열었지만, 이제는 등록 전체가 막힌다. 수정 제안: T1-1·T1-3에서 "풀 수 없는 DEK" 처리 정책을 정한다. 예를 들어 표식 래핑본을 넣고 감사·재입력 표시를 남기거나, 소유자 전용 DEFINER 함수로 해당 DEK를 unrecoverable 처리한다.
- **Info N2.** L5 회수로 bz_app은 `label`·`storage_persisted`·`last_seen_at`도 갱신할 수 없게 됐다. 지금은 사용처가 없다. 기기 이름 변경 같은 기능을 넣으려면 DEFINER 함수가 필요하다.
- **Info N3.** `sensitive_reentry_check`는 잃은 세대가 shredding·shredded인지는 보지 않는다. 지금은 bz_jobs만 INSERT하므로 위험이 낮다. T1-2의 shred 함수 범위에서 다룬다.
- **Info N4.** 유예 중 거부는 P0001 문구(`owner keys are under loss declaration`, `signing link: …`)로 올라온다. T1-2 API가 이를 5xx가 아닌 도메인 오류(409 또는 423 계열)로 바꾸는지 테스트로 확인해야 한다.
