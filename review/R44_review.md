# R44 jobs CLI·DB 역할 분리 검수 (§8 반박 검토 겸함)

- 일자: 2026-11-21 / 검증자: reviewer.
- 대상: 작업 트리의 `back/jobs/**`와 `code/R44.md`. back/api의 R42 변경은 대상이 아니다.
- 기준:
  - plan/tasks.md R44 행과 P4 done_when
  - D-029(마이그레이션 실행 역할), D-045, D-046
  - refactor/plan-review.md M6, refactor/outbox-status.md
- 작업자 주장은 코드·마이그레이션 대조와 직접 실행으로 따로 확인했다.

## 판정: PASS (차단 0, 권고 6, 참고 3)

보안 판단(1~3)은 D-029의 범위 안에서 맞다. 다만 **마이그레이터 URL을 어디에 두는지가 이 설계의 실제 경계**다. 운영 분리 규칙(권고 S1)과 역할 검사 보강(권고 S3)을 P5 전에 반영할 것을 권한다.

## 실행 결과

| 명령 | 결과 |
|---|---|
| `npx vitest run back/jobs` | 2 passed, 1 skipped, 3 files. 테스트 20 passed, 1 skipped. 건너뛴 것은 `cli-pg.test.ts`(BZ_PG_URL 없음). exit 0 |
| `pnpm lint` / `pnpm typecheck` | exit 0 / exit 0 |
| `pnpm --filter @bozone/jobs build` | 성공, `dist/cli.js` 793KB. 외부 정적 import는 `pg`뿐 |
| `node back/jobs/dist/cli.js --help` | 사용법 출력, exit 0 |
| `… cli.js nope` | exit 2 |
| `BZ_DB_URL_JOBS='postgres://bz_jobs:S3cretPw@127.0.0.1:1/x' … audit:verify` | stderr `{"level":"error","cmd":"audit:verify","error":"Error: connect ECONNREFUSED 127.0.0.1:1"}`. 비밀번호·URL 없음, exit 1 |
| 이동한 3개 파일 diff(HEAD 대비) | 삭제 줄은 각 1줄(`./sql.js` → `../sql.js` import)뿐이다. 나머지는 추가만 있다(`HANDLERS`·`runDispatch`, `verifyAllChains`, `readSeedDir`). **기존 로직은 그대로다** |

## 1. bz_migrator 권한 경계

- **D-029와 일치한다.** D-029는 "마이그레이션은 슈퍼유저 또는 `bz_owner` 구성원이 실행"이다. `bz_migrator LOGIN … IN ROLE bz_owner`는 그 두 번째 형태이고, 슈퍼유저가 필요 없으므로 더 나은 쪽이다.
- **그러나 사실상 스키마 소유자다.** 마이그레이션 루프(0002:433~, 0003:320~, 0004:206~)가 모든 객체를 bz_owner로 넘긴다. bz_migrator는 bz_owner 권한을 상속하므로 다음을 할 수 있다.
  - FORCE RLS(42곳)를 `ALTER TABLE … NO FORCE`·`DISABLE ROW LEVEL SECURITY`로 끈다.
  - 감사 보호 트리거를 지운다.
  - 모든 테넌트의 암호문·래핑 키를 읽는다.
- 이 권한은 마이그레이션에 필요해서 피할 수 없다. 그러므로 **이 URL이 어디에 있느냐가 경계 그 자체다.**
- **api나 상주 jobs 컨테이너(outbox 루프, audit 크론)에 `BZ_DB_URL_MIGRATOR`를 함께 넣으면,** 그 컨테이너 하나가 뚫렸을 때 RLS·감사 무결성 보장이 모두 무너진다.
- **분리 권고가 필요하다(S1).**
  - 마이그레이터 URL은 배포 때 한 번 도는 일회성 작업(migrate → bootstrap → seed:import)에만 준다.
  - api·상주 jobs에는 `BZ_DB_URL_JOBS`(와 api의 bz_app·bz_crypto)만 준다.
  - 가능하면 배포 밖 시간에는 `ALTER ROLE bz_migrator NOLOGIN`(슈퍼유저)로 잠그는 runbook을 둔다.

