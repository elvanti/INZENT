# R12o `.old` 표식 적용 + old-guard 검수

- 일자: 2026-11-20 / 검증자: reviewer. 대상: 작업 트리 전체(미커밋). 로컬 커밋 b4dc880·969b5a8은 제외.
- 기준: ARCHITECTURE.md §9, refactor/old-candidates.md §5(10항목), Master 디스패치 중점 1~5.

## 판정: PASS (차단 0, 권고 5, 참고 3)

권고 R1~R3은 old-guard의 우회 경로다. 셋 다 의도적인 회피(3커밋 분할)이거나, 정책상 이미 금지된 동작(병합 커밋, force push)에서만 생긴다. 실수로 `.old`를 고치는 경우는 모두 잡힌다. §9는 넣기·빼기를 Master만 하도록 절차로도 막고 있어서 차단으로 보지 않았다. 다만 old-guard를 유일한 장치로 믿으려면 R1을 먼저 고칠 것을 권한다.

## 실행 결과

| 명령 | 결과 |
|---|---|
| `pnpm lint` / `pnpm typecheck` | exit 0 / exit 0 |
| `pnpm test` | 102 passed, 2 skipped, 104 files. 테스트 1401 passed, 6 skipped, **총 1407**. exit 0 |
| 파일별 수 | old-guard check.test 10(신규), boundaries.test 77(R10 때 67, +10), characterize/sensitive 12(R02b 때 10, +2. 로컬 커밋 969b5a8분). 합계 +22 = 1385 → 1407. coder 설명과 일치 |
| `.old` 사본 대 HEAD 원본(git hash-object) | 193개 중 192개 바이트 동일. 다른 1개는 `.github/pull_request_template.old.md`(사용자 수정분) |
| 임시 저장소 재현(scratchpad, old-guard CLI 직접 실행) | 아래 1번 표 |

## 1. old-guard 판정 규칙과 범위

**판정 규칙: 맞다.**
- `diff-tree -r -z -M --root`로 커밋마다 부모와 비교한다. `.old` 경로(from 또는 to)에 대해 R100만 통과시키고, M·T·R<100·A·D·C는 실패로 본다.
- 루트 커밋은 빈 트리와 비교한다.
- `-z` 파싱이라 공백·한글 경로도 안전하다.
- 테스트 10건이 넣기·빼기 통과, 수정·추가·삭제·R<100 실패, 다중 커밋, CLI 0 sha를 덮는다.

**경로 판정** `(^|/)[^/]*\.old(/|\.[^/]*$|$)`:
- 맞는 것: 디렉터리 `x.old/`, 파일 `x.old.ext`(`a.old.test.ts` 포함), 확장자 없는 `x.old`
- 맞지 않는 것: `bold.ts`, `older/`, `a.olden.md`, `gold/`. 테스트가 고정한다.

**범위:**
- pre-push: `remote_sha..local_sha`. pull --rebase 후 push하므로 remote_sha는 조상이다. 새 브랜치(0 sha)는 `local --not --remotes`로 맞게 처리한다. 다중 ref·다중 커밋 모두 본다.
- node 실행 자체가 실패해도 guard_failed가 1이 되어 push를 막는다(fail-closed).

**우회 재현** (임시 저장소에서 `node tooling/old-guard/check.mjs` 실행):

| 경로 | 결과 | 평가 |
|---|---|---|
| ① `.old`를 R100으로 빼기 → 활성 경로에서 수정 → R100으로 다시 넣기(3커밋) | **통과(exit 0)**. 범위 전체 diff `git diff -M base HEAD`는 `M a/doc.old.md` | 권고 R1 |
| ② 병합 커밋(`--no-ff`) 안에서 `.old` 수정 | **통과**. `diff-tree`는 `-m`/`--cc` 없이 병합 커밋의 변경을 출력하지 않는다 | 권고 R2. 일자 이력 전제가 깨지면 조용히 뚫린다 |
| ③ CI: base가 0 sha이거나 클론에 없는 커밋(force push로 before가 사라짐)이고 origin이 head를 이미 가진 경우 | **"커밋 0개 검사" 통과**. checkout 뒤 `origin/main == head`라 `head --not --remotes`가 비어 있다 | 권고 R3 |
| 대소문자 `x.OLD.md` | `.old`로 보지 않는다 | 문제 아님. 검사 제외 설정(eslint·tsc·vitest·prettier)도 소문자만 제외하므로, `.OLD`는 일관되게 활성 파일로 검사된다. 진짜 표식을 지키는 데는 영향 없음 |
| `.old` 안 심볼릭 링크 추가 | A로 실패 | 맞다. 단 `.old` 안 링크가 가리키는 활성 파일을 고치는 것은 막지 못한다(실익 낮음, 참고) |
| rename과 수정을 같은 커밋에 | R<100으로 실패 | 맞다. 그래서 커밋 분할이 필요하다(아래 "커밋 분할") |

