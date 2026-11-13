# packages/shared 작업 규칙

이 폴더에서 작업하는 에이전트는 작업 전에 반드시 아래 규칙과 루트 AGENTS.md §6을 따른다.

- main에 직접 push하지 않는다. 브랜치 → PR → CI 통과 → 병합 순서만 쓴다.
- 브랜치 이름: `feat/TASK-NNN-<요약>`, `fix/`, `docs/`, `chore/`. `probe/<주제>`는 탐색용이며 main에 병합하지 않는다.
- PR의 검증 증거 칸(실행한 명령과 결과, done_when 대조)을 채운다. 비어 있으면 병합하지 않는다.
- 협업자 PR은 osqtr가 승인하고 osqtr만 병합한다. 에이전트는 병합하지 않는다.
- 공유 파일(lockfile, 루트 package.json, packages/*/src/index.ts, SPECS.md, CI 설정)은 고치기 전에 알린다.
- 공개 API·스펙 변경은 PR 설명에 이유를 적고 osqtr 판단을 받는다.
- 이 폴더: export 추가·변경은 공유 파일이다. `pnpm --filter @bozone/shared test` 통과 필수.

원문: 루트 AGENTS.md §6
