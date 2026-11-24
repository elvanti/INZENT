# back 중복·추상화 후보 (배포 전 점검)

- 일자: 2026-11-25 / 작성: reviewer(읽기 전용 조사, 코드 수정 없음). 기준: main 6b9a848. R51 미커밋 파일은 제외했다.
- 범위: back/api/src, back/jobs/src, back/db/src, packages/shared/src(앱이 쓰는 부분), packages/crypto-core, back 테스트 하네스.
- 기준 문서: ARCHITECTURE.md §0·§3.2·§4, REFACTOR_PLAN P2(R20 server-core)·P3(R30 AppError·mapPgError·RequestContext·AuditLog, R31~R37).
- 판정 규칙(디스패치):
  - 추상화는 3회 이상 반복될 때만 올린다. 2회는 "보류"다.
  - "배포 전"은 정확성이나 운영 위험이 있는 것으로 한정한다. 순수 정리는 P3로 보낸다.
- 충돌 가능성은 `git log --since=2.days --name-only` 기준이다. 최근 2일 안에 바뀐 파일은 **높음**으로 표시했다.
  - 바뀐 횟수: claims/routes.ts 9, sensitive/index.ts 6, devices/enrollment.ts 6, jobs cli.ts 3, jobs config.ts·key-shred.ts·s3-object-store.ts·object-store.ts 각 2·2·2·1, api audit.ts 2, customer-records·claim-files·delivery 1~2.

## 요약

| 시기 | 개수 | ID |
|---|---|---|
| **배포 전** | 2 | D1, D2 |
| P3 추상화(3회 이상) | 6 | A1~A6 |
| P3 정리·대조 테스트 | 5 | C1~C5 |
| 보류(2회) | 4 | H1~H4 |
| 중복 아님 | 4 | N1~N4 |

## 배포 전

| ID | 종류 | 위치 | 내용 | 제안 | 시기 | 위험 | 충돌 |
|---|---|---|---|---|---|---|---|
| D1 | 중복(설정 규칙이 갈라짐) | api `config.ts:152~157`(운영 fs 거부) ↔ jobs `config.ts:115~137` `loadObjectStore`, `cli.ts:161·195~203` | 객체 저장소 설정 해석이 두 벌이고 운영 규칙이 다르다. **api는 운영에서 s3를 명시하지 않으면 시작을 거부한다.** jobs는 `BZ_OBJECT_STORE`가 없으면 기본 fs로 보고, `BZ_OBJECT_DIR`도 없으면 `null`(저장소 없음)이 된다. 그러면 key:shred는 **경고만 남기고 성공(exit 0)**한다. 운영 jobs 컨테이너에 S3 설정을 빠뜨리면 파기된 키의 암호문 객체가 영구히 남는데도 크론이 초록이다. 키가 파기돼 내용은 못 읽지만 보존·삭제 의무(retention)와 저장 비용 문제가 남는다 | jobs `loadObjectStore`에 api와 같은 규칙을 넣는다. `BZ_ENV=production`이면 `BZ_OBJECT_STORE=s3` 필수이고, 없으면 ConfigError(exit 1). 테스트 1건. 근본 해결은 A5(설정 해석 공통화) | **배포 전** | 낮음(조건 하나 추가). 트랜잭션·RLS·감사 영향 없음 | **높음**(jobs config·cli, 2일 내 변경) |
| D2 | 중복(보안 코드 두 벌) | api `config.ts:244~282` `readSecretFiles` ↔ jobs `config.ts:33~67` | 비밀 파일 주입 함수가 두 벌이다(R43-2). **지금은 주석 외에는 같다**(diff로 확인). 하지만 동시 지정 거부, 끝 줄바꿈, 권한 경고, 내용 미출력 같은 보안 규칙이 한쪽에만 고쳐져도 막을 장치가 없다. 배포로 `_FILE` 주입이 실제로 쓰이기 시작한다 | 지금은 코드를 옮기지 않는다(앱끼리 import 금지, R20 전). **두 함수에 같은 표 기반 테스트를 공유 fixture로 돌리거나**, tooling에 두 함수 본문(주석 제외) 일치 검사를 하나 둔다. 옮기는 것은 R20(server-core) 때 한다 | **배포 전(장치만)** | 없음(테스트만 추가) | 중(jobs config 2일 내 변경, api config는 R45 이후 안정) |