**CI sha 출처:**
- push 이벤트: `github.event.before`, `github.sha`
- PR: `pull_request.base.sha`, `head.sha`
- `fetch-depth: 0`으로 전체 이력을 받으므로 일반 main push에서는 맞다.
- PR의 base.sha는 동기화 시점의 base 끝이라, PR 커밋만 정확히 본다.
- 문제는 ③의 대체 경로뿐이다.

## 2. 검사 제외 패턴

- 패턴 `**/*.old/`(eslint·prettier), `**/*.old/**`, `**/*.old.*`(vitest·tsconfig·eslint), pnpm `!**/*.old`·`!**/*.old/**`:
  - `bold.ts`·`*.older`·`a.olden.md`는 `.old.` 또는 `.old/` 조각이 없어서 잡히지 않는다(glob 대조).
  - prettier의 `*.old.*`는 gitignore 규칙상 모든 깊이에 적용된다.
- **tsconfig exclude로 typecheck 대상이 줄지 않았다.**
  - 패키지 9개마다 `tsc --listFilesOnly`가 나열한 자기 패키지 파일 수를 셌다. 이 수가 include(src·test·설정 파일)에 있는 디스크 `.ts/.tsx` 파일 수 이상이다(front/web 63/63, back/api 68/68, back/db 34/34, packages/shared 161/160 등. 초과분은 import된 비 include 파일).
  - 패키지 tsconfig 중 자기 `exclude`를 지정한 것은 0개라 base 값이 상속된다.
- 경로 판정 규칙이 도구마다 조금 다르다(참고).
  - old-guard·seed는 확장자 없는 파일 `x.old`도 `.old`로 본다.
  - lint·tsc·vitest·prettier glob은 `x.old/`와 `x.old.*`만 뺀다.
  - 확장자 없는 파일은 원래 검사 대상이 아니라 실해는 없다.

## 3. 로더 4곳의 `.old` 필터

| 위치 | 디렉터리 `x.old/` | 파일 `v1.old.json` | 판정 |
|---|---|---|---|
| back/api/src/server.ts devSeed | `!d.name.endsWith('.old')`(라인 디렉터리) | 기존 이름 패턴 `/^v\d+\.json$/`이 거른다 | 맞다 |
| front/web/src/features/claims/templates.ts | `!…/*.old/**` | `!…/**/*.old.*` | 맞다(Vite 배열 glob 부정 패턴) |
| back/jobs/src/seed-import.ts | `isOldPath` | `isOldPath` | 맞다(old-guard와 같은 정규식) |
| tooling/seed-validate/seed-data.test.mjs | 같은 정규식 | 같은 정규식 | 맞다 |

- 활성 템플릿은 빠지지 않는다. 기존 jobs 테스트가 통과하고, 활성 `v1.json`들은 패턴 밖이다.
- **다만 지금 `data/`에는 `.old`가 하나도 없어서, 네 필터 모두 실제 `.old` 입력으로 검증된 적이 없다**(권고 R4).
- 정규식이 세 곳(old-guard, seed-import, seed-validate)과 boundaries의 OLD_IMPORT에 복사돼 있다(참고: 하나로 모으면 좋다).

## 4. `other` 영역의 상대경로 규칙 제외

