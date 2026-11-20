# R40 tsup 번들 검수

- 일자: 2026-11-21 / 검증자: reviewer.
- 대상: 미커밋 작업 트리의 R40 파일.
  - `back/{api,jobs}/package.json`, `back/{api,jobs}/tsup.config.ts`
  - `back/db/src/paths.ts`, `back/api/src/server.ts`
  - `pnpm-lock.yaml`
  - 범위 밖인 `packages/shared/package.json`(test 스크립트 추가)은 판정하지 않았다.
- 기준: plan/tasks.md R40 행과 P4 done_when R40, plan/decisions.md D-046.
- 참고: 검수 도중 R40 변경이 한동안 stash@{0}에 들어가 작업 트리에서 사라졌다가 돌아왔다. 아래 실행은 모두 복원된 작업 트리에서 했다.

## 판정: PASS (차단 0, 권고 3, 참고 3)

## 실행 결과

| 명령 | 결과 |
|---|---|
| `pnpm --filter @bozone/api build` | "Build success". `dist/server.js` 3.00MB와 소스맵 생성 |
| 번들 실행: `node back/api/dist/server.js`, cwd=/private/tmp, PGlite 개발 모드, 임시 키, 빈 포트, `BZ_MIGRATIONS_DIR`·`BZ_DATA_DIR` 지정, BZ_DEV_SEED=1 | `GET /v1/health` **200** `{"status":"ok","version":"0.1.0"}`. "Server listening" 1회 |
| 심볼릭 링크(`scratchpad/link-server.js` → dist/server.js)로 실행 | listen 1회 |
| `import()`로만 불러옴(직접 실행 아님) | listen 0회, export `startServer`만 |
| `BZ_MIGRATIONS_DIR` 없이 번들 실행 | 시작할 때 실패: `ENOENT … scandir '…/back/api/migrations'`(권고 R1) |
| 번들의 정적 import(내장 모듈 제외) | `@node-rs/argon2` 1, `pg` 3뿐. **pglite 정적 import 0**. pglite·contrib 3개·`drizzle-orm/pglite`는 동적 `import()` 5개로만 남는다 |
| `pnpm test` | 103 passed, 2 skipped, 105 files. 테스트 1462 passed, 6 skipped, 총 1468(기준선과 같다) |
| `pnpm typecheck` / `pnpm lint` | 통과 |

## 1. external/noExternal 경계

- `noExternal: [/^(?!(@node-rs/argon2|pg|@electric-sql/pglite|drizzle-orm/pglite)(\/|$))/]`와 `external` 같은 목록. 동작이 의도와 맞다.
  - `pg`는 `(/|$)` 경계 때문에 `pg` 자체와 그 하위 경로만 빠진다.
  - `pg-protocol` 등은 `pg` 안에서 쓰이므로 번들 쪽에서 부르지 않는다.
  - `drizzle-orm/node-postgres`는 번들되고 `pg`를 external로 import한다.
  - 번들 결과의 외부 import가 위 목록과 정확히 같다.
- 번들 안 런타임 require 중 패키지는 `__require("supports-color")` 하나다. debug 계열의 선택적 require(try/catch)라 없어도 동작한다.
- **P5 전달 문서화: 필요하다(권고 R2).**
  - tsup.config.ts 주석에 external과 env 주입이 적혀 있지만, P5(이미지·compose) TASK에는 다음이 넘어가야 한다.
    - ① 런타임 `node_modules`에 argon2(플랫폼 바이너리)와 pg
    - ② `back/db/migrations`(과 시드용 `data/`) 복사, 그리고 `BZ_MIGRATIONS_DIR`(`BZ_DATA_DIR`) 설정
    - ③ pglite는 devDependency라 운영 이미지에 없다. `BZ_DEV_PGLITE=1`은 운영 설정 검증이 이미 막는다
  - 또 D-046은 "external만 `pnpm deploy --prod`로 설치"라고 적었다. 하지만 `pnpm deploy --prod`는 back/api의 **dependencies 전부**(fastify·zod 등 이미 번들된 것 포함)를 설치한다. 동작에는 문제가 없고 이미지만 커진다. external만 설치하려면 별도 매니페스트가 필요하다. P5에서 정할 것.

## 2. 직접 실행 판정

새 판정: `import.meta.url === pathToFileURL(realpathSync(argv[1])).href`, 그리고 기존 `argv[1].endsWith('server.ts')`. 둘 중 하나면 한 번 listen한다(같은 if 블록).

