# PR #28 검수 — feat(TASK-012) M2 tenancy_auth

- 검수일: 2026-11-18 / 검수자: code-reviewer(독립 반박 검토)
- 대상: `feat/TASK-012-m2-tenancy-auth` head e8ddfa7, base=#27 브랜치 대비 diff만
- 기준: tasks.md TASK-012 done_when(L111), schema.md §3-2·§4·§4-1·§4-2·§7, 미결 N1·N30

## 판정: FAIL (차단 3, 테스트 공백 2, 비차단 7)

done_when 대조
| 조건 | 판정 |
|---|---|
| 테이블마다 FORCE RLS+정책+열 GRANT가 같은 마이그레이션 | 충족(불변식 확인) |
| 011 래퍼로 격리 테스트 통과 | 부분: SELECT·bz_app만. §4-2는 SELECT/UPDATE/DELETE/INSERT 요구(TASK-018 이관) |
| 개인 가입 시 1인 조직 테넌트 | 충족(`signup_solo`) |

done_when 형식은 대체로 충족하지만, PR이 스스로 고쳤다고 한 I3(동의 없는 멤버 추가 후 연락처 열람)를 아래 B1·B2로 그대로 재현했다.

## 차단
**B1. admin이 아무 사용자의 개인정보를 읽는다** — `0002_m2_tenancy_auth.sql:176-177` `tenant_member_read`에 membership `status` 조건이 없다.
admin이 `invited` 멤버십(203-204행이 허용하는 유일한 형태)을 다른 테넌트 사용자 UUID로 넣으면 그 사람의 email·name·phone·company를 바로 읽는다. 재현(검수자 테스트 R1): TA admin이 OB(테넌트 B 소유자)를 invited로 추가 → `select email, phone, name from app.app_user where id=OB` → `ob@x.com` 반환. `left` 멤버도 계속 보인다(R10).
→ 개선: `m.status = 'active'`(필요하면 `'suspended'`도)로 제한한다. 초대 대상 표시는 invitation.email로 충분하다.

**B2. invited를 active로 바꾸는 우회** — `:205-207` admin_write_upd, `:260` `GRANT UPDATE (role, status, joined_at, left_at)`.
INSERT만 invited로 묶고 UPDATE는 묶지 않아, admin이 곧바로 `update … set status='active', joined_at=now()`를 실행할 수 있다(R2: 성공). I3 수정이 무력화된다.
→ 개선: BEFORE UPDATE 트리거로 `OLD.status='invited' → NEW.status='active'`는 `current_user = 'bz_owner'`(수락 DEFINER 함수, TASK-015)일 때만 허용한다. `joined_at`은 bz_app UPDATE GRANT에서 뺀다. 회귀 테스트도 추가한다.

**B3. 테넌트 admin이 플랫폼 통제 기능 플래그를 켠다** — `:226-229`, `:287-288`.
admin이 `tenant_feature_flag`에 `customer_rrn_storage=true`를 넣으면 `feature_enabled()`가 true를 돌려준다(R3). schema §0 A1은 고객 DB 주민번호 저장을 이 플래그로 막고, N1은 활성화를 법률 자문 결과에 묶는다. `org_escrow`(N30 대기)도 같은 경로로 켤 수 있다.
→ 개선(추천): bz_app의 INSERT/UPDATE GRANT와 admin_write 정책을 없애고, 쓰기는 bz_operator나 마이그레이션 시드만 하게 한다. 테넌트가 고를 수 있는 플래그가 필요하면 `ref.feature_flag`에 `tenant_toggleable boolean`을 두고 정책에서 확인한다. 사용자 결정 D3.

## 테스트 공백(변이 검사로 확인, 병합 전 보강 권고)
- T1. `:239`의 `AND m.status='active'`를 지워도 89 테스트가 모두 통과한다. PR이 주장한 "소속 아닌 테넌트로 세션 전환 불가"에서 invited·left 멤버십 경로를 검증하는 테스트가 없다.
- T2. `signup_solo`에서 `SET search_path = pg_catalog, pg_temp`를 지워도 모두 통과한다. → 불변식 추가: `prosecdef`인 함수는 `proconfig`에 `search_path`가 있어야 한다.
- 잡힌 변이: membership tenant_isolation `USING(true)` → 3 FAIL, `set_config(…, false)` → 4 FAIL, invite_only_insert 삭제 → 2 FAIL.

