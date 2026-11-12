# engine 브랜치(471f3d8) 병합 가능성 검사 (2026-11-12)

## 1. CI 동일 검사 (worktree wt-engine, 실제 실행)
pnpm install --frozen-lockfile 통과 / lint 통과(출력 없음) / format:check 통과 / typecheck 통과(design-tokens, shared) /
test 5파일 134건 통과 / tokens:build, tokens:check(기준 미달 0), tokens:check:spec(불일치 0) 통과 /
생성물 일치 검사: git status --porcelain 출력 없음(깨끗). => CI 전 단계 통과.

## 2. test/poc/claim-wizard
- 루트 lint: eslint.config.mjs globalIgnores에 `test/` 포함 -> 대상 아님. 루트 vitest include는 packages/*/test, tooling/**만 -> PoC 테스트 안 돎. pnpm-workspace는 apps/*, packages/*뿐 -> 워크스페이스 밖. typecheck는 `pnpm -r` -> 제외. 루트 검사에 영향 없음(실행 결과로도 확인).
- 정적 의존성: react19, zod 4.6.7(shared와 동일 고정), vite8, vitest ^5.1.0, typescript ^6.0.3(루트는 6.0.3 정확 고정, 범위만 다름). 충돌 없음. 자체 vite.config.mjs/tsconfig(루트 tsconfig.base 상속, @bozone/shared를 소스 alias). 자체 eslint 설정 없음.
- 미검증: npm install/vite build/PoC 테스트(지시상 실행 금지).

## 3. 규칙 점검
- npm package-lock.json(2347줄) 커밋: 루트는 pnpm 단일 규칙이나 PoC는 "워크스페이스 무관 독립 프로젝트"로 선언. 규칙 위반이라기보다 예외. 다만 정책 문서에 예외 근거가 없음(ci-policy.md에 claim-wizard/npm 언급 없음 — grep 결과 없음). 도입 시 dependabot/공급망 점검 범위 밖이 됨.
- 경계 lint R1~R9: lint 통과. shared의 새 import는 zod, ../codes.js뿐 -> R2 위반 없음. PoC는 lint 제외라 R는 미적용(PoC가 shared를 상대/alias로 직접 import하는 것은 R7 취지와 무관, 앱이 아님).
- JSON import: packages/shared/test/templates.test.ts가 ../../../data/claim-templates/*.json을 `with {type:'json'}`로 import -> typecheck에 resolveJsonModule 필요. src(런타임)는 JSON import 없음. 범위 최소(tsconfig 한 줄). 단 shared 테스트가 data/ 경로(패키지 밖)에 결합.
- shared 런타임 의존성: package.json 변경 없음, zod 4.6.7 기존 의존성 그대로. 추가 없음.
- 개인정보: 주민번호 형태 `900815-1234567` 등 5건(customers.ts, 테스트), 전화 010-2345-6789 등은 명백한 지어낸 값(customers.ts 헤더에 "모두 지어낸 값" 명시, 뒷자리 1234567/2345678 순차 패턴, 생년월일 유효하지 않은 것도 있음). 실명 형태 '김보존','이서연'은 가상. 실제 개인정보로 보이는 것 없음. rrn.ts는 형식 판정·마스킹 로직뿐 데이터 없음. 
- insurers.sample.json(564줄): 보험사 팩스(0505-161-1114 등)·콜센터(1588-5114 등)는 실제 법인 번호로 보임(개인정보 아님). 정확성은 출처 미확인 — "sample"이나 실제 번호면 오발송 위험(PoC는 simulatedFax라 실제 발송 없음). 병합 전 출처 확인 또는 더미화 권장.
- 중복: data/claim-templates(4종)와 test/poc/claim-wizard/templates(5종: dental 추가)가 내용이 서로 다름(diff 확인) -> 원천 2벌, 불일치 위험. PoC의 vite alias로 shared 소스를 쓰는 점은 양호.
- PoC .gitignore가 node_modules/dist/out 제외. env 유출 없음(.env 커밋 없음 정황, 전수 미검증).

## 4. 병합 단위 제안
(a) 엔진(packages/shared/src/templates, test, index.ts export, tsconfig, data/claim-templates): **병합 가능**. CI 전부 통과, 의존성·경계 문제 없음. 조건: AGENTS.md §8상 reviewer 독립 판정(code-reviewer)·architect 확인 필요(공개 export가 shared 진입점에 추가됨, 템플릿 원천 위치 data/ 결정 D-NNN 여부). 되돌림 커밋 0d6ec6d가 있으므로 revert 이력 충돌을 피하려면 engine의 merge 커밋(471f3d8)을 그대로 병합하거나 revert-of-revert 방식 확인 필요(merge-tree 충돌 없음은 Master 확인).
(b) claim-wizard PoC: **보류 권장(차선: 분리 병합)**. 근거: 독립 npm 프로젝트+lockfile이 pnpm 단일 규칙·CI 밖(무검증)에서 10k줄 중 대부분을 차지, dental 템플릿 및 templates 이중 원천, 보험사 번호 출처 불명. 병합한다면 (a) 이후 별도 커밋으로, README에 "CI 비대상 PoC" 명시하고 package-lock 예외를 decisions에 기록.