| 경우 | 결과 |
|---|---|
| 번들 직접 실행(일반 경로, /tmp 아래, 심볼릭 링크) | listen 1회(실행 확인) |
| 다른 코드가 import | listen 0회(실행 확인) |
| 테스트 하네스(vitest가 server.ts import, argv[1] = vitest 실행 파일) | 둘 다 거짓. 전체 테스트 1468 통과 |
| tsx 개발(`tsx src/server.ts`, `tsx watch`) | `endsWith('server.ts')` 경로는 바뀌지 않았다(코드 대조) |

- listen이 두 번 되거나 테스트에서 listen되는 회귀는 없다.
- `realpathSync`가 실패하면(인자가 파일이 아님) false라 안전하다.

## 3. config 밖에서 `process.env` 직접 읽기

**지금은 허용한다. R41 이후 이동을 후속으로 두는 것에 동의한다(권고 R1).**
- `MIGRATIONS_DIR`는 back/db 모듈 상수다. api·jobs·테스트가 공유하므로, api의 zod config로 옮기려면 db의 API를 바꿔야 한다(함수 인자로 받기).
- `BZ_DATA_DIR`는 개발 전용 devSeed에서만 쓴다.
- 다만 번들 실행에서 `BZ_MIGRATIONS_DIR`를 빠뜨리면, 기본값이 존재하지 않는 `back/api/migrations`가 되어 시작할 때 ENOENT 스택 트레이스로 죽는다. 멈추는 것(fail fast) 자체는 맞지만, 메시지가 config 오류 형식이 아니라 원인을 찾기 어렵다.

## 4. tsup 9.0.0 고정과 banner

- 정확한 버전 고정이고, 배포일(2026-10-14)로부터 한 달이 지났다. devDependency라 운영 이미지에 들어가지 않는다.
- lockfile 변경은 **추가만** 있다(삭제 줄 0). 추가된 것은 tsup과 그 개발 도구 의존(bundle-require, sucrase, chokidar 등)이고, 운영 의존 그래프는 바뀌지 않았다.
- banner `import { createRequire as __bzCreateRequire } from 'node:module'; const require = __bzCreateRequire(import.meta.url);`
  - 번들된 CJS 의존의 `require`를 ESM에서 제공하는 표준 방식이다.
  - 기준 경로가 dist/server.js라, external require는 배포 위치의 `node_modules`에서 풀린다.
  - 별칭 이름(`__bzCreateRequire`)이라 번들 안 식별자와 충돌하지 않는다. 빌드와 실행이 성공했다.
  - **안전하다.**

## 권고

| ID | 심각도 | 파일 | 문제 | 제안 |
|---|---|---|---|---|
| R1 | 권고 | back/db/src/paths.ts, back/api/src/server.ts | 번들에서 `BZ_MIGRATIONS_DIR`를 빠뜨리면 존재하지 않는 기본 경로로 ENOENT 크래시가 난다. env를 zod config 밖에서 읽는다 | R41/R44에서 config(zod)로 옮긴다. 그 전이라도 api·jobs 시작 시 디렉터리 존재를 검사해 "BZ_MIGRATIONS_DIR 필요" 형식의 오류를 낸다 |
| R2 | 권고 | plan/tasks.md P5, D-046 | 운영 이미지 요건(external 런타임 설치, migrations·data 복사와 env, `pnpm deploy --prod`가 전체 dependencies를 설치한다는 점)이 P5 TASK에 적혀 있지 않다 | P5(Dockerfile·compose) 행 done_when에 위 ①~③을 넣고, D-046의 "external만 설치" 문구를 실제와 맞춘다 |
| R3 | 권고 | R40 행 | 행에는 "jobs `dist/cli.js`"가 있지만, 진입점이 R44에서 생겨 이번에는 설정 파일만 있고 build·start 스크립트가 없다 | tasks.md R40·R44 행에 이 이관을 적는다(주석에는 있음) |

## 참고

- 번들 안 `__require("supports-color")`는 선택적 require다.
- `packages/shared/package.json`의 test 스크립트 추가는 R40 범위 밖이라 판정하지 않았다. 커밋 범위에서 분리할 것.
- 검수 중 R40 변경이 stash@{0}에 들어갔다가 복원됐다. 커밋 전에 작업 트리가 의도한 상태인지 Master가 확인할 것.

## 검증하지 못한 것

- 실제 PostgreSQL(bz_app·bz_crypto) 운영 모드에서의 번들 실행.
- Linux 컨테이너에서의 argon2 네이티브 바이너리 선택(P5).
- `tsx watch` 개발 실행(코드 대조만).
