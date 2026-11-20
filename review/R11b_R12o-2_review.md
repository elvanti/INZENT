# R11b(앱 내부·engine 경계 lint)·R12o-2(old-guard 보강) 검수

- 일자: 2026-11-21 / 검증자: reviewer. 대상: 미커밋 작업 트리. 두 TASK의 파일이 겹치지 않아 따로 판정한다.
- 기준: REFACTOR_PLAN §5 R11b 행 done_when ①~⑤, ARCHITECTURE §0·§4.2·§6, review/R10_review.md A-R1·A-R2, review/R12o_review.md R1~R3.

## 판정

| TASK | 판정 | 차단 | 권고 |
|---|---|---|---|
| **R11b** | **PASS** | 0 | 2 |
| **R12o-2** | **PASS** | 0 | 1 |

## 실행 결과

| 명령 | 결과 |
|---|---|
| `pnpm lint` / `pnpm typecheck` | exit 0 / exit 0 |
| `pnpm test` | 103 passed, 2 skipped, 105 files. 테스트 1462 passed, 6 skipped, **총 1468**(주장과 일치) |
| 증가 내역 1407 → 1468(+61) | app-rules.test 49(신규), boundaries.test 77 → 84(+7), old-guard check.test 10 → 15(+5). 합계 +61 |
| old-guard 재현(scratchpad 임시 저장소, CLI 직접 실행) | 아래 R12o-2 표 |

## R11b

### a1-public-face 경로 해석(resolve.mjs)

`targetOf`는 상대 지정자만 저장소 루트 기준으로 정규화하고 확장자(.js·.ts·.tsx·.mjs)를 뗀다.

| 경우 | 결과 | 판정 |
|---|---|---|
| index 생략 `../claims` | rest 없음 → 허용 | 맞다 |
| `../claims/index`, `../claims/index.js` | rest = index → 허용 | 맞다 |
| `../claims/`(끝 슬래시) | 정규식에 맞지 않아 보고 안 함 → 허용 | 맞다(index와 같다) |
| 내부 파일·하위 디렉터리 `../claims/model`, `../claims/model/index` | rest ≠ index → 위반 | 맞다. 하위 index로 위장해도 막힌다 |
| 위장 re-export: 다른 단위의 index.ts가 아닌 파일에서 `export * from '../y/internal'` | ExportAll·ExportNamed도 검사 → 위반 | 맞다 |
| 같은 단위 안 import | 허용 | 맞다 |
| 별칭 | 저장소에 tsconfig `paths`·vite `alias`가 없다(확인함). 패키지 지정자는 R10 경계가 따로 본다 | 지금은 누락 없음. 별칭을 도입하면 resolve.mjs를 함께 고쳐야 한다(참고) |
| 동적 `import(\`…${x}\`)` | 문자열이 아니라 건너뛴다 | 한계(참고) |

### r9-db-crypto

- `back/**`에서 sensitive·server.ts·container.ts를 빼고, `crypto` 속성 접근(점 표기, 계산 속성 'crypto', 템플릿 리터럴)과 구조 분해 `{ crypto }`를 모두 막는다. db 계열 객체의 비리터럴 계산 접근도 막는다. 예외는 `globalThis.crypto`다.
- R10 A-R1의 우회 3가지(구조 분해, 별칭, 계산 속성)가 닫혔다. 테스트에 fixture가 있다.
- **오탐 없음:**
  - back은 node:crypto를 이름 import(`import { randomUUID } from 'node:crypto'`)로 쓴다.
  - `auth/crypto.ts`는 모듈 이름일 뿐 속성 접근이 아니다.
  - `db.ts`의 `crypto: (ctx, fn) => …`는 ObjectExpression의 Property라 대상이 아니다(ObjectPattern만 본다).
  - lint 통과이고 허용 목록에 r9 항목이 0개다. 지금 back 코드에 예외가 필요한 곳이 없다.
- 앞으로 db와 무관한 `x.crypto` 속성이 생기면 막힌다. 메시지가 이유를 설명하고 폭넓게 막는 쪽이 의도이므로 허용한다.

### 허용 목록(29개 = a1 22 + a4 1 + a6 6, MAX 29)

- **기존 위반뿐이다.** 이번 diff는 tooling·eslint.config만 바꿨고 목록의 앱 파일은 하나도 바뀌지 않았다. 그러므로 목록의 위반은 정의상 기존 위반이다.
- 목록 밖 위반이 없다는 것은 `pnpm lint` 통과로 확인된다.
- **"고친 파일이 남아 있으면 실패"가 동작한다.** app-rules.test.mjs:185–209가 항목마다 그 규칙만 켠 ESLint로 실제 파일을 lint하고, 위반이 0건이면 실패한다. 파일 존재와 규칙 영역 안인지도 본다.
- 상한 검사(:176–184)는 상한을 넘는 목록으로 실패를 직접 확인한다.
- 한계(참고): 파일 단위 면제라서, 목록에 있는 파일이 같은 규칙을 새로 더 위반해도 잡히지 않는다.

### engine 순수성

- 직접 grep(`Date.now(`, `new Date()`, `Date()`, `fetch(`, localStorage·sessionStorage·indexedDB, `process.`, `window.`, `from 'node:`, `from '@bozone/`)으로 packages/shared/src의 **모든** 하위 디렉터리를 봤다.
- 실제 코드 위반은 **0건**이다. 걸린 3건은 binder/state.ts:25(주석), insurer-portal/portal.ts:59(주석), data.ts:318(URL 문자열)이다.
- audit-chain의 `g.crypto.subtle`은 주입된 객체의 속성이라 전역 I/O가 아니다. consents의 `document.effectiveAt`은 지역 변수다.

