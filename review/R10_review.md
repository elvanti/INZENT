# R10 디렉터리 이동 + 경계 lint, Master 문서 수정 검수

- 일자: 2026-11-20 / 검증자: reviewer.
- 대상 A: 스테이징된 R10(`git diff --cached -M`). 대상 B: 작업 트리의 ARCHITECTURE.md, AGENTS.md §11, `.claude/agents/*.md`.
- 기준:
  - A: REFACTOR_PLAN §5의 R10 행 done_when ①~⑦, refactor/R10-paths.md(조용한 실패), plan-review H3
  - B: REFACTOR_PLAN §4, ARCHITECTURE 나머지 절, AGENTS.md §1·§6.3

## 판정

| 대상 | 판정 | 차단 | 권고 |
|---|---|---|---|
| **A. R10** | **PASS** | 0 | 4 |
| **B. 문서 수정** | **FAIL** | 2 | 4 |

## 실행 결과 (A)

| 명령 | 결과 |
|---|---|
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | exit 0(back/api·back/jobs·front/web 등) |
| `pnpm test` | 101 passed, 2 skipped, 103 files. 테스트 1379 passed, 6 skipped, **총 1385**. exit 0 |
| `pnpm --filter @bozone/web build` | exit 0 |
| `node tooling/csp-check/check.mjs front/web/dist front/web/security-headers.json` | "CSP·서드파티 검사 통과: 9개 파일", exit 0 |
| (CI 단계 추가 확인) `pnpm format:check`, `tokens:check`, `tokens:check:spec` | 모두 통과(67쌍 미달 0, 137/137) |
| `git diff --cached -M --name-status` | R100 261, R097~R099 4, R086·R092 3, M 9. 모두 rename으로 인식 |

## A. 발견과 확인

### 1. 조용한 실패 4곳: 모두 막혔다

| 항목 | 이동 후 상태 | 테스트가 잡는가(glob 하나를 틀리게 했을 때, 코드 대조) |
|---|---|---|
| vitest include(passWithNoTests) | `front/*`·`back/*`·`packages/*`의 `test/**/*.test.{ts,tsx,mjs}`와 tooling. .mjs 포함 | boundaries.test.mjs:241–252. glob마다 실제 파일 ≥1개, 그리고 `(front\|back\|packages)/*/test/**` 아래 모든 테스트 파일이 include에 걸리는지 검사한다. glob을 틀리면 두 검사 중 하나가 실패한다 |
| 경계 규칙 AREAS glob | front/back 실경로 | :198–222. AREA마다 lint 대상 실제 파일 ≥1개(예약 admin·mobile은 0개여야 함)를 확인하고, `calculateConfigForFile`로 실제 적용된 규칙이 그 AREA 설정과 같은지 확인한다. files glob을 틀리면 0개가 되어 실패한다. ignores를 틀린 경우는 표본(영역당 최대 5개)에 걸릴 때만 잡는다(권고 A-R4) |
| eslint 암호 API 금지·keystore 예외 | `front/web/**`, `front/web/src/platform/keystore/**` | :232–239. 둘 다 실제 파일이 매치되고 규칙 심각도가 2/0인지 본다. 금지 glob을 틀리면 `main.rules[...]`가 undefined라 실패하고, 예외 glob을 틀리면 0 대신 2가 되어 실패한다 |
| CI db-postgres·csp-check 경로 | `vitest run back/db`, `front/web/dist front/web/security-headers.json` | :254–263. ci.yml에서 인자를 읽어 `back/db/test/**/*.test.ts`가 ≥1개인지, csp 입력 경로가 존재하는지 본다. 경로를 틀리면 실패한다 |

- 가상 경로 문제도 풀렸다. 위반 fixture가 모두 실제 파일 경로를 쓴다(`front/web/src/main.tsx`, `back/api/src/server.ts` 등).
- CLI `--stdin-filename` 테스트 3건이 실제 eslint.config.mjs가 적용되는지 확인한다.
- 남은 틈: **패키지 package.json의 `vitest run --root ../.. <경로>` 인자**는 이 테스트가 보지 않는다. R10-paths.md가 "조용히 쪽"으로 분류한 항목이다. 지금 값(back/api·back/db·back/jobs·packages/crypto-core)은 직접 확인했고 맞다. 다만 회귀를 막는 장치는 없다(권고 A-R2).