## 2. seed:import·bootstrap을 마이그레이터로 돌리는 것

- **최소 권한은 아니다.**
  - 두 명령이 쓰는 것은 `ref.kms_key_version`, `ref.claim_template`·`insurer`·`insurer_line`·`claim_form_layout`뿐이다.
  - `ref` 테이블 INSERT·UPDATE만 가진 전용 역할(예: `bz_seeder`)이면 충분하다. 그러면 seed 데이터 경로가 오염돼도 DDL·RLS 해제는 불가능하다.
- **오픈 시점에는 허용한다.**
  - 지금은 migrate와 같은 배포 단계에서 순차 실행되므로, 같은 일회성 작업 안에 있으면 노출 범위가 같다.
  - 보험사 마스터 갱신처럼 seed:import를 배포와 따로 자주 돌리게 되면(D-045 "최소 admin은 오픈 후") 그때 전용 역할을 만든다(S2).

## 3. README 슈퍼유저 준비 SQL과 실 PG 차이

| 항목 | 판정 |
|---|---|
| 역할 속성 | README의 5개 역할(`… NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB`, bz_owner는 NOLOGIN)이 0000 검사와 같다: 속성 4종, LOGIN 여부, **다른 역할의 구성원이 아님**. `bz_migrator IN ROLE bz_owner`는 bz_migrator를 구성원으로 넣는 것이라 bz_owner 자신은 "member of" 검사에 걸리지 않는다. 일치 |
| 확장 | pgcrypto·citext·pg_trgm은 PG13 이후 신뢰 확장이라, DB `CREATE`를 가진 비슈퍼유저가 `CREATE EXTENSION`할 수 있다. 확장 소유자는 bz_migrator가 된다. 맞다 |
| 스키마 생성 | `CREATE SCHEMA ref/app/audit`에 DB `CREATE`가 필요하다. README ②가 준다 |
| public 스키마 | PG15+는 PUBLIC의 CREATE를 회수했다. 원장 `public.schema_migrations`(migrate.ts:41)를 위해 `GRANT CREATE ON SCHEMA public`이 필요하고 README가 준다. 원장 소유자는 bz_migrator로 남는다(참고) |
| 소유권 이전 | bz_migrator가 만든 객체를 `ALTER … OWNER TO bz_owner`로 넘기려면 bz_owner 멤버십의 SET 옵션이 필요하다. PG16+에서 `IN ROLE`의 기본은 SET·INHERIT TRUE라 동작한다 |
| 슈퍼유저 전용 문장 | 0001 이후에 `ALTER ROLE`·`CREATE ROLE`·EVENT TRIGGER·C 언어·`ALTER SYSTEM`이 없다(git grep 0). 그래서 방식 A(0000부터 마이그레이터)가 성립한다 |
| PGlite와의 차이 | PGlite 테스트는 슈퍼유저 연결에서 `SET ROLE <URL 사용자>`로 내린다(cli.test.ts:48). 권한 판정은 current_user 기준이라 같다. 실 PG에서만 드러나는 것: LOGIN·pg_hba(scram), DB `CONNECT`(기본 PUBLIC이지만 강화 설정이면 따로 부여), 멤버십 SET 옵션. 실 PG 테스트는 미실행이다(BZ_PG_URL 없음, CI 연결은 R14) |
| 문서 불일치 | D-044 영향란과 R60 서술은 "슈퍼유저 0000 적용 → 마이그레이터"인데, README는 "0000부터 마이그레이터"(방식 A)다. 하나로 맞출 것(S6) |

## 4. 오류 가림·종료 코드

- 가림: `postgres(ql)?://\S+`를 `postgres://***`로 바꾼다. config 오류는 값을 출력하지 않는다. 실제 연결 실패 메시지에 URL·비밀번호가 없음을 실행으로 확인했다. node-postgres의 인증 실패 메시지는 사용자 이름만 포함한다.
- 종료 코드 0/1/2: 맞다.
- **감사 불일치를 3으로 분리하는 것에 찬성한다(S4).**
  - audit:verify는 크론·모니터링에서 돌고, "연결 실패(1)"와 "변조 감지"는 대응이 다르다. 전자는 인프라 경보, 후자는 보안 사고 절차다.
  - exit 3과 stderr의 `problems`를 함께 쓰면 경보를 나눌 수 있다. HELP·README·테스트를 함께 고친다.