## 비차단
1. `src/tenant.ts:62-74` withUser는 주석과 달리 `app.role`·`app.tenant_id`를 비우지 않는다. 세션 SET 오염 시 `app.current_role()='owner'`가 남는다(R5). 지금은 tenant가 NULL이라 악용 경로가 없지만 취약하다. → `set_config('app.role','',true)`·`('app.tenant_id','',true)`를 명시하고, 기존 컨텍스트 검사에 role도 넣는다.
2. owner가 자기 역할을 낮추면 owner 없는 테넌트가 된다(R4, 작성자 Minor). → 트리거로 마지막 활성 owner의 강등·이탈을 막는다.
3. `:196` membership self_read 때문에 테넌트 A 컨텍스트에서 본인의 B 멤버십과 B tenant 이름이 보인다(R9). 의도된 전환 목록이지만 §4-2 문구("A 컨텍스트에서 B 모든 테이블 0행")와 어긋난다. schema에 예외로 기록한다.
4. 격리 자동 테스트(`test/isolation.test.ts`)는 SELECT·bz_app만 본다. `app.tenant`(id)·`auth_session.active_tenant_id`는 수집 대상이 아니다(별도 테스트는 있음). TASK-018에서 INSERT/UPDATE/DELETE와 다른 역할로 넓힌다.
5. `:315` 전역 `ALTER DEFAULT PRIVILEGES REVOKE EXECUTE … FROM PUBLIC`는 마이그레이터가 이후 만드는 모든 함수에 적용된다. 이후 마이그레이션의 `CREATE EXTENSION` 함수도 bz_app EXECUTE를 잃을 수 있다(추정, 미검증). M3에서 확장을 추가할 때 확인한다.
6. FK 존재 오라클: admin이 임의 UUID로 membership을 넣어 보면 23503 여부로 계정 존재를 알 수 있다. B1을 고치면 영향은 존재 여부뿐이다.
7. 정지·종료 테넌트로 세션을 전환할 수 있다(작성자 Minor). TASK-015/016에서 처리한다.

## 양호 확인
- signup_solo: `SECURITY DEFINER` + `search_path` 고정, 객체를 전부 스키마로 한정, 동적 SQL 없음 → 주입 경로 없음. 컨텍스트가 있으면 거부, 종료 시 local 값 비움(R6 확인). 함수 PUBLIC EXECUTE 회수.
- 비밀 열(password_hash·token_hash·secret_kms_enc·code_hash)은 bz_app SELECT 시 42501(R7). assistant가 스스로 배정 행을 넣으면 42501(R8).
- 폐기 세션 되살리기 트리거, owner 승격 차단, 소유자 bz_owner 이전, FORCE RLS 불변식.

## 사용자 결정
- D1 Q-P6: (c) PGlite로 로컬·단위 검증하는 것은 승인을 권고한다. 단 CI에 `postgres:17` 서비스 컨테이너 잡을 추가해, 같은 `packages/db` 테스트를 실제 LOGIN 역할과 node-postgres 풀로 돌리는 것을 TASK-014 착수 전 게이트로 두길 권고한다. PG17 차이, 실제 풀 누수, `session_user` 검증을 한 번에 확인할 수 있다.
- D2 schema §4 보강: "권한 부여 테이블(membership·assistant_assignment·invitation·support_access_grant·flag) 쓰기는 owner/admin만, 활성화는 본인 수락 DEFINER만"을 §4 원칙으로 넣는 것을 채택 권고한다. architect 반영.
- D3 기능 플래그 쓰기 권한(B3): A) 운영자·시드만(추천) B) 플래그별 `tenant_toggleable` C) 현행 유지(비추천, N1 우회).
- D4 §7의 M2를 0002/0003으로 나누는 안: 승인을 권고한다. schema §7 표 갱신 필요(architect).
- D5 마이그레이터 역할 = 슈퍼유저 또는 bz_owner 구성원: 배포 runbook(N34)에 명시.

## 검증(실제 실행)
- worktree(head e8ddfa7)에서 `pnpm install --frozen-lockfile` → `npx vitest run packages/db` → `Test Files 6 passed / Tests 89 passed`
- `npx tsc --noEmit -p packages/db/tsconfig.json` 오류 없음, `npx eslint packages/db` exit 0
- 공격 테스트 R1~R10(임시 파일 `packages/db/test/zz-review-attack.test.ts`, 실행 후 삭제): R1·R2·R3·R4·R5·R9·R10 성공(문제 재현), R7·R8 42501(정상 차단), R6 정상
- 변이 5종(각 실행 후 `git checkout` 원복): 위 표
- `gh pr checks 28` → pass. 실제 PG17·풀: 미검증