## P3 추상화 후보 (3회 이상)

| ID | 종류 | 위치 | 내용 | 제안 | 시기 | 위험 | 충돌 |
|---|---|---|---|---|---|---|---|
| A1 | 추상화 | PG 오류 추출 12곳: `keys.ts:35`, consents:23, claim-files:17, customer-records:26, key-loss/service:15, tenants:22, delivery/service:27, claims:60~62, sensitive:23, files:33~34, members:14, devices/enrollment:122. 모듈별 `map*Error` 9개 | `(e).cause.code/message/constraint` 추출과 mapDbError가 모듈마다 있다. 같은 SQLSTATE를 다른 코드로 내보낸다. 23505는 claim-files `conflict` 409, customer-records `duplicate` 409, sensitive `invalid` 400. **P0001은 `message.includes('…')`로 SQL RAISE 문구에 결합돼 있다**(9개 모듈). 마이그레이션이 문구를 바꾸면 409가 조용히 500으로 바뀐다. 42501 매핑이 없는 모듈은 500이 된다 | R30 계획대로 `core/errors.ts`에 `pgErrorOf(e)`와 `mapPgError(table)`를 둔다. 표는 `{sqlstate, constraint?, messageIncludes?} → AppError`다. P0001은 장기적으로 `ERRCODE`(사용자 정의 SQLSTATE)나 `CONSTRAINT`/`HINT`로 식별을 옮긴다. 표 기반 테스트로 고정한다 | P3(R30) | 중간. 응답 코드가 바뀔 수 있으니 현재 동작을 특성화 테스트로 먼저 고정한다. tx 경계는 영향 없음(매핑은 tx 밖 catch) | **높음**(claims·sensitive·enrollment·claim-files·delivery·customer-records) |
| A2 | 추상화 | `ctxOf` 9곳(customers:122, claim-files:68, signing:42, consents:70, customer-records:113, sensitive:197, delivery/routes:17, files:38, claims:281), `run = (req, fn) => deps.db.tenant(ctxOf(req), fn).catch(mapDbError)` 4곳(claim-files:73, consents:75, customer-records:118, claims:286) | 9곳 모두 같은 3필드(`tenantId`·`userId`·`role`) 값이다. crypto 경로만 `deviceId`를 덧붙인다(sensitive 6곳). | R30 `RequestContext.from(req)`(값 객체)와 `inTenant(req, fn, mapper)` 헬퍼를 둔다. 감사 `audit(tx, ctx, e)`도 req 대신 ctx를 받게 한다(§3.2 AuditLog) | P3(R30) | 낮음. **RLS 컨텍스트 값을 정하는 곳이 하나가 되므로 오히려 안전해진다.** 단 crypto 경로의 deviceId 누락이 없도록 `ctx.withDevice(dev)`처럼 명시한다 | **높음** |
| A3 | 추상화 | advisory lock 7곳: claim-files:140·185·225(`claim_attachment:`), files:103(`file_register:`), claims:618(`claim_reclaim:`), delivery/repo:42(`bz:delivery-req:`), enrollment:1183(`bz:device-revoke:`). SQL 쪽 0007:428(트리거 `claim_attachment:`), 0018:93(`bz:device-first-setup:`) | `pg_advisory_xact_lock(hashtextextended(<문자열>, 0))`를 문자열로 조립해 반복한다. 접두사 규칙이 섞여 있다(`bz:` 있음/없음). **`claim_attachment:` 키는 TS 세 곳과 트리거가 같은 문자열이어야 직렬화가 성립**하는 암묵 결합이다(R17-4에서 대소문자 차이로 한 번 갈렸다) | `core/db.ts`에 `xactLock(tx, LOCK.claimAttachment, id)`를 둔다. 상수표 `LOCK`(접두사 `bz:` 통일, id는 소문자로 정규화)와 함께 쓴다. 트리거 키와 같은지는 back/db 테스트가 `pg_get_functiondef`로 대조한다. 기존 키 문자열을 바꾸면 배포 순간 구·신 프로세스가 다른 키를 쓰므로, 접두사 통일은 트리거와 같은 마이그레이션·배포에서 한다 | P3 | 중간. 키를 바꾸면 롤링 배포 중 잠금이 갈린다. 상수화만 먼저 하고 문자열은 유지하면 위험 0 | **높음**(claims·claim-files·enrollment·delivery) |
| A4 | 추상화 | `audit.append` 13개 위치 인자 호출 3곳: api `audit.ts:56`, jobs `consent-correct.ts:101`, `key-shred.ts:78`. meta 허용 목록도 3벌(`AUDIT_META_KEYS`, `CONSENT_CORRECT_AUDIT_KEYS`, `SHRED_AUDIT_KEYS`) | 위치 인자 13개라 자리를 하나 잘못 넣어도 타입 검사가 못 잡는다. jobs의 두 곳은 api 래퍼를 쓰지 못한다(드라이버 다름: drizzle `sql` ↔ `pg.query`). 감사 action 이름은 api의 TS union과 jobs의 문자열로 갈라져 있다(DB FK가 최종 방어) | `back/db`(두 앱이 모두 의존)에 SQL 텍스트와 인자 배열을 만드는 순수 함수 `auditAppendCall(e) → {text, params}`를 둔다. api·jobs가 각자 드라이버로 실행한다. meta 허용 목록은 action별 표로 한 곳(shared contracts)에 둔다 | P3(R30 AuditLog) | 중간. 감사 체인 해시 입력 순서가 같아야 하므로, 기존 3곳의 결과 행이 같은지 체인 검증 테스트로 고정한다 | 중(api audit.ts·key-shred 2일 내) |
| A5 | 추상화 | 설정 해석: api `config.ts`(zod) ↔ jobs `config.ts`(수동). 공통 항목은 DB URL 형식, `_FILE` 비밀, S3 설정(api:112~125·201~208 ↔ jobs `s3Config`:68~88), 운영 fs 규칙(D1), `BZ_ENV` 열거 | 같은 env 이름의 규칙이 두 문법으로 있다. 지금 S3 규칙(버킷 필수, 키는 둘 다 또는 둘 다 비움, endpoint URL, path-style 0/1)은 같다. 운영 fs 규칙만 다르다(D1) | R20 `back/server-core`에 `readSecretFiles`·`s3ConfigSchema`·`objectStoreConfig(env)`를 두고 두 앱이 쓴다(jobs는 zod 의존 추가를 같이 결정, R44 S5) | P3(R20) | 낮음 | 중 |
| A6 | 추상화(테스트) | PGlite 생성 + `migrate` 8곳 이상(back/db harness:105, api support:112, jobs cli·consent-correct·key-shred·seed-old-filter·jobs.test). 실 PG `create database … / drop … with (force)` 3곳(db harness:81~96, api support:76~87, jobs cli-pg:55~78). 역할 준비 SQL 4곳(jobs cli.test:21~28, consent-correct.test:70, cli-pg:70, README) | 하네스가 앱마다 따로 있다. **back/db harness만 `MIGRATIONS_DIR`을 고정 경로로 쓰고 `BZ_MIGRATIONS_DIR`을 무시한다**(R17 재검수에서 0018 제거 재현을 막았다). 역할 준비 SQL이 README와 테스트 세 곳에 복사돼 있다 | `@bozone/db/testing`(devDependency용 export)에 `freshPglite()`, `freshRealPg(url)`, `ROLE_PREP_SQL`을 둔다. README의 SQL은 테스트가 같은 문자열인지 대조한다 | P3 | 낮음(테스트 전용). 실 PG 정리 순서(역할 drop)가 cli-pg에만 있으니 합칠 때 유지한다 | 중(api support·db 테스트 2일 내 일부) |

