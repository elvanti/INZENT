# 협업 규칙 장치 (2026-11-13)

변경: `.githooks/pre-push`(신규, 실행권한), `package.json`(prepare 스크립트 1줄), `.github/pull_request_template.md`(신규), `.github/workflows/ci.yml`(web build 단계 + `branch-name` job), 주 작업 폴더 3곳의 `CLAUDE.md`·`AGENTS.md`(각 13줄).

결정
- 훅: remote_ref가 `refs/heads/main`이면 exit 1. 로컬 sha가 전부 0(삭제)이면 검사 생략. `PREPUSH_DRY_RUN=1`이면 검사 명령을 echo만 한다. `--no-verify` 우회는 막을 수 없다(주석).
- CI: `branch-name` job은 pull_request에서만 돌고 `github.head_ref`를 env(HEAD_REF)로 받아 case로 검사한다. 새 외부 action 없음.
- 두 안내 파일은 같은 본문이며 import 줄(CLAUDE.md)과 "원문" 문장(AGENTS.md)만 다르다.

남은 이슈
- 이미 클론한 저장소는 `pnpm install`을 다시 돌려야 prepare가 hooksPath를 설정한다(이번엔 git config 금지라 설정 안 함).
- CI yml 파싱은 python yaml 모듈이 없어 미검증(prettier 통과만 확인).
- main 보호 자체는 GitHub 브랜치 보호 설정이 필요하다(훅은 우회 가능).
