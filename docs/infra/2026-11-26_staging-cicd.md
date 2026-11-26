# 2026-11-26 스테이징 CI/CD (main CI 초록 → SSH 배포)

사용자 지시(2026-11-26): 코드를 고치면 스테이징 서버에 곧바로 빌드·라이브 테스트되게 CI/CD 를 셋팅. 서버 설정·deploy key·Actions secret 생성까지 승인.
운영 절차는 `infra/runbooks/staging-deploy.md`. 반박 검토 `review/staging-cicd_review.md`(1차 FAIL) 반영본이다.

## 변경 내용

저장소(커밋 전, Master 가 커밋):

- `.github/workflows/deploy-staging.yml` — `workflow_run`(CI, main, push, success, head_branch main) + `workflow_dispatch(sha)`. `environment: staging`, concurrency `deploy-staging`(cancel 안 함), `permissions: {}`, 외부 액션 없음.
- `infra/staging/deploy-gate.sh`, `infra/staging/deploy.sh` — 서버 스크립트 원본.
- `infra/runbooks/staging-deploy.md`.

외부:

- GitHub deploy key `staging-server-read`(read-only).
- GitHub Environment `staging`(배포 브랜치 `main` 만). environment secrets `STAGING_SSH_KEY`, `STAGING_KNOWN_HOSTS`. 저장소 secret 으로 처음 넣었던 같은 이름 2개는 삭제했고, 키는 새로 만들어 교체했다.
- 서버(moses):
  - `~/.ssh/authorized_keys` 의 `gha-deploy-staging` 줄(새 공개키). 기존 1줄은 불변 확인, 백업 `authorized_keys.bak-2026-11-26`.
  - `~/.ssh/bozone_deploy_read`(+.pub), `~/.ssh/config` 의 `Host github-bozone`, `~/.ssh/known_hosts` 의 github.com 키(`gh api meta` 기준).
  - `~/bozone-deploy/`(0700): `bin/`, `src`(umask 077 로 새로 bare clone), `releases/`, `compose.env`, `secrets/`, `current`, `deploy.lock`, `logs/`(옛 로그는 `logs/legacy-srv/`).
  - `compose.env` 는 `/srv/bozone/app/infra/compose/.env` 에서 왔다. `BZ_SECRETS_DIR` 은 `~/bozone-deploy/secrets` 로 바꿨다.
  - `secrets/` 는 `/srv/bozone/secrets` 를 docker(root)로 `cp -a` 한 것이다. `diff -r` 로 내용이 같고 uid·gid·mode 도 같다.
  - 지운 것: 1차로 만든 `/srv/bozone/{src,releases,logs,current,compose.env}`. compose.env 는 이미지 태그와 `BZ_SECRETS_DIR` 을 뺀 나머지 줄이 홈 사본과 sha256 으로 같음을 확인한 뒤 지웠다.
  - 손대지 않은 것: `/srv/bozone/app`(원래 `.env` 포함), `/srv/bozone/secrets`(root 소유).

## 설계와 달라진 점(근거)

- 배포 상태와 스크립트를 `/srv/bozone` 이 아니라 `/home/moses/bozone-deploy` 에 둔다. `/srv/bozone` 은 `root:mowoolabs 2770` 이고 sticky 가 없어 그룹원이 rename 으로 바꿔치기할 수 있다. 1차 `/srv/bozone/src` 는 umask 0002 로 clone 돼 그룹 쓰기 상태였다(C1). 그대로 두면 git config·hook 을 거쳐 moses 권한(docker = root)으로 코드가 실행될 수 있었다.
- deploy.sh 는 시작할 때 `$HOME`·`$R` 가 moses 소유이고 그룹·기타 쓰기가 없는지 확인한다. 옛 `/srv/bozone/app` 롤백 경로는 없앴다. `current` 는 mktemp 로 쓴 뒤 mv 한다.
- `up -d --wait --wait-timeout 120` 뒤에 HTTP health 를 본다. 이미지 정리는 `bozone-{web,api,jobs}` 의 7자리 hex 태그만 `docker image rm` 한다. 게이트는 `LC_ALL=C`.

## 확인 결과

- C1 변조 점검(옛 `/srv/bozone/src`, 지우기 전): config 는 기본값 3개와 remote.origin.url 뿐이었다. hooks 는 `*.sample` 만 있었고 info 는 기본 exclude 뿐, alternates 는 없었다. moses 가 아닌 소유자의 파일은 0개, `git fsck` 는 통과했다. 변조 흔적은 없었다.
- 새 경로에서 `deploy.sh 90d8c0b…`(당시 origin/main) → exit 0, health ok. api·web·mailpit 은 healthy 였다. compose CONFIG FILES 는 `~/bozone-deploy/releases/…` 를 가리키고, api 의 secrets 마운트 출처는 `~/bozone-deploy/secrets` 다.
- 새 키 forced command 시험: `deploy 1234`, `bash -c id`, `deploy <sha>; id` 는 모두 거부됐다(exit 126). `-L` 포워딩은 prohibited 였다. 정상 `deploy <sha>` 는 exit 0 이고, 배포 출력 185줄이 SSH stdout 으로 왔다(Actions 로그에 남는 경로).
- `find /srv/bozone -user moses -perm /022` 결과 0건이다(app 포함).
- 호스트 키: keyscan, 로컬 known_hosts, 서버 `/etc/ssh/ssh_host_ed25519_key.pub` 의 ed25519 지문이 일치한다.
- actionlint 1.7.12 와 shellcheck(style) 모두 오류가 없다. 로컬 개인키는 삭제했다.

미검증: 실제 workflow_run·environment 실행(커밋·push 뒤 확인), 롤백 경로(실패를 유도하는 시험은 하지 않았다).

## 롤백

runbook §8(키 회수)과 그 마지막 문단(옛 수동 방식으로 복귀).

## 남은 위험

runbook §9. 요약: `/srv/bozone` 의 나머지 moses 파일(app·스크립트)은 여전히 바꿔치기될 수 있다(근본 해결은 `sudo chmod +t /srv/bozone`). main push 권한이 있으면 스테이징 컨테이너 안에서 코드를 실행할 수 있다. 협업자를 docker 그룹에 넣으면 사실상 root 가 된다.
