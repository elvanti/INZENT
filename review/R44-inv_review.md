# R44-inv 검수: 보안 불변식 bz_migrator 예외 + cli-pg 정리 (main CI 빨강 수정, 미커밋)

- 일자: 2026-11-21 / 검수: code-reviewer(반박 검토, AGENTS.md §8)
- 대상: `back/db/test/invariants.ts`, `back/db/test/invariants.test.ts`, `back/jobs/test/cli-pg.test.ts` (작업 트리 diff)
- 근거 문서: `plan/decisions.md` D-029, `back/db/migrations/0000_m0_base.sql` 역할 블록, `back/jobs/README.md` 방식 A(30~65행), `review/R44_review.md` S1·S3, `.github/workflows/ci.yml` db-postgres(116행)

## 판정: PASS (권고 2건, 보안 경계 약화 없음)

예외는 D-029("슈퍼유저 또는 bz_owner 구성원이 마이그레이션")가 이미 승인한 구조를 불변식에 반영한 것이다. 원래 규칙의 의도(앱 역할 bz_app·bz_crypto·bz_jobs·bz_operator·bz_owner가 서로 권한을 물려받지 않음)와 충돌하지 않는다. 예외 범위는 (member=bz_migrator, role=bz_owner) 한 쌍뿐이다. 조건을 어기면 위반으로 남는다(fail-closed). 앱 역할 5종에 대한 검사는 바뀌지 않았다.

## 실행
- `npx vitest run back/db back/jobs`(PGlite, Node default): **23 files passed, 1 skipped / 330 passed, 6 skipped**. 실 PG(cli-pg `describe.skipIf(!PG_URL)`)는 로컬에서 **미검증**이다. CI db-postgres 재실행으로 확인해야 한다.

## 반박 관점별 확인

1. **원래 의도**: 0000은 bz_migrator를 모른다(이름을 모르므로 검사하지 않는다는 R44 S3 ③). 이번 변경은 bz_migrator를 특권 속성 검사에 넣었다(invariants.ts:10). 따라서 이전보다 **강화**됐다. 이전에는 bz_migrator의 CREATEROLE·CREATEDB를 아무도 잡지 않았다.
2. **우회**
   - 이름 위장: 역할 이름은 클러스터에서 유일하다. 따라서 "bz_migrator인 척"하려면 그 역할 자체가 돼야 한다. 다만 **bz_가 아닌 이름의 역할이 bz_owner·bz_crypto의 구성원인 경우는 원래부터 검사하지 않는다**(invariants.ts:27 `u.rolname like 'bz\_%'`). 이번 diff가 만든 구멍은 아니다(아래 L1).
   - 간접 멤버십: pg_auth_members의 직접 행을 bz_* 구성원 전부에 대해 나열한다. 그래서 체인의 각 고리가 따로 잡힌다. bz_migrator→bz_app(테스트로 확인), bz_migrator→비bz 역할(g≠bz_owner라 위반), bz_owner→X(u=bz_owner라 위반)를 모두 잡는다. 재귀 쿼리가 없어도 bz_* 범위에서는 빈틈이 없다.
   - bz_owner의 상위 멤버십: bz_owner 자신의 행이 위반으로 잡힌다. 따라서 bz_migrator가 bz_owner를 거쳐 다른 권한을 얻는 경로는 막혀 있다.
   - ADMIN OPTION: 행마다 판정한다. 그래서 PG16+에서 grantor가 다른 행이 여럿이어도 하나라도 admin이면 위반이다. INHERIT·SET 옵션은 예외 조건에 없다. 이 옵션들은 권한을 줄이는 쪽이라 약화 요인이 아니다.
   - REPLICATION: 6개 역할 모두 원래부터 검사하지 않는다(L2).