## P3 정리·대조 테스트 (2~3회지만 추상화보다 대조 테스트가 맞는 것)

| ID | 종류 | 위치 | 내용 | 제안 | 시기 | 위험 | 충돌 |
|---|---|---|---|---|---|---|---|
| C1 | 중복 | `FsObjectStore` api `adapters/object-store/fs.ts` ↔ jobs `object-store.ts` | 사실상 같은 코드다(주석만 다름). 운영은 fs 금지라 개발 전용이다 | R20 때 server-core 어댑터로 합친다. 그 전에는 둘 다 같은 키 규칙 테스트로 고정한다 | P3(R20) | 없음 | 낮음 |
| C2 | 중복(의도된 차이 포함) | S3: api `S3ObjectStore`(s3.ts) ↔ jobs `S3ObjectDeleter`(s3-object-store.ts) | 클라이언트 생성, `statusOf`, 키 정규식이 같다. **delete의 의미는 의도적으로 다르다**(jobs: 204만 성공, 시간 제한, `unreachable`. api: `NotFound`도 없음으로 본다). N1 참고 | 공통 부분(클라이언트 팩토리, 키 정규식, statusOf)만 server-core로 옮기고 delete 정책은 각자 둔다 | P3(R20) | 낮음 | **높음**(jobs s3 2일 내) |
| C3 | 중복(규칙 3곳) | 동의서 효력 기간: shared `consents/validate.ts:83`(outside_document_period), jobs `consent-correct.ts`(SQL `effective_at <= x < retired_at`), api `consents/routes.ts:106`(현행 문서 조회 SQL) | 같은 반개구간 규칙이 TS 1곳, SQL 2곳에 있다. SQL과 TS의 경계라 함수로 합칠 수 없다 | 경계값(=effective_at, =retired_at) 표 테스트를 shared와 두 SQL에 같은 값으로 돌린다 | P3 | 없음 | 낮음 |
| C4 | 중복(목록) | claims `routes.ts:31~41` `STATUSES`(zod enum) ↔ shared `claims/types.ts`의 `ClaimStatus`·`CLAIM_STATUS_LABELS` ↔ DB enum `app.claim_status` | api가 상태 목록을 따로 적는다. DB·shared에 상태가 추가되고 api만 빠지면 응답 직렬화 오류로 500이 난다 | shared에 `CLAIM_STATUSES` 배열을 export하고 api가 쓴다. DB enum과는 back/db 테스트가 대조한다 | P3 | 낮음 | **높음**(claims) |
| C5 | 중복 | UUID 정규식 3곳(back/db `tenant.ts:17`, jobs `consent-correct.ts:11`, crypto-core `bytes.ts:23`) | 같은 패턴이다 | crypto-core나 shared contracts에서 `isUuid`를 export한다(작다) | P3 | 없음 | 낮음 |

