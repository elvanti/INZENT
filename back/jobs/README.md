# @bozone/jobs

배치·운영 명령 CLI(R44). 진입점은 `src/cli.ts` 하나이고, 명령마다 `src/tasks/<작업>.ts` 하나다. 작업끼리 import하지 않는다.

## 실행

```sh
pnpm --filter @bozone/jobs build      # dist/cli.js (tsup 번들, D-046)
node back/jobs/dist/cli.js --help
pnpm --filter @bozone/jobs dev migrate      # 빌드 후 실행. BZ_MIGRATIONS_DIR·BZ_DATA_DIR 기본값을 저장소 경로로 채운다
```

번들은 마이그레이션 SQL과 `data/`를 포함하지 않는다. 운영 실행에서는 `BZ_MIGRATIONS_DIR`(마이그레이션 폴더)와 `BZ_DATA_DIR`(또는 `seed:import --dir`)를 지정한다.

종료 코드:

| 코드 | 뜻                                                             |
| ---- | -------------------------------------------------------------- |
| `0`  | 성공                                                           |
| `1`  | 실행 실패(설정·연결·쿼리·접속 역할 거부)                       |
| `2`  | 사용법 오류(알 수 없는 명령·옵션)                              |
| `3`  | 감사 체인 불일치(`audit:verify`가 변조·잘림을 찾음, 경보 분리) |

stdout에는 결과 JSON 한 줄, stderr에는 경고·오류 JSON 한 줄을 쓴다. 오류 메시지 안의 접속 URL은 가린다.

**0021 적용 직후 `seed:import`를 실행한다**(기존 줄의 `claim_fax_mode`·`call_center_phone`을 시드 값으로 채운다. 그 전에는 번호 없는 줄이 모두 unknown).

## 명령별 DB 역할 (D-029)

| 명령                                        | 접속 URL env         | 역할                                 | 필요한 권한                                                                                                                     |
| ------------------------------------------- | -------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `migrate`                                   | `BZ_DB_URL_MIGRATOR` | `bz_migrator`(LOGIN, bz_owner 구성원) | bz_owner 구성원(INHERIT·SET), DB `CREATE`(스키마·신뢰 확장), `public` 스키마 `CREATE`(원장 `public.schema_migrations`)           |
| `bootstrap`                                 | `BZ_DB_URL_MIGRATOR` | `bz_migrator`                        | `ref.kms_key_version` INSERT·SELECT(bz_owner 소유 테이블, 상속)                                                                 |
| `seed:import [--dir]`                       | `BZ_DB_URL_MIGRATOR` | `bz_migrator`                        | `ref.claim_template`·`insurer`·`insurer_line`·`claim_form_layout` 쓰기(bz_owner 상속). 앱 역할은 `ref` SELECT만                  |
| `audit:verify`                              | `BZ_DB_URL_JOBS`     | `bz_jobs`                            | `app.tenant` 목록(jobs_read), 컨텍스트 체인의 `audit.audit_log`·`anchor`·`chain_head` SELECT(0004·0014)                          |
| `outbox:dispatch [--loop] [--interval <초>]` | `BZ_DB_URL_JOBS`     | `bz_jobs`                            | `app.outbox_event` SELECT, `dispatched_at`·`attempts`·`last_error` UPDATE(0004)                                                 |
| `key:shred [--batch <n>]`                   | `BZ_DB_URL_JOBS`     | `bz_jobs`                            | `app.key_shred_*` 함수 EXECUTE(0018, DEFINER), `audit.append`                                                                    |

CLI는 접속한 뒤 역할을 검사한다. `session_user`(로그인 역할)와 `current_user`를 함께 본다.

- 둘 중 하나라도 슈퍼유저·BYPASSRLS면 거부한다. 둘이 다르면 거부한다. 슈퍼유저가 URL에 `options=-c role=bz_jobs`를 붙이는 우회도 이 검사에 걸린다.
- jobs 명령: `bz_jobs`이고 `bz_owner` 구성원이 아니어야 한다.
- 마이그레이터 명령: `bz_owner` 구성원이어야 하고(`bz_owner` 자신은 거부), CREATEROLE·CREATEDB가 없어야 한다.