3. **운영 정합**: README:59 `CREATE ROLE bz_migrator LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB IN ROLE bz_owner`는 슈퍼유저가 실행하고 ADMIN OPTION이 없다. 예외 조건과 맞는다. cli.ts의 마이그레이터 검사(CREATEROLE·CREATEDB 금지)와도 같다. 단 **R44 S1이 권고한 "배포 밖 NOLOGIN 잠금"을 적용하면 이 불변식이 위반으로 판정한다**(M1).
4. **cli-pg 정리**: afterAll은 단계마다 try/catch로 계속 진행하고, 마지막에 남은 역할이 있으면 throw한다. 스냅샷 전에 실패하면 기본값(`preexisting = ROLES`, `migratorWasOwnerMember = true`)이라 아무것도 지우지 않는다(cli-pg.test.ts:131). 원래 있던 역할은 지우지 않는다. 지우는 순서는 구성원(bz_migrator)부터다. 정리 계획은 순수 함수로 분리했고 단위 테스트가 있다. CI는 `--no-file-parallelism`(ci.yml:116)으로 직렬 실행하므로 다른 파일과 경합하지 않는다. 비밀번호(cli-pg.test.ts:76-77)는 되돌리지 못한다. CI 일회성 PG에서는 무해하다. 공유 PG(N51 집 서버)에서는 기존 bz_migrator·bz_jobs의 비밀번호가 `bz_ci_only`로 바뀐다(L3).

## 발견

| 심각도 | 파일:줄 | 문제 | 제안 |
|---|---|---|---|
| 중(M1) | back/db/test/invariants.ts:23, invariants.test.ts:107-109 | 예외 조건이 `rolcanlogin`을 요구한다. 그래서 R44 S1이 권고한 "배포 밖 `ALTER ROLE bz_migrator NOLOGIN` 잠금" 상태(더 안전한 상태)를 위반으로 판정한다. 보안 약화는 아니다(fail-closed). 다만 운영 DB에 불변식을 돌리면 권고 runbook과 충돌한다. | LOGIN 조건을 빼서 NOLOGIN도 허용한다(NOLOGIN 대조 테스트는 "위반 아님"으로 바꾼다). 또는 LOGIN 요구가 의도라면 R44 S1의 NOLOGIN 권고를 철회한다고 README에 적는다. Master 결정 |
| 하(L1) | back/db/test/invariants.ts:27 | 멤버십 검사가 구성원 이름 `bz_%`에만 걸린다. `deploy` 같은 비bz 역할이 bz_owner·bz_crypto의 구성원이어도 잡지 않는다. 이번 diff 이전부터 있던 한계다. | 후속: 그룹 쪽(`g.rolname like 'bz\_%'`)도 검사 대상에 넣는다. 승인된 구성원(bz_migrator→bz_owner)만 허용한다 |
| 하(L2) | back/db/test/invariants.ts:10-11 | 특권 속성에 `rolreplication`이 없다(0000 검사에도 없다). REPLICATION을 가진 역할은 물리 복제로 RLS를 우회해 전체 데이터를 복사할 수 있다. 원래부터 있던 한계다. | 후속: 불변식과 0000 후속 마이그레이션 검사에 `rolreplication`을 추가한다 |
| 하(L3) | back/jobs/test/cli-pg.test.ts:76-77 | 원래 있던 bz_migrator·bz_jobs의 비밀번호를 바꾸고 되돌리지 않는다. CI에서는 무해하다. N51 공유 PG에서 돌리면 기존 비밀번호가 깨진다. | 파일 머리 주석에 "공유·운영 PG에 BZ_PG_URL을 주지 말 것"을 적는다 |
| 하(L4) | back/db/test/invariants.test.ts:85-94 | `had=true`(실 PG에 bz_migrator가 원래 있던 경우)에서 복원할 때 그룹 목록만 비교하고 admin_option은 비교하지 않는다. 그래서 ADMIN OPTION 대조 테스트 뒤에 bz_migrator가 admin을 가진 채 남을 수 있다. 직렬 CI에서는 cli-pg가 정리하므로 보통 `had=false`라 발생하지 않는다. | 복원 시 `revoke admin option for bz_owner from bz_migrator`를 무조건 실행하거나, before에 admin_option을 함께 기록한다 |
| 정보 | back/jobs/test/cli-pg.test.ts:139-147 | 원래 없던 역할이 준비 도중 실패해 만들어지지 않으면 `drop owned by` 단계가 "role does not exist"로 실패한다. 이 실패가 failed에 쌓여 afterAll이 throw한다. 원래 실패를 가리지는 않지만 오류 메시지가 하나 더 붙는다. | 선택: `drop owned`를 `do $$ … if exists … $$`로 감싼다 |

## 결론
CI 수정으로 커밋해도 된다. M1(NOLOGIN 잠금 허용 여부)은 운영 runbook(R60·P5) 전에 Master가 결정한다. L1·L2는 원래부터 있던 한계라 별도 후속 항목으로 둔다.