## 5. zod 없는 config

- **허용한다.** jobs에 zod 의존성이 없고(의존성 추가 금지), 형식(`설정 오류: KEY: 이유`, 값 미출력)이 api와 같다.
- R42 뒤 zod 전환을 후속으로 두는 데 동의한다.
- 참고: api는 `BZ_MIGRATIONS_DIR`·`BZ_DATA_DIR`의 디렉터리 존재를 검사하는데(R41), jobs는 하지 않는다. `seed:import --dir`이 틀리면 readdir ENOENT(exit 1)가 난다. 전환할 때 맞춘다.

## 6. 이동 3개 파일

위 실행 결과대로 import 경로 1줄씩만 바뀌었고 기존 함수는 같다. `jobs.test.ts`의 변경도 import 경로뿐이다.

## 권고

| ID | 심각도 | 위치 | 문제 | 제안 |
|---|---|---|---|---|
| S1 | 권고(높음) | README·P5 compose·R43 | 마이그레이터 = 스키마 소유자급. URL이 상주 컨테이너에 섞이면 RLS·감사 보장이 무너진다 | README와 P5 done_when에 "마이그레이터 URL은 일회성 배포 작업에만, api·상주 jobs에는 금지"를 적는다. 비밀 파일을 서비스별로 나누고(R43), 선택적으로 배포 밖에서는 NOLOGIN으로 잠근다 |
| S3 | 권고(중) | cli.ts `assertRole` | ① **`session_user`를 보지 않는다.** 슈퍼유저 계정으로 URL에 `options=-c role=bz_jobs`를 주면 current_user가 bz_jobs라 통과한다. api의 assertAppRole은 이를 막는다(back/db/src/tenant.ts:100) ② jobs 명령은 `current_user = bz_jobs`만 보고, bz_jobs가 bz_owner 구성원인지는 보지 않는다 ③ 마이그레이터의 CREATEROLE·CREATEDB를 거부하지 않는다(0000은 마이그레이터 이름을 모르므로 검사하지 않는다) | session_user도 같은 검사(슈퍼유저·BYPASSRLS 거부, current_user와 같아야 함)에 넣고, jobs 명령은 `owner = false`도 요구하고, 마이그레이터는 CREATEROLE·CREATEDB 거부. 테스트 각 1건 |
| S2 | 권고 | seed:import·bootstrap | 최소 권한이 아니다(`ref` 쓰기만 필요) | seed를 배포와 따로 돌리게 될 때 `bz_seeder`(ref INSERT·UPDATE) 도입 |
| S4 | 권고 | cli.ts·README·cli.test | 감사 불일치가 일반 실패와 같은 exit 1이다 | exit 3으로 분리 |
| S5 | 참고 | config.ts | zod 미사용, 경로 존재 검사 없음 | R42 뒤 zod 전환할 때 api와 같은 `dirPath` 검사 |
| S6 | 권고 | D-044 영향란, R60 | "슈퍼유저 0000 적용"과 README 방식 A가 어긋난다 | 방식 A로 통일하고 R60 runbook에 README ①②를 옮긴다 |

## 참고

- `readSeedDir`은 `statSync`로 심볼릭 링크를 따라가므로 순환 링크가 있으면 무한 재귀에 빠진다. data/는 신뢰 경로라 실위험은 낮다.
- `public.schema_migrations`의 소유자는 bz_owner가 아니라 bz_migrator다. 마이그레이터 역할을 바꾸거나 다시 만들 때 원장 소유권 이전이 필요하다(runbook 메모).
- `outbox:dispatch`는 처리기 0개이고 경고만 남긴다. refactor/outbox-status.md(R46, 운영 worker 비활성 권고)와 일치한다.

## 검증하지 못한 것

- 실 PostgreSQL 17에서의 README 절차와 CLI 전체 흐름(`cli-pg.test.ts` 미실행, CI 연결은 R14).
- `options=-c role=` 우회의 실제 재현(로컬 PG 없음). 코드 대조로 판정했다.
