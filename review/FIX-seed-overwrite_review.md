# FIX-seed-overwrite 검수 (2026-12-01, reviewer)

대상(미커밋): back/db/migrations/0038_m9_seed_overwrite_published.sql, back/jobs/src/cli.ts, back/jobs/src/tasks/seed-import.ts,
back/jobs/test/cli.test.ts, back/jobs/README.md, infra/staging/deploy.sh. 메모: code/FIX-seed-overwrite.md

## 판정: FAIL (수정 규모는 작다. C1·C2 반영 후 재검수하면 PASS 가능)

## 실행
- `pnpm verify` exit 0 — Tests 2469 passed | 17 skipped
- `npx vitest run back/jobs back/db` — 531 passed | 7 skipped (37 files)

## 1. 0038이 운영 불변성을 약화하는가 — 약화한다(지적 H1·H2)

### H1 (High) 트리거 예외 범위가 함수 두 개가 아니라 "current_user = bz_owner인 모든 경로"다
- 0038:13 `IF current_user = 'bz_owner' THEN RETURN NEW; END IF;` 는 UPDATE 를 **아무 검사 없이** 통과시킨다. status 되돌리기(published→draft), published_at·template_id·base_pdf_sha256 변경까지 모두 된다.
- current_user 가 bz_owner 가 되는 경로는 seed_overwrite_* 두 개만이 아니다. 마이그레이션에 bz_owner 소유 SECURITY DEFINER 함수가 130개쯤 있고(0003~0031), 앞으로 생길 함수도 모두 이 예외를 받는다. 지금은 ref 템플릿을 UPDATE 하는 DEFINER 함수가 없지만, 동적 SQL 버그나 앞으로의 실수 하나만 있어도 게시본 보호가 조용히 꺼진다. 다층 방어가 줄어든다.
- 마이그레이터가 psql 에서 `SET ROLE bz_owner` 를 한 뒤 쓰는 평범한 UPDATE 문 하나로도 게시본을 바꿀 수 있다. jobs CLI 는 SET ROLE 연결을 거부하지만 사람이 직접 접속하면 이 검사가 없다.
- 원래부터 있던 사실: 마이그레이터는 소유자 권한으로 트리거를 DROP 하거나 바꿀 수 있었다. 즉 **새 권한이 생긴 것은 아니다.** 다만 전에는 눈에 띄는 DDL 이 필요했고, 이제는 감사 흔적이 없는 DML 한 줄이면 된다. 넘는 문턱이 낮아지고 탐지는 더 어려워진다.
- 개선안: 예외를 함수 범위로 좁힌다. 함수 정의에 `SET bz.seed_overwrite = 'on'` 절을 둔다(값은 함수 안에서만 유효하다). 트리거는 `current_user = 'bz_owner' AND current_setting('bz.seed_overwrite', true) = 'on'` 일 때만 통과시키고, 그때도 schema/field_map 외의 열이 바뀌지 않았는지(`to_jsonb(NEW) - 'schema'` 같은 비교) 검사한다. ref 템플릿 UPDATE 권한은 소유자·마이그레이터만 있으므로 GUC 를 위조해도 다른 역할은 얻는 것이 없다.

### H2 (High) 운영 DB 에도 실행 가능한 덮어쓰기 함수가 생긴다 — 비운영 한정을 CLI 만 지킨다
- 함수가 BZ_ENV 를 모르기 때문에 운영에서 published 불변을 지키는 것이 "CLI 가드 + 운영자 규율"뿐이다. 과제 목적("운영에서는 published 불변 규칙을 지켜야 한다")을 DB 차원에서 보장하지 못한다.