### 2. 기존 경계 규칙의 의미 보존

- **R1**: 이전 `packages/* ↛ 앱`에서 `packages/*, front 라이브러리, back 라이브러리 ↛ 앱`으로 넓어졌다. 예전 packages/ui·db·pdf·design-tokens가 front·back 라이브러리로 옮겨 갔으므로 의미가 보존된다.
- **R2·R4·R7**: 대상 영역 경로만 바뀌었고 정규식은 같다. 테스트 행이 모두 실제 경로로 옮겨졌다.
- **R9 import 규칙**: 같은 정규식, `apiOutsideSensitive` 영역. 보존된다.
- **R9 풀 규칙**: 바뀌었다. **빠지는 경우는 없다. 오히려 옛 규칙은 이미 꺼져 있었다.**
  - 옛 규칙은 `DATABASE_URL_CRYPTO` 식별자·리터럴을 막았다. 그런데 실제 환경 변수 이름은 `BZ_DB_URL_CRYPTO`다(back/api/src/config.ts:20·48, server.ts:79). 그래서 저장소 어디에서도 걸리지 않는, 조용히 무력한 규칙이었다.
  - 새 규칙은 `back/**`(sensitive 제외)에서 `db.crypto`·`x.db.crypto` 접근을 막는다. 현재 sensitive 밖 사용은 0건(git grep), lint도 통과한다.
  - REFACTOR_PLAN R10 행은 "구 식별자 규칙 제거, db.crypto 재정의는 R11b"였는데, 재정의를 앞당겨 넣었다. 조립 루트(server.ts)는 풀을 만들 뿐 `db.crypto`에 접근하지 않으므로 예외 없이도 맞다. 계획과 어긋나는 점은 기록만 한다.
  - 새 선택자는 다음 우회를 잡지 못한다(권고 A-R1):
    - 구조 분해 `const { crypto } = deps.db`
    - 별칭 `const d = deps.db; d.crypto(...)`
    - 계산 속성 `deps.db['crypto']`

### 3. 새 규칙과 상대경로 정규식

- front↛back(FRONT_AREAS × `@bozone/(api|jobs|db|server-core)`), back↛front(BACK_AREAS × FRONT 이름), packages↛front|back: 맞다.
  - FRONT·BACK 목록이 실제 디렉터리·패키지 이름과 같은지 :182–195가 검사한다. 새 패키지를 목록에 빠뜨리면 실패한다.
  - 위반·허용 fixture가 각 방향에 있다.
- 상대경로 `^(\.\./)+(packages|front|back)/`: 형제 계층을 건너는 우회(`../../../back/db/src` 등 7건)를 잡는다. 다음 두 가지는 못 잡는다. 둘 다 파일 주석에 적힌 한계 또는 비현실적인 경우라 참고로만 둔다.
  - 같은 계층 형제(`../db`)
  - `./../../back/...`처럼 `./`로 시작하는 지정자

### 4. lockfile

YAML로 파싱해 importers의 경로 이름과 `link:` 경로만 정규화해서 비교했다.
- importers 10 대 10, 의존 지정자·버전 차이 0
- `packages`·`snapshots`·`settings`·`lockfileVersion` 절은 바이트 동일
- **의존 버전 변경 없음.**

### 5. 테스트 수 1355 → 1385(+30)

- boundaries.test.mjs: HEAD에서 정적으로 센 37건이 이동 후 67건(실행해서 67 passed)이 됐다. 정확히 +30이다.
- 다른 테스트 파일의 변경은 문자열 4줄(제목·주석·메시지), m2-keys.test.ts의 상대경로 1줄, check.test.mjs 경로 1줄뿐이다. 테스트 수에는 영향이 없다.
- **+30은 전부 boundaries.test다.**

