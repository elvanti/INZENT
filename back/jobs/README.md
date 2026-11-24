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
| `consent:correct --tenant --record --granted-at --reason --operator [--dry-run]` | `BZ_DB_URL_MIGRATOR` | `bz_migrator` | `app.consent_record` UPDATE(bz_owner 소유 상속), `audit.append`(소유자 EXECUTE). `bz_jobs`·`bz_operator`·`bz_app`은 `granted_at`을 못 고친다 |
| `audit:verify`                              | `BZ_DB_URL_JOBS`     | `bz_jobs`                            | `app.tenant` 목록(jobs_read), 컨텍스트 체인의 `audit.audit_log`·`anchor`·`chain_head` SELECT(0004·0014)                          |
| `outbox:dispatch [--loop] [--interval <초>]` | `BZ_DB_URL_JOBS`     | `bz_jobs`                            | `app.outbox_event` SELECT, `dispatched_at`·`attempts`·`last_error` UPDATE(0004)                                                 |
| `key:shred [--batch <n>]`                   | `BZ_DB_URL_JOBS`     | `bz_jobs`                            | `app.key_shred_*` 함수 EXECUTE(0018, DEFINER), `audit.append`                                                                    |

CLI는 접속한 뒤 역할을 검사한다. `session_user`(로그인 역할)와 `current_user`를 함께 본다.

- 둘 중 하나라도 슈퍼유저·BYPASSRLS면 거부한다. 둘이 다르면 거부한다. 슈퍼유저가 URL에 `options=-c role=bz_jobs`를 붙이는 우회도 이 검사에 걸린다.
- jobs 명령: `bz_jobs`이고 `bz_owner` 구성원이 아니어야 한다.
- 마이그레이터 명령: `bz_owner` 구성원이어야 하고(`bz_owner` 자신은 거부), CREATEROLE·CREATEDB가 없어야 한다.

`outbox:dispatch`는 처리기가 0개다(생산자 0건, `refactor/outbox-status.md`). 운영에서는 돌리지 않아도 된다. 돌리면 처리기 없는 이벤트를 경고로만 남긴다.

그 밖의 env: `BZ_TOTP_KMS_VERSION`(bootstrap이 넣는 `ref.kms_key_version.id`, 기본 1, api와 같은 값), key:shred 저장소: `BZ_OBJECT_STORE`(`fs` 기본 또는 `s3`), `fs`면 `BZ_OBJECT_DIR`, `s3`면 `BZ_S3_BUCKET`·`BZ_S3_REGION`·`BZ_S3_ENDPOINT`·`BZ_S3_FORCE_PATH_STYLE`·`BZ_S3_ACCESS_KEY_ID`·`BZ_S3_SECRET_ACCESS_KEY`(뒤 둘은 `_FILE` 가능). **api와 반드시 같은 값**을 준다: S3는 없는 키 삭제도 성공이라 다른 버킷을 가리키면 객체가 남은 채 삭제로 기록된다. 운영(`BZ_ENV=production`)에서 fs 저장소는 거부한다. jobs 자격 증명은 그 버킷의 `s3:DeleteObject`만 있으면 된다. 버전 관리 버킷이면 이전 버전이 남으므로 수명 주기 규칙으로 지운다.

주기 실행 예(실제 배포 환경이 정해지면 그에 맞춘다): `*/15 * * * * BZ_ENV=production flock -n /run/bz-key-shred.lock node /srv/bozone/back/jobs/dist/cli.js key:shred`. 종료 코드 1은 경보로 보낸다.

