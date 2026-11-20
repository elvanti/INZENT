# R10 디렉터리 이동 사전 조사: 깨질 경로 참조

> 작성: tester 세션(읽기 전용 조사), 2026-11-20. 기준: main 작업 트리(R02b A·B 테스트 포함). 저장소 파일은 이 문서 말고는 바꾸지 않았다.
> 이동(REFACTOR_PLAN §4.1):
> - apps/web → front/web
> - apps/api → back/api
> - apps/jobs → back/jobs
> - packages/{ui, design-tokens, pdf} → front/*
> - packages/db → back/db
> - packages/{shared, crypto-core}는 그대로 둔다
>
> 분류
> - **(a)** 그대로 동작한다. 깊이가 같거나 이동하지 않는 대상을 가리킨다.
> - **(b)** 문자열만 바꾸면 된다.
> - **(c)** 로직 확인이 필요하다.

## 0. 핵심 결론 (먼저 읽을 것)

1. **안 고치면 조용히 꺼지는 것이 3곳 있다(c).** 오류 없이 검사가 사라지므로 가장 위험하다.
   - `vitest.config.mjs:6`: include가 `apps/*`·`packages/*`이고 `passWithNoTests: true`다. 안 고치면 api·web·jobs·db·ui·pdf·design-tokens 테스트가 **실행되지 않은 채 통과**한다.
   - `tooling/eslint/boundaries.mjs:14-23·82`: 경계 규칙 영역이 `apps/**`·`packages/**` glob이다. 안 고치면 front/·back/ 코드에 **경계 규칙이 하나도 걸리지 않는다**. `boundaries.test.mjs`는 가상 경로(`apps/web/src/x.ts`)로 검사하므로 규칙과 테스트를 둘 다 안 고쳐도 테스트는 계속 통과한다.
   - `eslint.config.mjs:16·26`: `apps/web/**`의 암호 API 금지 규칙(TASK-020)이 꺼진다.
   - 확인 방법(추정): 이동 후 `npx vitest run --reporter=json`으로 테스트 파일 수가 기준선 91개와 같은지, `npx eslint --print-config front/web/src/main.tsx`에 `no-restricted-imports` 패턴이 있는지 본다.
2. **소리 나게 깨지는 것.** 실행하면 바로 실패하므로 찾기 쉽다.
   - `pnpm-workspace.yaml`
   - lockfile importers 경로
   - package.json의 `vitest --root ../.. apps/api/` 인자. 경로가 없으면 0개 파일을 실행한다(passWithNoTests). 정확히는 "조용히" 쪽이다.
   - CI의 csp-check 경로, `tooling/csp-check/check.test.mjs:8`
   - `packages/db/test/m2-keys.test.ts:9`의 형제 경로 `../../crypto-core`
3. **깊이가 같아서(2단 → 2단) 그대로 동작하는 것이 대부분이다.** `../../tsconfig.base.json`, `data/` 상대경로, `import.meta.glob`, `MIGRATIONS_DIR`가 여기에 든다. 단, **이동하는 패키지가 이동하지 않는 형제를 1단 상대경로로 가리키면 깨진다**(packages/db → crypto-core 1건). 함께 이동하는 형제끼리는 괜찮다(ui → design-tokens).
4. test/poc/**: 깨지는 import는 **0건**이다. 53건 모두 `@bozone/shared`이고, 이동 대상을 상대경로나 이름으로 가리키는 곳은 없다.

## 1. 사용한 검색 (재현용)

```sh
# 대상 파일: 추적 + 미추적(무시 제외), node_modules·dist 제외 → 1,003개
git ls-files -co --exclude-standard | grep -vE '(^|/)(node_modules|dist)/' > files.txt
# 코드·설정만(이력 문서 plan|review|code|refactor|docs|info|design|test/web|logs|debug, *.md, lockfile 제외) → 799개
grep -vE '^(plan|review|code|refactor|docs|info|design|test/web|logs|debug)/|\.md$|pnpm-lock' files.txt > code.txt

# G1 이동 대상 경로 문자열(전체 1,003개 대상) → 383줄
xargs -0 grep -nE "apps/(web|api|jobs)|packages/(ui|design-tokens|pdf|db)\b"
# G2 2단 이상 상대경로(code.txt, test/poc 제외)
xargs -0 grep -nE "['\"\`(]((\.\./){2,})"
# G3 형제 패키지 1단 상대경로(code.txt)
xargs -0 grep -nE "\.\./(shared|crypto-core|db|ui|pdf|design-tokens|web|api|jobs)(/|['\"])"
# G4 glob·디렉터리 리터럴(code.txt)
xargs -0 grep -nE "['\"](apps|packages)/\*|['\"](apps|packages)['\"]|'apps/|\"apps/|'packages/|\"packages/"
# G5 경로 기준점(apps|packages|tooling 비테스트)
xargs -0 grep -nE "import\.meta\.(url|glob|dirname)|__dirname|process\.cwd\(\)"
# G6 test/poc import
grep -rhoE "from ['\"][^'\"]*(packages|@bozone)[^'\"]*['\"]" test/poc
# G7 lockfile importers
grep -nE "^  (apps|packages)/|link:\.\./" pnpm-lock.yaml
# 그 밖에 직접 확인: .githooks/pre-push, .github/workflows/ci.yml 전체, .prettierignore, 각 package.json scripts, tsconfig*.json, .claude/(일치 0건)
```

G2의 apps/api/src/modules/*·apps/web/src/features/* 내부 상대 import(`../../auth/config.js` 등, 약 100줄)는 패키지 안에서만 오가는 경로라 전부 (a)다. 표에는 대표 1행만 넣었다.

## 2. 참조 표: 설정·스크립트·코드

| 파일:줄 | 현재 참조 | 분류 | 바꿀 값 |
|---|---|---|---|
| pnpm-workspace.yaml:2-3 | `'apps/*'`, `'packages/*'` | b | `'front/*'`, `'back/*'`, `'packages/*'`. apps/는 비게 되므로 제거한다 |
| pnpm-lock.yaml:33·82·107·184·203·205·239 (importers) + `link:../../packages/{db,design-tokens,pdf,ui}` (37~123, 243) | importer 키와 link 경로 | b(생성) | 손으로 고치지 않는다. `pnpm install`(frozen 아님)로 다시 생성한 뒤 diff를 확인한다(§4) |
| vitest.config.mjs:6 | `'packages/*/test/**…'`, `'apps/*/test/**…'` | **c** | `'packages/*/test/**/*.test.{ts,tsx,mjs}', 'front/*/test/**/*.test.{ts,tsx,mjs}', 'back/*/test/**/*.test.{ts,tsx,mjs}'`. 지금 apps/는 `{ts,tsx}`, packages/는 mjs까지 받는다. **design-tokens에 `.mjs` 테스트 2개**, web에 `.tsx` 8개, ui에 `.tsx` 1개가 있다(확인). 그러므로 front/ glob은 반드시 `{ts,tsx,mjs}`여야 한다. 빠뜨리면 design-tokens 테스트 2개가 조용히 빠진다. passWithNoTests 때문에 테스트 파일 수를 대조해야 한다 |
| eslint.config.mjs:9 | globalIgnores `'packages/design-tokens/tokens.ts'` | b | `'front/design-tokens/tokens.ts'` |
| eslint.config.mjs:14·21·22 | 주석·메시지 `apps/web/src/platform/keystore` | b | `front/web/…` |
| eslint.config.mjs:16 | `files: ['apps/web/**']` | **c** | `['front/web/**']`. 안 고치면 암호 API 금지 규칙이 조용히 꺼진다 |
| eslint.config.mjs:26 | `files: ['apps/web/src/platform/keystore/**']` | b | `front/web/…` |
| tooling/eslint/boundaries.mjs:14 | `SENSITIVE = 'apps/api/src/modules/sensitive/**'` | b | `'back/api/src/modules/sensitive/**'` |
| tooling/eslint/boundaries.mjs:16-23 (AREAS) | `packages/**`, `apps/web/**`, `apps/admin/**`, `apps/mobile/**`, `apps/api/**`, `apps/**` | **c** | 영역을 다시 짜야 한다. ① packagesOther(`packages/**` 중 shared 제외)는 이동 후 crypto-core만 남는다. front/ui·pdf·design-tokens·back/db에는 R1(앱 import 금지)을 걸 영역이 없어진다 → `front/{ui,pdf,design-tokens}/**`, `back/db/**`를 "라이브러리" 영역으로 추가한다. ② web → `front/web/**`, api → `back/api/**`, appsOther → `back/jobs/**`(+미래 앱). ③ admin·mobile 위치는 §4.1에 없다(추정: `front/admin`, `front/mobile`) → Master·architect가 결정한다 |
| tooling/eslint/boundaries.mjs:8·10·29-31 | `APPS` 이름 목록과 R1 "packages/* ↛ apps/*" | **c** | 이름 기반 규칙이라 이동 자체로는 깨지지 않는다. 다만 영역 이름이 바뀐다. §4.2의 front ↛ back 금지는 P1 R11 규약 범위다(R10은 기존 규칙 유지만). 경계 의미는 그대로 두고 영역만 옮길 것을 권한다 |
| tooling/eslint/boundaries.mjs:55 | regex `'^(\\.\\./)+(packages|apps)/'` | **c** | `(packages|apps|front|back)`로 넓힌다. 안 넓히면 `../../../back/db/src` 같은 상대 우회가 통과한다 |
| tooling/eslint/boundaries.mjs:82 | `files: ['apps/**', 'packages/**']` (DATABASE_URL_CRYPTO) | **c** | `['front/**', 'back/**', 'packages/**']` |
| tooling/eslint/boundaries.mjs:5·7·31·36·41·46·51·62·89 | 주석·메시지의 경로 | b | 새 경로로 바꾼다(메시지 문자열이라 동작과는 무관) |
| tooling/eslint/boundaries.test.mjs:21-28·41-45·52-54·60-62·69-72·82-83·101-102·112-119 (가상 경로 33개 + CLI 1개) | `'apps/web/src/main.tsx'`, `'packages/ui/src/button.ts'`, `'../../../packages/db/src'` 등 | **c** | 경로 문자열을 바꾸면 끝나는 것처럼 보이지만, **규칙 영역 재설계(위)와 한 묶음으로** 바꿔야 한다. 상대 우회 사례(41-45·102)에는 `../../../back/db/src`를 추가한다. 테스트가 통과한다고 실제 경로에 규칙이 걸린다는 뜻은 아니므로, `--print-config`로 실경로를 1건 이상 검사하는 테스트를 추가하라고 권한다(추정) |
| tooling/eslint/boundaries.test.mjs:8 | `new URL('../../', import.meta.url)` | a | tooling/은 이동하지 않는다 |
| .prettierignore:17-19 | `packages/design-tokens/tokens.{css,ts,json}` | b | `front/design-tokens/…`. 안 고치면 생성물에 prettier가 걸려 format:check가 실패한다(소리 남) |
| .prettierignore:11 `test/`, eslint.config.mjs:9 `'test/'` | — | a | 이동과 무관하다. prettier의 `test/`는 모든 깊이의 test 디렉터리에 맞는다(현재도 apps/*/test 제외) |
| .github/workflows/ci.yml:36 | `node tooling/csp-check/check.mjs apps/web/dist apps/web/security-headers.json` | b | `front/web/dist front/web/security-headers.json` |
| .github/workflows/ci.yml:75 | `pnpm exec vitest run packages/db …` | b | `back/db`. 안 고치면 0개 파일 실행 + passWithNoTests로 **실 PG 잡이 조용히 통과**한다(c에 가깝다) |
| .github/workflows/ci.yml:48 | 주석 `packages/db`, `apps/api` | b | 주석 |
| .github/workflows/ci.yml:25·72 | `cache: pnpm` | a | 키는 lockfile 해시다. lockfile이 바뀌면 캐시가 한 번 무효화될 뿐이다(§4) |
| .githooks/pre-push | `pnpm lint && … pnpm test` | a | 경로 참조 없음 |
| package.json(루트) scripts | `pnpm --filter @bozone/web dev` 등 | a | `--filter`는 이름 기준이다 |
| apps/api/package.json:9 | `vitest run --root ../.. apps/api/` | b | `back/api/`. `--root ../..`는 깊이가 같아서 (a) |
| apps/api/package.json:10 | `… apps/api/test/openapi.test.ts` | b | `back/api/test/openapi.test.ts` |
| apps/jobs/package.json:9 | `vitest run --root ../.. apps/jobs/` | b | `back/jobs/` |
| packages/db/package.json:12 | `vitest run --root ../.. packages/db/` | b | `back/db/` |
| packages/db/package.json:6 | description "서버(apps/api·apps/jobs) 전용" | b | 문구 |
| packages/crypto-core/package.json test | `--root ../.. packages/crypto-core/` | a | 이동하지 않는다 |
| */tsconfig.json:2 (web·api·jobs·db·ui·pdf·design-tokens) | `"extends": "../../tsconfig.base.json"` | a | 깊이가 같다 |
| tsconfig.base.json | paths·references 없음 | a | — |
| packages/db/src/paths.ts:3 | `new URL('../migrations', import.meta.url)` | a | 패키지 안쪽 경로다 |
| apps/api/src/server.ts:45 | `new URL('../../../data/claim-templates/', import.meta.url)` | a | back/api/src에서 3단 위 = 루트. 깊이가 같다 |
| apps/api/src/server.ts:126 | `import.meta.url === file://argv[1]` | a | — |
| apps/api/src/modules/**/routes.ts (예: auth/routes.ts:18 `'../../auth/config.js'`) | 앱 내부 상대 import(약 80줄) | a | 패키지 안쪽 경로다 |
| apps/web/src/features/claims/templates.ts:4 | `import.meta.glob('../../../../../data/claim-templates/*/v*.json')` | a | front/web/src/features/claims에서 5단 위 = 루트. 깊이가 같다. vite가 루트 밖 glob을 허용하는 설정(`server.fs.allow`)은 따로 없고 지금도 동작하므로 그대로 둔다(추정) |
| apps/web/src/features/** (`'../../platform/api'` 등 약 25줄) | 앱 내부 | a | — |
| apps/web/vite.config.ts:14 | `new URL('./security-headers.json', import.meta.url)` | a | 같은 디렉터리다 |
| apps/web/vite.config.ts:10·27-28 | dev·preview 프록시 `BZ_DEV_API ?? 'http://127.0.0.1:8080'` | a | URL 기준이라 경로와 무관하다 |
| apps/web/vite.config.ts:9 | 주석 `apps/api` | b | 주석 |
| apps/api/test/*.test.ts (claim-files:28, claims:32, consents:33, documents:21, signature-stroke:31, signing:21) | `'../../../data/claim-templates/non_life/v1.json'` | a | 깊이가 같다 |
| apps/api/test/characterize/*.test.ts (claim-files:46, claims:37, sensitive:65, signing:78) | `'../../../../data/claim-templates/…'` | a | 깊이가 같다 |
| apps/api/test/characterize/{auth:2, sensitive:6} | `'../../src/auth/totp'` | a | 패키지 안쪽 경로다 |
| apps/api/test/openapi.test.ts:11 | `new URL('../openapi.json', import.meta.url)` | a | — |
| apps/api/test/openapi.test.ts:8·45 | 주석·메시지 `apps/api/openapi.json` | b | 메시지 |
| apps/api/test/customers.test.ts:124-125 | 테스트 이름 `apps/api/src`, `new URL('../src', …)` | a(경로) / b(이름) | 경로는 안쪽이다. 이름만 바꾼다 |
| apps/jobs/test/jobs.test.ts:25 | `new URL('../../../data', import.meta.url)` | a | 깊이가 같다 |
| **packages/db/test/m2-keys.test.ts:9** | `new URL('../../crypto-core/test/vectors/golden-envelope-v1.json', import.meta.url)` | **b** | back/db/test → `../../../packages/crypto-core/test/vectors/golden-envelope-v1.json`. 안 고치면 ENOENT로 실패한다(소리 남). G3에 걸린 유일한 "이동 ↔ 비이동" 형제 참조다 |
| packages/db/test/pg-real.test.ts:12 | 주석 `packages/db` | b | 주석 |
| packages/ui/test/styles.test.ts:7 | `new URL('../../design-tokens/tokens.css', import.meta.url)` | a | ui와 design-tokens가 함께 front/로 간다 |
| packages/ui/test/styles.test.ts:14 | describe 이름 `packages/ui` | b | 이름 |
| packages/design-tokens/scripts/tokens.mjs:4 | `pkgUrl = new URL('../'+file, import.meta.url)` | a | 패키지 루트 기준이다 |
| packages/design-tokens/scripts/check-spec.mjs:16 | `pkgUrl('../../design/DESIGN_SPEC.md')` | a | front/design-tokens에서 2단 위 = 루트 |
| packages/design-tokens/tokens.json:2 | `$description` 안의 "원천 이전 위치: packages/design-tokens/tokens.json" | **c** | 이 파일은 `design/tokens.draft.json`과 **바이트가 같아야 한다**(.prettierignore 주석, `cmp`로 지금 동일함을 확인). 바꾸려면 두 파일을 같이 바꾼다. 과거 위치를 적은 문구라 **그대로 두기를 추천**한다 |
| packages/pdf/test/bench.test.ts:1 | 주석의 실행 명령 `packages/pdf/test/bench.test.ts` | b | 주석 |
| packages/pdf/README.md:15·23 | 실행 명령 `npx vitest run packages/pdf…` | b | `front/pdf` |
| packages/crypto-core/README.md:75 | `node packages/crypto-core/scripts/gen-golden.mjs` | a | 이동하지 않는다 |
| packages/shared/test/{seed-data:2, templates:2-5} | `'../../../data/…'` | a | 이동하지 않는다 |
| tooling/csp-check/check.test.mjs:8 | `new URL('../../apps/web/security-headers.json', import.meta.url)` | b | `'../../front/web/security-headers.json'`. 안 고치면 ENOENT로 실패한다 |
| tooling/seed-validate/seed-data.test.mjs:8·10 | `'../../packages/shared/src/seed/index.ts'`, `'../../data'` | a | 이동하지 않는다 |
| test/poc/** (코드) | `@bozone/shared` 53건 | a | 깨지는 import **0건**(G6). README 주석 2건은 §3에 넣었다 |
| test/web/2026-11-12_TASK-020/check.mjs | `apps/web` 1건 | b(이력) | 과거 점검 스크립트다. 다시 돌릴 일이 없으면 그대로 둔다(추정) |
| review/scripts/*.mjs·*.py (task001b·c_fail_paths, verify_design_tokens) | `packages/design-tokens` 등 14건 | b(이력) | 검수 기록용 스크립트다. 그대로 두고, 다시 쓸 때 고친다 |

## 3. 문서: 갱신 필요 목록 (내용 수정은 R10 커밋 또는 직후 문서 동기화에서 한다)

**살아 있는 규칙·안내 문서(갱신 필요)**

| 파일:줄 | 내용 |
|---|---|
| SPECS.md:59 | "디자인 토큰 원천은 packages/design-tokens/tokens.json" → front/design-tokens |
| AGENTS.md | 이동 대상 경로 언급 없음(§6.2의 `packages/shared/`, `data/claim-templates/`, `test/poc/`는 이동하지 않는다). 갱신 불필요. 단 R11에서 ARCHITECTURE.md 참조를 추가할 수 있다 |
| packages/shared/CLAUDE.md, packages/shared/AGENTS.md | 이동 대상 언급 없음(G1 0건). 갱신 불필요 |
| data/claim-templates/CLAUDE.md, test/poc/CLAUDE.md, test/poc/AGENTS.md | 언급 없음. 갱신 불필요 |
| docs/infra/ci-policy.md:10 | `packages/db` 테스트 → back/db |
| design/DESIGN_SPEC.md:283·287 | `packages/ui` → front/ui. §4보다 뒤라 check-spec 대상 밖이고 동작에는 영향 없다 |
| packages/pdf/README.md:15·23 | 실행 명령 경로(§2) |
| packages/db/package.json:6 | description(§2) |
| test/poc/claim-wizard/README.md:8, test/poc/rls-set-local/RESULT.md:21 | `apps/web`, `packages/db` 언급. 선택 사항 |
| REFACTOR_PLAN.md | 계획서 자체다. R10 완료 표시만 한다 |

**이력 문서(갱신 불필요, 당시 경로 기록)**: plan/(tasks 55, extensibility 16, stack-proposal 12, decisions 6, roadmap 3, schema 2, progress 1, log/* 5), review/(약 45), code/(약 35), refactor/(약 50, 이 문서 포함), docs/superpowers/(9), info/(1), design/tokens.draft.json(1, 바이트 동일 대상), REFACTOR_PROCESS.md(8). G1 383줄 중 약 300줄이 여기에 해당한다. plan/progress.md는 Master가 다음 항목을 쓸 때 새 경로로 적으면 된다.

## 4. 위험 요소

| 항목 | 판단 |
|---|---|
| 워크스페이스 이름 | **바뀌지 않는다.** 9개 모두 package.json `name`이 `@bozone/<디렉터리 이름>`이다(api, jobs, web, crypto-core, db, design-tokens, pdf, shared, ui). 디렉터리 이름(마지막 경로)도 그대로라서 boundaries.mjs:5의 "@bozone/<디렉터리 이름>" 전제가 유지된다. `workspace:*` 의존도 이름 기준이라 package.json의 dependencies는 고칠 필요가 없다 |
| lockfile | **다시 생성해야 한다.** importers 키(`apps/api:` 등 9개)와 `link:../../packages/db` 같은 상대 link가 경로 기준이다. `pnpm install`(frozen 아님)을 실행한 뒤 lockfile diff가 **importer 키와 link 경로만** 바뀌었는지 확인하고 같은 커밋에 넣는다. 그러지 않으면 CI의 `pnpm install --frozen-lockfile`가 실패한다(추정, 미검증: pnpm 11의 정확한 오류 문구) |
| node_modules | `git mv`는 디렉터리를 통째로 rename하므로 무시된 `apps/web/node_modules`도 함께 옮겨진다(추정). 그 안에서 워크스페이스 형제를 가리키는 심볼릭 링크(예: `@bozone/db → ../../../packages/db`)가 깨지므로 `pnpm install`이 반드시 필요하다. 깔끔하게 하려면 이동 전에 각 패키지의 `node_modules`를 지우는 편이 안전하다(추정) |
| vite dev 프록시 | URL 기준(`BZ_DEV_API`, 127.0.0.1:8080)이라 영향이 없다 |
| vite `import.meta.glob` | templates.ts:4는 깊이가 같아서 그대로 동작한다. 빌드 후 템플릿 4종이 번들에 들어가는지(`pnpm --filter @bozone/web build` 후 dist에 non_life 등이 있는지) 1회 확인할 것을 권한다 |
| vite 캐시 | `node_modules/.vite`는 함께 이동하거나 다시 만들어진다. 영향 없음 |
| CI 캐시 키 | `actions/setup-node` `cache: pnpm`(ci.yml:25·72)은 lockfile 해시가 키다. 한 번 캐시 미스가 날 뿐이다. 다른 `actions/cache`나 `working-directory`는 없다 |
| CI 생성물 일치 검사(ci.yml:38-46) | `tokens:build` 뒤 `git status --porcelain`이 비어 있어야 한다. 이동 후 front/design-tokens에서 생성물이 같은 바이트로 나오는지 로컬에서 `pnpm tokens:build && git status`로 확인한다 |
| passWithNoTests | §0-1. 이동 커밋의 검증에 "테스트 파일 수·테스트 수가 기준선(91 파일 / 1245, R02b 추가분 포함 시 그 수)과 같다"를 꼭 넣을 것 |
| boundaries 영역 재설계 | R10 "이동만" 범위와 겹친다. 새 경계(front ↛ back)를 추가하는 것은 R11 일이지만, **기존 규칙이 새 경로에 계속 걸리게 하는 것**은 R10에서 해야 한다. admin·mobile 위치 결정이 필요하다(Master 결정) |
| `apps/` 디렉터리 제거 | 비면 git이 추적하지 않는다. 다만 pnpm-workspace의 `'apps/*'`를 남기면 미래 앱이 어디로 갈지 모호해지므로 지운다 |

## 5. git mv 초안 (실행하지 않았다)

```sh
# 0) 준비: 작업 트리가 깨끗한지 확인, 기준 수치 기록
git status --porcelain                          # 비어 있어야 함
npx vitest run --reporter=json --outputFile=/tmp/before.json   # 파일·테스트 수
# (선택·추정) 옮길 패키지의 node_modules 삭제: rm -rf apps/*/node_modules packages/{ui,design-tokens,pdf,db}/node_modules

# 1) 디렉터리 이동 (front/·back/ 부모는 git mv가 만들지 않으므로 먼저 만든다)
mkdir -p front back
git mv apps/web  front/web
git mv apps/api  back/api
git mv apps/jobs back/jobs
git mv packages/ui            front/ui
git mv packages/design-tokens front/design-tokens
git mv packages/pdf           front/pdf
git mv packages/db            back/db
rmdir apps 2>/dev/null || true                  # 남은 무시 파일이 있으면 확인 후 삭제

# 2) 경로 수정 (§2의 b·c 항목, 같은 커밋)
#    pnpm-workspace.yaml → vitest.config.mjs → eslint.config.mjs → tooling/eslint/boundaries.mjs(+test)
#    → .prettierignore → .github/workflows/ci.yml → 각 package.json test 스크립트
#    → back/db/test/m2-keys.test.ts:9 → tooling/csp-check/check.test.mjs:8 → 주석·메시지·README·SPECS.md

# 3) 설치·lockfile 재생성
pnpm install                                     # frozen 아님
git diff --stat pnpm-lock.yaml                   # importer 키·link 경로만 바뀌었는지 확인

# 4) 검증
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
npx vitest run --reporter=json --outputFile=/tmp/after.json   # before와 파일·테스트 수 같음
npx eslint --print-config front/web/src/main.tsx | grep -c no-restricted   # 경계 규칙이 실경로에 걸리는지
pnpm tokens:build && pnpm tokens:check && pnpm tokens:check:spec && git status --porcelain   # 생성물 불변
pnpm --filter @bozone/web build && node tooling/csp-check/check.mjs front/web/dist front/web/security-headers.json
pnpm --filter @bozone/api openapi:write && git diff --exit-code back/api/openapi.json   # OpenAPI 불변

# 5) 이력 확인(rename 인식)
git add -A && git status | grep -c renamed       # Master가 커밋 전에 실행
```

- 순서의 이유: 이동과 경로 수정이 한 커밋이어야 중간 상태에서 CI가 깨지지 않는다. lockfile은 경로를 고친 뒤에 생성해야 importers가 새 경로로 나온다.
- `git log --follow`가 이력을 이어 가려면 이동 커밋에서 파일 내용을 크게 바꾸지 않는 편이 좋다. 경로 수정은 한 줄씩이라 문제가 없다(추정).

## Master 답변 (2026-11-20)

- apps/admin과 apps/mobile은 계획서 R10 행에 정한 대로 예약 이름 `front/admin`·`front/mobile`로 둔다.
- R10 범위
  - 기존 경계 규칙은 새 경로에서도 유지한다.
  - **패키지 수준 새 경계도 R10에 포함한다**: front ↛ back, back ↛ front, packages ↛ 앱(H3, REFACTOR_PLAN R10 행).
  - 앱 내부 규칙(A1~A7)과 engine 규칙은 R11b에서 다룬다.
  - "AREA glob이 실제 파일에 1개 이상 매치되는지" 검사는 R10 done_when ②에 넣는다. 위 §핵심 1의 조용한 실패(passWithNoTests, 가상 경로 테스트, CI 0파일 통과)를 막기 위해서다.
  - 이동 전후 테스트 파일 수 대조는 done_when ⑤에 넣는다.