**R10 경계를 약하게 만들지 않는다.**
- R10의 상대경로 규칙은 "워크스페이스 패키지끼리 상대경로로 서로를 가리키지 않게" 하는 것이다. `other`(tooling·루트 설정)는 패키지가 아니다.
- `tooling → packages` 방향의 소스 읽기(seed-validate)는 패키지 사이의 경계가 아니다.
- front·back·packages 영역에는 상대경로 규칙이 그대로 있다.
- `other`에는 `.old` import 금지가 걸린다. boundaries.test의 "AREA 실파일 ≥1개" 검사가 `other`에도 적용되어 glob이 실제로 맞는다(테스트 통과).

## 커밋 분할 방법

**맞다.**
- 192개는 바이트 동일이라 rename만 담은 커밋이 R100이 된다.
- PR 템플릿은 사용자 수정이 섞여 있다. 한 커밋에 넣으면 R<100이 되어 old-guard가 실패한다(coder가 말한 R088).
- 그러므로 "커밋 1: 활성 경로 `.github/pull_request_template.md`에 수정 반영(M) → 커밋 2: rename(R100)과 나머지"가 규칙과 맞는 유일한 방법이다.
- 커밋 2의 나머지 변경은 `.old` 경로를 건드리지 않는다(diff 대조).
- 주의:
  - 커밋 1은 **사용자가 세션 시작 전부터 작업 트리에 두었던 미커밋 수정**을 커밋하는 것이다. 커밋 전에 사용자 확인이 필요하다(미결).
  - `logs/`는 추적 파일 0개인 빈 디렉터리라(old-candidates.md:109) 삭제해도 잃는 것이 없다.

## 권고

| ID | 심각도 | 파일:줄 | 문제 | 제안 |
|---|---|---|---|---|
| R1 | 권고(높음) | tooling/old-guard/check.mjs `violations` | 커밋 단위로만 보므로 빼기 → 수정 → 넣기(각 R100)로 `.old` 내용을 바꿀 수 있다(재현 ①) | 커밋별 검사에 더해 범위 전체 `git diff -M --name-status base head`도 같은 규칙으로 검사한다. 순 효과가 M이면 실패. 테스트 1건 추가 |
| R2 | 권고 | 같은 곳 `changes` | 병합 커밋의 변경을 보지 않는다(재현 ②). 일자 이력 전제가 깨지면 조용히 통과한다 | 병합 커밋이 범위에 있으면 실패시키거나(정책과 일치), `diff-tree -m --first-parent`로 첫 부모와 비교 |
| R3 | 권고 | `commitsInRange` 대체 경로, ci.yml old-guard 단계 | CI에서 base를 쓸 수 없으면 0개를 검사하고 통과한다(재현 ③: force push로 before 소실, 0 sha) | CI(예: `CI=true` 또는 인자 플래그)에서는 base를 쓸 수 없으면 "범위를 알 수 없음"으로 실패시킨다. pre-push의 0 sha 처리는 그대로 둔다 |
| R4 | 권고 | 로더 4곳 | 실제 `.old` 입력으로 필터를 검증한 테스트가 없다(data/에 `.old` 없음). jobs.test의 `isOldPath` 필터는 지금 아무것도 거르지 않는다 | seed-import에 `claim-templates/x.old/v1.json`·`v1.old.json` 가짜 SeedFile을 넣는 단위 테스트, 그리고 isOldPath 경계 사례 테스트 |
| R5 | 참고 | check.mjs·seed-import.ts·seed-data.test.mjs·boundaries.mjs | 같은 정규식이 4곳에 복사돼 있다 | 하나(예: boundaries.mjs의 OLD_IMPORT 또는 old-guard의 isOldPath)를 import해서 쓴다. jobs는 tooling을 import할 수 없으니 shared contracts에 두는 것도 검토 |

참고:
- `.old` 안 심볼릭 링크의 대상 수정은 못 막는다.
- 도구마다 확장자 없는 `x.old` 판정이 다르다(2번).
- old-candidates §5 표 5번의 정규식 `[^/]+\.old(/|\.|$)`와 실제 구현 `[^/]*\.old(/|\.[^/]*$|$)`이 다르다. 구현 쪽이 더 정확하다(`.old.`가 중간 디렉터리 이름일 때 오탐 없음). 문서를 맞춰 둘 것.

## 미결

- 커밋 1(PR 템플릿)에 들어갈 사용자 수정분을 커밋해도 되는지 사용자 확인.
- R1~R3 처리 시점(오픈 전 / R12o 후속).