### 템플릿 복사본

임시 디렉터리에 실제 경로 구조(`back/api/src/modules/tpl-sample` 등)로 복사·치환한 뒤 루트 eslint.config.mjs로 lint하고, 오류·경고 0건과 파일 목록을 단언한다. A2 위반·허용도 복사본으로 확인한다. done_when ④에 맞고 방식도 타당하다.

### R11b 권고

| ID | 심각도 | 파일 | 문제 | 제안 |
|---|---|---|---|---|
| R11b-R1 | 권고 | tooling/eslint/app-rules.mjs `ENGINES` | A6 대상이 shared 디렉터리 25개 중 9개다. binder·claim-prefill·insurer-portal·silson·schedule 등 순수 규칙 모듈로 보이는 나머지에는 engine 규칙이 걸리지 않는다. 지금 grep으로는 위반 0이라 실해는 없다 | 9개를 고른 기준(R21 이동 대상 목록 등)을 주석으로 남기거나, 대상 밖 디렉터리를 "engine 아님" 목록으로 명시해 새 디렉터리가 조용히 빠지지 않게 한다 |
| R11b-R2 | 권고 | app-rules.test.mjs 템플릿 절 | 복사본을 lint만 한다. ARCHITECTURE §7은 "템플릿 복사본 lint·typecheck 통과 — R11b에서 복사본으로 확인"이라고 적었고, R11a done_when도 lint·typecheck다 | 복사본 typecheck를 추가하거나(임시 디렉터리에 tsconfig 연결), ARCHITECTURE §7·R11a 문구를 "lint만, typecheck는 R30"처럼 실제와 맞춘다 |

## R12o-2

### 재현 (임시 저장소, `node tooling/old-guard/check.mjs <base> HEAD`, CI 비설정)

| 시나리오 | 결과 | 판정 |
|---|---|---|
| (a) 빼기(R100) → 수정 → 넣기(R100), 지난 R1 | **exit 1**, `range M a/doc.old.md` | 막혔다 |
| (b) 정상: 활성 파일 수정 → 다음 커밋에서 R100 표식 | exit 0 | 정상 흐름 통과 |
| (c) 빼기 → 내용 대부분 재작성 → **다른 이름**으로 넣기 | **exit 0**. 범위 diff가 `D a/doc.old.md` + `A a/new.old.md`(유사도 50% 미만이라 rename으로 짝지어지지 않음) | 남은 우회(권고 R12o2-R1) |
| (d) 빼기 → 활성 위치에서 삭제 | exit 0 | §9상 빼기는 허용되고 빼낸 파일은 활성이므로 규칙과 일치(참고) |
| 병합 커밋 | 실패(테스트) | 맞다 |
| CI=true, base 0 sha·없는 커밋 | 실패(테스트, CLI env 지정) | 맞다 |

### 병합 커밋 실패의 오탐 가능성

- main 일자 운영(pull --rebase, 병합 금지)에서는 정상 흐름에 병합이 생기지 않는다.
- 실패가 나는 경우: rebase 없이 `git pull`을 했거나, GitHub의 "Create merge commit"·"Update branch"를 쓴 경우다. 모두 정책 위반이라 막는 것이 맞다.
- 저장소 이력에 옛 병합 커밋 4개가 있지만, 검사 범위는 `before..sha`(CI)나 원격에 없는 커밋(pre-push)뿐이라 걸리지 않는다.

### CI strict와 before

- ci.yml은 `push: branches: [main]`과 `pull_request`에서만 돈다.
- main은 이미 있는 브랜치라 push 이벤트의 `before`는 직전 main 끝이고, `fetch-depth: 0` 클론에 있다.
- `before`가 0이 되는 것은 브랜치 생성 push뿐인데, 트리거가 main만이라 해당하지 않는다.
- force push로 before가 사라지면 strict 실패하는데, 의도된 동작이다.
- PR의 base.sha는 base 브랜치 이력에 있다.
- **전제가 맞다.** old-guard 테스트는 CLI를 부를 때 `CI`를 명시적으로 지정한다(check.test.mjs:168·179). 그래서 GitHub CI(CI=true)에서 비strict 테스트가 깨지지 않는다.

### R12o-2 권고

| ID | 심각도 | 파일 | 문제 | 제안 |
|---|---|---|---|---|
| R12o2-R1 | 권고(낮음) | tooling/old-guard/check.mjs 범위 검사 | 범위 diff에서 `.old` 경로의 D·A를 보지 않는다. 그래서 (c) 빼기 → 대폭 재작성 → 다른 `.old` 이름으로 넣기가 통과한다 | 범위 검사에서 "base에 없던 `.old` 경로가 head에 A로 생김"을 실패로 추가한다(커밋별 R100 넣기의 출처가 base의 `.old`가 아니면 실패). 활성 파일을 새로 만들어 같은 push에서 표식하는 경우만 오탐인데, 실익이 없는 흐름이다 |

## 검증하지 못한 것

- 실제 GitHub Actions에서의 old-guard 실행(로컬 재현과 코드 대조로 판정).