### 대안 평가
| 안 | 평가 |
|---|---|
| (a) 함수 없이 스테이징 전용 경로 | 마이그레이션은 모든 환경에 공통이라, DB 객체 없이 하려면 스테이징에서 트리거를 끄는(session_replication_role·DROP) 수밖에 없다. 그러면 슈퍼유저나 DDL 이 필요하고 더 나쁘다. 별도 스테이징 전용 SQL 파일은 마이그레이션 이력 밖에 있어 관리하기 어렵다. 비추천 |
| (b) DB 환경 표식 검사 | **추천(C2).** 운영에는 그 행이 없으므로 함수가 거부하는 것이 기본값이 된다. 표식은 마이그레이션에 넣지 말고 스테이징 bootstrap(BZ_ENV=staging 일 때만)이 넣게 한다. 운영에 표식을 넣으려면 누군가 명시적으로 INSERT 해야 하므로 의도가 드러난다. 함수는 표식이 없으면 RAISE 한다 |
| (c) 감사 해시 체인 기록 | ref 데이터는 테넌트가 없어 기존 체인(테넌트 단위)에 넣기 어렵다. 넣으려면 전역 체인을 새로 설계해야 해 과하다. 대신 함수가 `RAISE LOG`(또는 ref 덮어쓰기 이력 테이블에 행 추가)를 하는 정도가 권장이다(M) |
| (d) 운영 런북에서 함수 존재 검사 | 운영에도 마이그레이션이 같이 적용되므로 함수는 반드시 존재한다. 검사해도 늘 "있음"이라 의미가 없다. (b)를 적용한 뒤 "운영에 environment 표식 행이 없음"을 검사하는 항목으로 바꾸면 유효하다(L) |

## 2. 기존 claim 무결성·기록
- app.claim 은 template_id 만, claim_target·document 는 form_layout_id 만 참조하고 schema·field_map 스냅샷이나 해시는 없다(0007:85,154; 0008:18). 덮어쓴 뒤에는 기존 청구를 다시 렌더링하거나 검증할 때 새 내용을 쓴다. 이미 생성된 문서는 pdf_sha256 이 따로 있어 그 파일 자체는 그대로다. 스테이징이라 받아들일 수 있고 메모·README 에 적혀 있다.
- 기록은 CLI 의 warn 로그와 결과 JSON 뿐이다. DB 에는 흔적이 없어서 함수를 직접 호출하면(H2) 아무 기록도 남지 않는다 → (c)의 경량안 권장.

## 3. CLI 가드 — 적합
- cli.ts:97 `overwritePublished && !PUBLISH_DRAFTS_ENVS.includes(d.env?.BZ_ENV ?? '')` → production·미설정이면 importSeed 전에 exit 2. 허용 목록 방식이라 BZ_ENV 를 빠뜨리면 거부된다(fail-closed). compose.yml 도 BZ_ENV 를 필수(`:?`)로 둔다.
- seed-import.ts 분기는 cur·파일이 모두 published 이고 내용이 다를 때만 덮어쓴다. retired 이거나 상태가 서로 다르면 기존 가드가 그대로 막는다. 한 트랜잭션 안에서 처리된다. 적합.

## 4. 테스트 — 의미 있지만 빈틈이 있다(M1)
- 좋은 점: production·미설정 거부(출력 없음 확인 포함), 옵션이 없으면 기존 가드로 실패, staging 에서 덮어쓰고 warn 로그를 남김, 두 번째 실행은 빈 목록(멱등), 마이그레이터가 직접 UPDATE 하면 차단됨.
- 빈틈: ① `SET ROLE bz_owner` 상태의 직접 UPDATE 를 테스트하지 않는다. 지금 코드에서는 통과하므로 H1 회귀 테스트로 넣어야 한다(차단을 기대) ② bz_app·bz_jobs 가 seed_overwrite_* 를 EXECUTE 하면 거부되는지 ③ (C2 적용 뒤) 표식이 없으면 함수가 거부하는지 ④ retired 게시본은 옵션이 있어도 덮어쓰지 않는지.

## 5. 문서 정합(L)
- infra/compose/compose.staging.yml:3 "예외는 셋뿐 — … seed:import --publish-drafts" 에 --overwrite-published 가 빠졌다.
- infra/runbooks/staging-deploy.md:45 seed 단계가 아직 `--publish-drafts` 만 적혀 있다.

## 조건(재검수 기준)
- C1 (H1): 트리거 예외를 함수 범위 GUC + bz_owner 로 좁히고, schema/field_map 외의 열은 바꾸지 못하게 한다. `SET ROLE bz_owner` 상태의 직접 UPDATE 가 차단되는지 테스트한다.
- C2 (H2): 함수가 스테이징 bootstrap 이 넣는 환경 표식을 검사한다(없으면 RAISE). 운영에 표식이 없으면 거부되는지 테스트한다.
- 권장: 함수 안에서 RAISE LOG 하거나 이력 행을 남긴다(c). 런북·compose 주석을 맞춘다. 테스트 빈틈 ②④를 채운다.