`outbox:dispatch`는 처리기가 0개다(생산자 0건, `refactor/outbox-status.md`). 운영에서는 돌리지 않아도 된다. 돌리면 처리기 없는 이벤트를 경고로만 남긴다.

그 밖의 env: `BZ_TOTP_KMS_VERSION`(bootstrap이 넣는 `ref.kms_key_version.id`, 기본 1, api와 같은 값), `BZ_OBJECT_DIR`(key:shred가 객체를 지울 파일 저장소 루트, api와 같은 값).

`key:shred`는 키 분실 유예(24시간)가 끝난 세대를 파기한다(D-053 T1-2, N31). 단계마다 커밋하므로 중간에 멈춰도 다시 돌리면 이어서 하고, 이미 끝난 것은 바꾸지 않는다(멱등). 할 일 세대 전부의 시작 단계(기기·세션 폐기)를 먼저 돌리고, 세대마다 실패를 격리한다(한 세대가 막혀도 다른 세대·객체 삭제는 계속, 실패가 있으면 stderr 오류 줄 + 종료 코드 1). 주기 실행(예: 15분마다)을 전제로 한다. 저장소 객체는 `BZ_OBJECT_DIR`(fs)이 있을 때만 지우고, 없으면 대기 수만 경고로 남긴다(S3 어댑터는 jobs에 SDK 의존성이 없어 아직 없음). 감사 `key_shred`·`purge` meta는 수치만이다.

## 최초 1회 준비 (슈퍼유저)

0000 마이그레이션은 역할을 만들지만, 역할이 이미 있으면 만들지 않고 속성만 검사한다. 그래서 슈퍼유저는 역할과 DB 권한만 준비하고, 0000부터 모든 마이그레이션은 `bz_migrator`가 적용한다. CLI는 슈퍼유저 URL을 받지 않는다.

**실행 방법**: 아래 SQL은 `psql`로 한 문장씩 실행한다(대화형 입력 또는 `psql -f 파일`). `CREATE DATABASE`는 트랜잭션 안에서 실행할 수 없으므로 **`psql -1`(--single-transaction)이나 여러 문장을 한 번에 넣은 `psql -c "…; …"`로 실행하지 않는다**. 그러면 `CREATE DATABASE cannot run inside a transaction block`(25001)으로 실패한다. 드라이버로 보낼 때도 문장마다 따로 보낸다(`test/cli-pg.test.ts`의 `su`).

```sql
-- ① 클러스터(슈퍼유저). 속성은 0000이 검사하는 값과 같아야 한다(다르면 0000이 멈춘다)
CREATE ROLE bz_owner    NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE ROLE bz_app      LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE ROLE bz_crypto   LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE ROLE bz_jobs     LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE ROLE bz_operator LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE ROLE bz_migrator LOGIN   NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB IN ROLE bz_owner;
-- 비밀번호는 psql \password 로 넣는다(파일·이력에 남기지 않는다): bz_migrator, bz_app, bz_crypto, bz_jobs, bz_operator
CREATE DATABASE bozone;

-- ② 대상 DB(\c bozone, 슈퍼유저)
GRANT CREATE ON DATABASE bozone TO bz_migrator;   -- 0000의 스키마·확장(pgcrypto·citext·pg_trgm은 신뢰 확장)
GRANT CREATE ON SCHEMA public TO bz_migrator;     -- 마이그레이션 원장 public.schema_migrations
```

그다음은 CLI만 쓴다.

```sh
jobs migrate && jobs bootstrap && jobs seed:import --dir /srv/bozone/data
```

이 절차는 `test/cli.test.ts`(PGlite, 같은 SQL을 슈퍼유저로 실행한 뒤 명령마다 그 역할로 내려 실행)와 `test/cli-pg.test.ts`(실 PG, `BZ_PG_URL`이 있을 때만)로 확인한다.