### done_when 대조

| # | 결과 |
|---|---|
| ① 검사·CI 초록 | 로컬에서 CI 단계를 모두 실행해 통과했다. db-postgres(실 PG) 잡은 로컬에서 실행하지 않았다(미검증) |
| ② AREA 실파일 매치 검사 | 있고 통과한다 |
| ③ 실경로 위반 fixture | web `crypto` 전역, back→front import, sensitive 밖 `db.crypto` 모두 실패를 확인한다 |
| ④ 유사도 95% 이상 | package.json 3개(R086·R092·R092)가 미달이다. 변경은 scripts 경로 인자 1~2줄뿐이고 git이 rename으로 인식했다. 작은 파일이라 생긴 수치이므로 허용한다(기록) |
| ⑤ 테스트 수 | 기준선 1355에 경계 테스트 30건이 더해졌다. 다른 파일 0건 차이. 파일 수는 91 + R02b 12 = 103으로 일치 |
| ⑥ `pnpm dev` | **미검증**(서버를 띄우는 명령이라 실행하지 않았다). vite.config.ts의 security-headers 경로는 build·csp-check 통과로 간접 확인 |
| ⑦ csp-check 새 경로 | 통과 |

### A 권고

| ID | 심각도 | 파일:줄 | 문제 | 제안 |
|---|---|---|---|---|
| A-R1 | 권고 | tooling/eslint/boundaries.mjs(마지막 블록) | `db.crypto` 선택자는 구조 분해·별칭·계산 속성으로 우회된다 | `VariableDeclarator[init.property.name='db'] > ObjectPattern > Property[key.name='crypto']`와 `MemberExpression[computed=true][property.value='crypto']`를 추가하거나, R11b public-face 규칙에서 함께 처리할 것(그때 fixture 추가) |
| A-R2 | 권고 | boundaries.test.mjs:254 부근 | 패키지 package.json의 vitest 경로 인자를 검사하지 않는다(조용한 실패 계열) | `front/*·back/*·packages/*/package.json`의 `vitest run --root ../.. (\S+)` 인자마다 실제 테스트 파일 ≥1개를 단언 |
| A-R3 | 참고 | back/db/package.json:6, front/web/vite.config.ts:9 | 설명·주석에 `apps/api`·`apps/jobs` 옛 경로가 남았다 | 다음 편집 때 정리 |
| A-R4 | 참고 | boundaries.test.mjs:214 | AREA 적용 확인이 표본 5개라, ignores glob을 틀린 경우는 표본에 걸릴 때만 잡는다 | ignores glob도 "실제 파일 ≥1개 매치"를 따로 단언(예: SENSITIVE는 :225에서 이미 함) |

## B. Master 문서 수정

### 차단

| ID | 파일:줄 | 문제 | 제안 |
|---|---|---|---|
| B-1 | ARCHITECTURE.md §0 표 | 위치표가 **아직 없는 위치를 현재 위치처럼** 안내한다. `back/server-core/src/ports/`(디렉터리 없음, §1 "P2"), `back/api/src/core/`·`http/`(§7: R30 전에는 `plugins/`·`auth/`·`errors.ts` 평면), `packages/shared/src/contracts/`·`incubating/`·`engines/`(§7: R21 전에는 평면 `src/<모듈>/`), `back/jobs/src/tasks/`·`cli.ts`. §0은 "새 코드를 쓰기 전에 이 표에서 위치를 찾는다"고 해서 워커가 지금 이 경로에 파일을 만들게 된다. 그러면 §7의 단계(R21·R30)보다 앞서 구조를 만들어 이동 계획과 충돌한다 | 표에 "적용 시점" 열을 넣거나, 머리말에 "§7에 적힌 시점 전에는 현재 위치(§7 '현재' 열)에 둔다"를 넣는다. 열이 바람직하다 |
| B-2 | ARCHITECTURE.md §9 "검사 대상" 행 | "lint·typecheck·test·format·CI에서 제외한다"를 현재 사실처럼 적었지만 **아직 구현되지 않았다**. eslint globalIgnores, tsconfig include, vitest include, .prettierignore 어디에도 `.old` 제외가 없다. 지금 `*.old/`를 만들면 lint·typecheck·test 대상이 된다(예: `front/web/test/x.old/a.test.ts`는 vitest include에 걸린다). 옛 코드가 깨진 import를 가지면 검사가 실패한다. old-guard도 없다 | "제외·old-guard는 후속 TASK에서 설정한다. 그 TASK 전까지 `.old` 표식을 만들지 않는다"로 고친다. 후속 TASK done_when에 4개 설정 제외 + boundaries.test식 실경로 검사(표식 파일이 검사 대상에서 빠지는지)를 넣는다 |