`key:shred`는 키 분실 유예(24시간)가 끝난 세대를 파기한다(D-053 T1-2, N31). 단계마다 커밋하므로 중간에 멈춰도 다시 돌리면 이어서 하고, 이미 끝난 것은 바꾸지 않는다(멱등). 할 일 세대 전부의 시작 단계(기기·세션 폐기)를 먼저 돌리고, 세대마다 실패를 격리한다(한 세대가 막혀도 다른 세대·객체 삭제는 계속, 실패가 있으면 stderr 오류 줄 + 종료 코드 1). 주기 실행(예: 15분마다)을 전제로 한다. 저장소 설정(아래)이 있을 때만 객체를 지우고, 없으면 대기 수만 경고로 남긴다. 삭제 실패·저장소 설정 오류는 키 파기를 막지 않고 stderr 오류 줄과 종료 코드 1로 알린다(삭제 한 건 30초 제한, 응답이 없으면 그 실행의 삭제를 멈춘다). S3는 204만 성공으로 본다. 운영에서 저장소 설정이 없는데 지울 객체가 있어도 종료 코드 1이다. 감사 `key_shred`·`purge` meta는 수치만이다.

## consent:correct runbook (R66)

**실행 위치**: 일회성 배포 작업 컨테이너에서만 실행한다(`BZ_DB_URL_MIGRATOR`는 거기에만 준다). 상주 jobs 컨테이너에는 주지 않는다. `audit:verify`·`outbox:dispatch`·`key:shred` 같은 bz_jobs 명령은 env에 마이그레이터 URL이 있으면 경고하고, `BZ_ENV=production`이면 거부한다(R43-1).

**언제**: 마이그레이션·직접 INSERT로 `granted_at`이 서버 시각보다 뒤인 동의 기록이 들어갔을 때만. 그 시각이 지날 때까지 해당 동의 종류가 `invalid`이고, 재동의는 효과가 없으며 철회는 CHECK(`revoked_at >= granted_at`)로 막힌다. API로는 이런 기록이 생기지 않는다.

**사전 확인**(`bz_migrator`로, 테넌트 컨텍스트 필요): `begin; select set_config('app.tenant_id', '<테넌트>', true); select id, customer_id, consent_document_id, granted_at from app.consent_record where granted_at > now(); rollback;` — 실제로 정정할 올바른 시각은 원본 동의서(종이·서명 기록)로 확인한다.

**실행**: 먼저 `--dry-run`으로 이전·이후 값을 본 뒤 같은 인자에서 `--dry-run`만 빼고 실행한다.

```sh
node back/jobs/dist/cli.js consent:correct --tenant <id> --record <id> --granted-at 2026-11-01T09:00:00+09:00 \
  --reason "이관 스크립트 시각 오입력" --operator <운영자 식별> --dry-run
```

- 미래가 아닌 기록, 서버 현재보다 뒤인 `--granted-at`, 다른 테넌트의 기록은 거부한다(종료 코드 2).
- `--reason`은 1~500자. **개인정보(이름·연락처·주민번호 등)를 적지 않는다**(감사 meta에 그대로 남는다). `--operator`는 필수(운영자 식별자).
- `--granted-at`은 타임존을 포함한 ISO 8601만 받는다. 허용 구간은 그 동의서 버전의 효력 시작(`ref.consent_document.effective_at`) 이상·은퇴(`retired_at`) 미만이고, `least(서버 now, 그 기록의 created_at)` 이하다. 구간 밖이면 거부한다.
- `--tenant`·`--record`는 UUID여야 한다. `--reason`에 주민번호 13자리·전화번호·이메일 패턴이 있으면 거부한다.
- **operator 위조 한계**: `--operator`는 자기 신고라 위조를 막지 못한다. 실행 후 쉘 이력·배포(작업 컨테이너) 로그의 실행 기록과 감사 행의 operator·시각을 대조한다.
- 한 트랜잭션에서 `granted_at` UPDATE와 감사 `consent_correct`(actor `operator`, meta = record·before·after·reason·operator)를 남긴다.

**결과 확인**: 출력 JSON의 `before`·`after`, `select action, meta from audit.audit_log where action = 'consent_correct' order by id desc limit 1`(테넌트 컨텍스트), 그리고 앱에서 해당 고객의 동의 상태가 `valid`로 돌아왔는지 본다. 종료 코드: 0 성공 / 2 입력·대상 거부 / 1 실행 실패.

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
