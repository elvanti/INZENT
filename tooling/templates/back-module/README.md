# back-module 템플릿

복사 대상: `back/api/src/modules/<name>/`. 치환과 `.tpl` 처리는 `tooling/templates/README.md`.

| 파일 | 책임 |
|---|---|
| `index.ts` | 유일한 공개 면. `<camel>Routes(container)`와 다른 모듈용 tx 인자 함수 타입 |
| `routes.ts` | HTTP만(schemas · 인가 · service 호출) |
| `schemas.ts` | zod 요청·응답 |
| `service.ts` | 유스케이스 · tx 시작점 · `.catch(mapPgError)`. 분기 없는 작은 모듈은 삭제 |
| `repo.ts` | SQL만, tx 첫 인자 |

복사 뒤 할 일: ① `TODO` 주석(R30 이전/이후 import 경로)을 해결한다 ② `container.ts`에 서비스를 만들고 `app.ts`에 `<camel>Routes(container)` 1줄을 등록한다 ③ `back/api/test/modules/<name>/`에 PGlite 통합 테스트를 둔다 ④ 권한 이름은 `@bozone/shared/contracts`(rbac)에 먼저 추가한다.

주의: `AppError`·`mapPgError`·`core/`·`http/`는 R30 이전에는 존재하지 않는다. R30 전에 이 템플릿을 쓰면 현재 경로(`../../errors.js`, `../../plugins/*`)에 맞춰 고치고 파일 머리에 이유를 남긴다.