## 보류 (2회)

| ID | 위치 | 내용 |
|---|---|---|
| H1 | `rowsOf`: api `db.ts:41` ↔ back/db `tenant.ts:20` | 한 줄 유틸. api가 `@bozone/db`의 것을 쓰면 된다(정리 시 같이) |
| H2 | hex: enrollment `:199` ↔ jobs audit-verify `:17` | 한 줄. 보류 |
| H3 | 테넌트 컨텍스트 설정: back/db `withTenant`(4개 GUC) ↔ jobs `inJobTenant`(tenant만) + key-shred의 수동 `set_config` 3회(:53·76·81) | jobs는 사용자 컨텍스트가 없어 의도적으로 다르다. key-shred의 수동 설정·해제가 3번이라, 다음에 jobs 작업이 하나 더 생기면 `withJobTenant(db, id, fn)`(tx 안 일시 설정)로 묶는다 |
| H4 | bytea 변환(auth `routes.ts:62`)과 `Buffer.from(hex)`(files 등) | 보류 |

## 중복 아님 (이름이나 모양이 비슷하지만 의미가 다름)

| ID | 위치 | 이유 |
|---|---|---|
| N1 | api `S3ObjectStore.delete` ↔ jobs `S3ObjectDeleter.delete` | 성공 판정이 다르다. jobs는 파기 기록의 근거라 204만 인정하고 시간 제한을 둔다. api는 사용자 요청 경로다. 합치지 않는다(C2는 공통 부분만) |
| N2 | `withTenant` ↔ `inJobTenant` | 컨텍스트 요구가 다르다(H3) |
| N3 | 모듈별 `map*Error`의 **도메인 메시지** | 추출·분기 골격은 A1로 합치지만, 모듈마다 다른 사용자 메시지·코드는 각 모듈의 표로 남는 것이 맞다 |
| N4 | `OPEN_RECLAIM_STATUSES`(claims) ↔ 0019 인덱스 WHERE | 두 곳이지만 테스트(reclaim.test)가 같은지 고정한다. 이미 대조 장치가 있다 |

## 메모

- 조사 방법: grep·diff와 코드 대조만 했다. 테스트 실행이나 수정은 하지 않았다.
- 산출 위치 `refactor/`는 Master 디스패치 지정이다(reviewer 기본 쓰기 영역 `review/` 밖).