### 권고

| ID | 파일:줄 | 문제 | 제안 |
|---|---|---|---|
| B-3 | .claude/agents/master.md(새 줄 "ListAgents로 … 피어에 맡긴다") ↔ AGENTS.md §1 | master.md는 "피어 세션이 있으면 피어에 먼저 맡긴다(2026-11-20 사용자 지시)"라고 하고, AGENTS.md §1은 "기본은 서브에이전트, 피어는 사용자가 띄우라고 할 때만"이다. 두 문서가 모순이다. AGENTS.md가 우선한다고 스스로 밝히므로 지금은 master.md 줄이 효력이 없다 | 사용자 지시가 맞다면 AGENTS.md §1도 같은 날짜로 고친다(사용자 지시인지는 reviewer가 확인할 수 없다) |
| B-4 | ARCHITECTURE.md §9 "표식"·"넣기·빼기" 행 | ① 단일 파일 규칙 `<이름>.old.<확장자>`를 테스트에 적용하면 `a.test.old.ts`인지 `a.old.test.ts`인지 모호하다. 뒤쪽이면 vitest `*.test.ts`에 계속 걸린다 ② "표식 경로 수정 시 push 실패"와 "넣기·빼기는 rename 커밋"이 충돌한다. old-guard가 순수 rename(R100)은 허용해야 한다 | ① 예시에 테스트 파일(`a.test.old.ts`)을 추가 ② "old-guard는 rename만 담은 커밋은 허용"을 명시 |
| B-5 | ARCHITECTURE.md §0 "브라우저 암호화·키" 행 | "그 밖에서 `crypto.subtle`" 금지라고 적었지만 실제 lint는 `crypto`·`SubtleCrypto` 전역 전체를 막는다(`crypto.randomUUID`·`getRandomValues` 포함) | "그 밖에서 `crypto` 전역(Web Crypto 전부)" |
| B-6 | ARCHITECTURE.md 절 순서, AGENTS.md §11 첫 항목 | §9가 §8(변경 이력) 앞에 있다. §11의 "새 파일은 `tooling/templates/` 골격으로 시작"은 템플릿이 있는 3종(back 모듈·front feature·engine)에만 해당한다 | §9를 §8 앞으로 번호를 바꾸거나 변경 이력을 마지막 번호로. §11은 "템플릿이 있는 종류(§4.1)는"으로 한정 |

확인한 일치 사항:
- §0의 back 모듈 파일 구성, front feature 구성, 테스트 위치("원본과 같은 상대 구조")는 §4와 일치한다. back은 `test/modules/<기능>/`, front는 `test/features/<기능>/`.
- `tooling/templates/{back-module,engine,front-feature}`와 `refactor/old-candidates.md`는 실제로 있다.
- AGENTS.md §11의 절 번호 참조(§0·§4.2·§4.3·§9)가 맞다.
- 에이전트 정의의 git 문구: code-reviewer·debugger의 "커밋 가능"이 "git 쓰기 금지, 커밋은 Master만"으로 바뀌어 §6.3과 일치한다. coder는 이미 같은 문구였다.
- 기준 포인터 줄은 master를 뺀 9개 정의에 같은 문장으로 들어갔다.

## 검증하지 못한 것

- CI db-postgres 잡(실 PostgreSQL 17)과 `pnpm dev`(done_when ⑥).
- B-3의 "사용자 지시" 여부.
