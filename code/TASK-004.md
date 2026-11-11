# TASK-004 구현 메모: 공통 lint·format·tsconfig·vitest·CI + 패키지 경계 lint(E7)

## 결과
done_when 명령 전부 exit 0(실행 출력은 Master 보고 참조). 생성물(tokens.css/ts/json) 바이트 불변.

## 변경 파일
- 루트: `package.json`, `pnpm-lock.yaml`, `tsconfig.base.json`(noUncheckedIndexedAccess), `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `vitest.config.mjs`, `.gitignore`(*.tsbuildinfo, coverage/, *.log)
- `tooling/eslint/boundaries.mjs`(경계 규칙), `tooling/eslint/boundaries.test.mjs`(위반 증명 16건)
- `.github/workflows/ci.yml`: install(frozen) -> lint -> format:check -> typecheck -> test -> tokens:build -> tokens:check -> tokens:check:spec -> `git diff --exit-code`
- `packages/design-tokens`: `test/{tokens,contrast}.test.mjs`, `scripts/contrast.mjs`(신규), `package.json`(typecheck), `tsconfig.json`

## scripts/*.mjs 변경
- `check-contrast.mjs`: luminance/contrast 함수를 `contrast.mjs` 로 옮기고 import(로직 동일, 테스트용 분리).
- `tokens.mjs` 하단 '의미 색 밖 참조 throw' 블록은 TASK-001c 산출물이며 이 TASK에서 손대지 않음.

## 결정
- typescript 6.0.3 정확 고정. TS 7.0.2 는 컴파일러 JS API 가 없어 typescript-eslint 8(peer typescript <6.1.0)이 .ts 를 파싱하지 못한다.
  재검토 조건: typescript-eslint 가 TS 7 을 지원(peer 범위 확장)하는 릴리스가 나오면 TS 7 로 올린다.
- ESLint 10 + typescript-eslint 8 + Prettier 3. pnpm 11.28.9, Node 22 유지.
- 경계 위반 "픽스처"는 파일 대신 `ESLint.lintText` 에 가상 경로를 주는 방식으로 구현했다(아직 apps/* 가 없고, 파일을 두면 lint 대상 제외 설정이 필요 없어짐). 평소 lint 에는 영향 없음.
- 경계 규칙은 패키지 단위 R1·R2·R4·R7 만. R5·R6·R8(앱 내부 폴더 규칙)은 해당 앱 생길 때 추가.

## 한계 / 남은 이슈
- 정적 import/export 만 검사. 상대 경로로 다른 패키지를 직접 가리키는 import 는 못 잡음.
- CI 는 GitHub 에서 실제 실행해 보지 못함(로컬 동일 순서만 검증). pnpm/action-setup 은 packageManager 필드로 버전 결정.
- 루트 `typecheck` 는 `pnpm -r typecheck`: 패키지가 typecheck 스크립트를 가져야 함.
