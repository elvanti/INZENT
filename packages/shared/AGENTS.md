# packages/shared 작업 규칙

이 폴더에서 작업하는 에이전트는 작업 전에 반드시 아래 규칙과 루트 AGENTS.md §6을 따른다.

- main에 직접 커밋·push한다(브랜치·PR 없음, 일자 이력, 병합 커밋 금지). 루트 AGENTS.md §6.1.
- push 전: lint·format:check·typecheck·test 통과 → `git pull --rebase origin main` → push. `--no-verify`·`--force` 금지, 되돌릴 땐 `git revert`.
- `probe/<주제>` 탐색은 main에 넣지 않는다. 쓸 만하면 `test/poc/`로 옮겨 테스트와 함께 커밋한다.
- 커밋 메시지에 작업 식별자와 실행한 검증(명령과 결과)을 적는다.
- 공유 파일(lockfile, 루트 package.json, packages/*/src/index.ts, SPECS.md, CI 설정)은 고치기 전에 알린다.
- 공개 API·스펙 변경은 커밋 메시지에 이유를 적어 osqtr가 볼 수 있게 한다.
- 구조 기준: 새 코드를 쓰기 전에 루트 `ARCHITECTURE.md` §0 위치표를 확인하고 `tooling/templates/`로 시작한다. `.old` 표식 경로는 참조 전용이다(루트 AGENTS.md §11).
- 이 폴더: export 추가·변경은 공유 파일이다. `pnpm --filter @bozone/shared test` 통과 필수.

원문: 루트 AGENTS.md §6
