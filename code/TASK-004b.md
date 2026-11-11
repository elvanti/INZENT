# TASK-004b 변경 메모
- 변경: eslint.config.mjs(변경 없음), tooling/eslint/boundaries.mjs, tooling/eslint/boundaries.test.mjs
- 구조: 겹치지 않는 AREAS(shared, packagesOther, web, admin, mobile, apiOutsideSensitive, apiSensitive, appsOther)로 나누고 영역별로 해당 경계를 모두 합쳐 no-restricted-imports 설정(뒤 항목만 적용되는 문제 해소; shared 에서 R1·R2 동시 보고).
- 상대 경로: `^(\.\./)+(packages|apps)/` 차단. 한계: 형제 패키지를 `../db` 로 가리키는 형태는 패키지 내부 상대 import 와 구분 불가라 못 잡는다. 동적 import()/require 미검사.
- R9 [N38 미결 제안]: `modules/sensitive/` 아래 깊은 경로 import 를 모듈 밖(apps/api)에서 금지. 모듈 진입점(`../sensitive`)은 공개 API 로 보아 허용(결정 사항). DATABASE_URL_CRYPTO 식별자/문자열 사용을 sensitive 밖(apps/**, packages/**)에서 금지(no-restricted-syntax).
- 미구현: bz_crypto 풀 "생성 호출" 위치 제한(lint 로 구분 불가). env 스키마 파일이 DATABASE_URL_CRYPTO 를 선언해야 하면 해당 파일 예외가 필요(위치 미정).
- 별칭(tsconfig paths) import 는 별칭 체계가 없어 미검사.
