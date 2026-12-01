# FIX-seed-overwrite — seed:import --overwrite-published (2026-12-01)

변경: back/db/migrations/0038_m9_seed_overwrite_published.sql(신규), back/jobs/src/cli.ts, back/jobs/src/tasks/seed-import.ts,
back/jobs/test/cli.test.ts, back/jobs/README.md, infra/staging/deploy.sh(seed 줄에 옵션 추가; 서버 설치본은 Master가 갱신).

결정
- CLI: BZ_ENV development|staging|test 명시 때만 허용(--publish-drafts와 같은 목록). production·미설정은 옵션만 줘도 exit 2.
- 동작: 내용이 다른 published 템플릿(schema)·양식(field_map)을 저장소 내용으로 덮어쓴다. 상태·id 유지. 덮어쓴 목록을 warn 로그(overwritePublished, overwritten)와 결과 JSON에 남긴다. retired·status 불일치는 기존 가드 유지.
- DB(검수 FAIL H1·H2 반영): 트리거는 끄지 않는다. ref.freeze_published는 `current_user = bz_owner AND app.seed_overwrite = 'on'`(트랜잭션 로컬 GUC, ref.seed_overwrite_template/layout 안에서만 켜고 끔)일 때만 UPDATE를 통과시킨다. 다른 DEFINER 함수·SET ROLE bz_owner 단독은 막힌다(테스트). 함수는 DEFINER, 소유 bz_owner, PUBLIC EXECUTE 회수.
- DB 환경 표식(S6-b와 같은 개념): ref.deployment_env 단일 행(CHECK로 development|staging|test만). jobs bootstrap이 BZ_ENV 비운영 값일 때만 쓰고 운영은 쓰지 않는다. 함수는 표식이 없으면 거부. 쓰기는 소유자(마이그레이터 상속)뿐.
- 감사: ref.seed_overwrite_log(대상·이전/이후 SHA-256·실행 역할) + warn 로그.

한계·위험
- GUC는 평문이라 bz_owner 구성원이 직접 켜면 통과한다(마이그레이터는 원래 소유자 권한으로 트리거를 바꿀 수 있어 새 권한은 아님). 표식 행도 같은 사람이 쓸 수 있다. jobs CLI는 SET ROLE 연결을 거부한다.
- 기존 스테이징 DB는 bootstrap(BZ_ENV=staging)이 먼저 돌아야 표식이 생긴다(deploy.sh는 bootstrap→seed 순서).
- 덮어쓴 템플릿·양식을 참조하는 기존 claim이 새 내용을 보게 된다(스테이징 허용).
- 양식은 field_map만 덮어쓴다(base_pdf는 기존 import도 갱신하지 않음).

검증: pnpm verify exit 0(2469 통과). cli.test.ts에 production·미설정 거부, 옵션 없을 때 기존 가드, staging 덮어쓰기·멱등, 직접 UPDATE 차단 추가.
