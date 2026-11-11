# CI 정책 (.github/workflows/ci.yml)

- **액션 SHA 고정**: `uses:` 는 태그가 아니라 전체 커밋 SHA로 적고, 뒤에 `# v4.x.y` 버전 주석을 단다. 태그는 이동할 수 있어 공급망 위험이 있다.
- **갱신 절차**: 담당자(작업 에이전트 또는 인프라 담당)가 `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` 로 조회한다. annotated 태그면 `git/tags/<sha>` 로 한 번 더 역참조해 커밋 SHA를 얻는다. SHA와 주석을 함께 바꾸고 `docs/infra/` 작업 기록에 남긴다. 추측으로 SHA를 적지 않는다.
- **permissions 최소화**: 워크플로 최상위는 `permissions: contents: read` 로 둔다. 쓰기 권한이 필요한 잡이 생기면 그 잡에만 부여한다.
- **동시 실행 취소**: `concurrency` 그룹은 워크플로 이름과 ref로 잡고 `cancel-in-progress: true` 로 둔다. 같은 브랜치의 오래된 실행을 취소한다.
- **생성물 검사**: 생성 스크립트 실행 후 `git status --porcelain` 이 비어 있어야 한다. `git diff --exit-code` 는 미추적 생성물을 놓치므로 쓰지 않는다. 비어 있지 않으면 목록과 diff를 출력하고 실패한다.
- **pnpm 버전**: `pnpm/action-setup` 은 `package.json` 의 `packageManager` 를 따른다. 버전을 워크플로에 중복 기재하지 않는다.
