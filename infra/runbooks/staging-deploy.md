# 스테이징 자동 배포 (bozone.subpa.kr)

## 0. 현재 구조 (2026-11-30~: 서버 폴링)

GitHub Actions 가 결제 문제로 멈춰, 서버가 직접 main 을 확인해 배포한다. moses crontab(`*/2 * * * * ~/bozone-deploy/bin/poll-deploy.sh # bozone-poll-deploy`)이 2분마다 `git fetch origin main` → 머리 sha 가 `~/bozone-deploy/current` 와 다르면 `deploy.sh <sha>` 를 실행한다. 이 경로는 CI 통과를 확인하지 않는다(push 전 pre-push 검사가 대신한다).

- 겹침: `poll.lock`(비차단)로 poll 끼리, `deploy.lock` 으로 수동 배포와 겹치지 않는다.
- 실패: 같은 sha 가 실패하면 `~/bozone-deploy/failed-<sha>` 표식을 남기고 재시도하지 않는다. 새 커밋이 오면 다시 시도한다. 같은 sha 를 재시도하려면 표식을 지운다.
- 로그: `~/bozone-deploy/logs/poll.log`(1MB 넘으면 `poll.log.1` 로 회전, 변경 없음은 기록 안 함), 배포 상세는 `logs/deploy-*.log`.
- 멈추기: `crontab -e` 에서 `bozone-poll-deploy` 줄 주석. 원래 crontab 백업: `~/bozone-deploy/crontab.bak.20261130`. 서버에 sudo 없이는 systemd lingering 을 켤 수 없어(Linger=no) cron 을 썼다.
- 협업자 확인: 서버 로그는 볼 수 없으니 `curl -fsS https://bozone.subpa.kr/v1/health` 응답이나 웹 화면의 버전 표시가 push 한 sha 와 같은지 본다(health 에 revision/sha 를 싣는 것은 별도 제안, 미구현). push 후 약 2분 + 빌드 시간(수 분)을 기다린다.
- **Actions 경로는 비활성(미사용). 회수 대상(사용자 확인 뒤 §8 절차로): `.github/workflows/deploy-staging.yml`, environment `staging` 의 secret(`STAGING_SSH_KEY`·`STAGING_KNOWN_HOSTS`), authorized_keys 의 `gha-deploy-staging` 줄.**
- 설치본 갱신: `scp infra/staging/{deploy,deploy-gate,poll-deploy}.sh moses@subpa.kr:bozone-deploy/bin/` 후 `chmod 700`. 아래 §1~§5 의 Actions 관련 서술은 이 구조로 대체된다.

(이전 구조) main 에 push → CI(`.github/workflows/ci.yml`) 초록 → `deploy-staging.yml`(environment `staging`)이 서버에 SSH 로 `deploy <sha>` 한 번 → 서버가 소스를 받아 빌드·배포한다.
스크립트 원본은 `infra/staging/`. 서버 설치본은 원본을 그대로 복사한 것이다(고치면 다시 복사한다, §7).

## 1. 구조

| 위치 | 내용 | 권한 |
|---|---|---|
| GitHub Environment `staging` | 배포 브랜치 `main` 만 허용(custom branch policy) | |
| environment secret `STAGING_SSH_KEY` | 배포용 ed25519 개인키(주석 `gha-deploy-staging`) | `staging` 잡만 읽음 |
| environment secret `STAGING_KNOWN_HOSTS` | `subpa.kr` ed25519 호스트 키 한 줄(StrictHostKeyChecking yes) | |
| GitHub deploy key `staging-server-read` | 서버가 저장소를 받는 읽기 전용 키 | read-only |
| `~moses/.ssh/authorized_keys` 의 `gha-deploy-staging` 줄 | `command="/home/moses/bozone-deploy/bin/deploy-gate.sh"`, forwarding·pty·user-rc 금지 | 0600 |
| `~moses/.ssh/bozone_deploy_read`, `~/.ssh/config` 의 `Host github-bozone` | deploy key 개인키와 별칭 | 0600 |
| `/home/moses/bozone-deploy/` (이하 `$R`) | 배포 상태 전부. 홈 0750·`$R` 0700 moses:moses, 협업자가 못 건드린다 | 0700 |
| `$R/bin/{deploy-gate.sh,deploy.sh}` | 게이트(`deploy <40자 hex>` 만 허용)와 배포 스크립트 | 0700 |
| `$R/src` | bare clone(`github-bozone:OSQTR/bozone.git`, umask 077 로 clone) | 0700 |
| `$R/releases/<sha>` | `git archive` 로 펼친 릴리스(최근 5개) | 0700 |
| `$R/compose.env` | compose `--env-file`(이미지 태그·R2 설정·`BZ_SECRETS_DIR=$R/secrets`) | 0600 |
| `$R/secrets/` | compose secrets. `/srv/bozone/secrets` 를 docker 로 소유자·모드째 복사(내용 동일 확인) | dir root 0555, 파일 10001·root 0400 |
| `$R/current`, `$R/deploy.lock`, `$R/logs/` | 마지막 성공 sha, flock, 배포 로그 | 0600/0700 |
| `/srv/bozone/app` | 옛 수동 rsync 본. 배포에 쓰지 않는다. 정리는 Master 가 한다 | |
| `/srv/bozone/secrets` | 옛 secrets(root 소유라 moses 가 못 지운다). 배포에 쓰지 않는다 | |

`/srv/bozone` 을 쓰지 않는 이유: `root:mowoolabs 2770`(sticky 없음)이라 그룹원(협업자 포함)이 항목을 rename 해 바꿔치기할 수 있다. 그 아래 git 저장소·compose 파일·env·secrets 를 moses 가 쓰면 협업자 코드가 moses(docker 그룹 = 사실상 root) 권한으로 돌 수 있다. deploy.sh 는 시작할 때 `$HOME`·`$R` 가 moses 소유이고 그룹·기타 쓰기가 없는지 확인하고, 아니면 멈춘다. 근본 해결은 관리자의 `sudo chmod +t /srv/bozone`.

### deploy.sh 순서

1. 홈·`$R` 권한 확인 → flock(대기 최대 30분) → 로그 시작. 출력은 로그 파일과 SSH(=Actions 로그) 양쪽으로 나간다. SSH 가 끊겨도 배포는 끝까지 간다(HUP·PIPE 무시).
2. `git fetch origin main` → sha 가 커밋인지, `origin/main` 의 조상인지 확인.
3. `releases/<sha>` 에 `git archive` → 이미지 3개 빌드: `bozone-web:<sha7>`(front/Dockerfile), `bozone-api:<sha7>`·`bozone-jobs:<sha7>`(back/Dockerfile `--target api|jobs`).
4. compose.env 의 `BZ_{WEB,API,JOBS}_IMAGE` 교체 → `--profile ops run --rm jobs migrate` → `jobs bootstrap`(멱등, tenant_kek 행) → `jobs seed:import --publish-drafts` → `up -d --wait` → `http://127.0.0.1:8088/v1/health` 최대 60초.
5. 성공: `current` 기록, 릴리스·이미지(`bozone-{web,api,jobs}` 의 7자리 hex 태그만) 최근 5개만 남김.
6. 실패: fetch·빌드 단계면 아무것도 안 바뀐다(exit 1). 태그 교체 이후면 이전 이미지 태그로 되돌리고 이전 릴리스의 compose 파일로 `up -d` 한다. 스키마는 전진만 하므로 migrate 이후 실패도 이미지만 되돌린다.

compose 는 `docker compose -p bozone --project-directory $R/releases/<sha>/infra/compose -f .../compose.yml -f .../compose.staging.yml --env-file $R/compose.env` 로 돈다. 프로젝트 이름 `bozone` 이 같아서 네트워크·컨테이너 이름은 예전과 같다.

종료 코드: `0` 성공 / `1` 실패(롤백 성공 또는 바뀐 것 없음) / `2` 롤백도 실패(사람이 봐야 한다). Actions 잡은 0 이 아니면 빨갛다.

## 2. 수동 배포

```sh
gh workflow run deploy-staging.yml -f sha=$(git rev-parse origin/main)
gh run watch $(gh run list --workflow deploy-staging.yml -L 1 --json databaseId -q '.[0].databaseId')
```

서버에서 직접(moses 계정): `~/bozone-deploy/bin/deploy.sh <40자 sha>`

## 3. 롤백

- 앞 커밋으로 되돌리기: `gh workflow run deploy-staging.yml -f sha=<이전 sha>`. 이전 이미지가 남아 있으면 빌드는 캐시로 끝난다. 이전 코드가 새 스키마와 맞지 않을 수 있으니(스키마는 되돌리지 않는다) 되도록 `git revert` 를 main 에 push 해서 전진 배포한다.
- 서버에서 이미지만 바로 되돌리기(moses):

  ```sh
  R=~/bozone-deploy; D=$R/releases/<되돌릴 sha>
  C="docker compose -p bozone --project-directory $D/infra/compose -f $D/infra/compose/compose.yml -f $D/infra/compose/compose.staging.yml --env-file $R/compose.env"
  # $R/compose.env 의 BZ_*_IMAGE 세 줄을 <sha7> 태그로 고친 뒤
  $C up -d --wait && curl -fsS http://127.0.0.1:8088/v1/health
  ```

- 자동 배포 전체를 멈추기: `gh workflow disable deploy-staging.yml`.

## 4. 로그

- Actions 실행 로그: 서버 출력이 SSH 로 그대로 나온다(`gh run list --workflow deploy-staging.yml`, `gh run view <id> --log`).
- 서버(moses): `~/bozone-deploy/logs/deploy-<날짜_시각>-<sha7>.log`, 마지막 성공 sha 는 `~/bozone-deploy/current`. 옛 `/srv/bozone/logs` 의 로그는 `logs/legacy-srv/` 로 옮겼다.
- 게이트가 거부한 시도: syslog 태그 `bozone-deploy-gate`(`journalctl -t bozone-deploy-gate`).

## 5. 협업자가 배포·로그를 보는 방법

- 배포: main 에 push 하면 CI 통과 뒤 자동으로 나간다. 다시 내보내거나 특정 커밋을 올리려면 `gh workflow run deploy-staging.yml -f sha=<sha>`(저장소 쓰기 권한이면 된다, main 에서 실행).
- 결과·로그: GitHub Actions 의 Deploy staging 실행 로그(서버 로그와 같은 내용). 서버의 로그·상태 파일은 moses 홈 아래라 협업자 계정으로는 볼 수 없다.
- 서비스 확인: https://bozone.subpa.kr, 서버 안에서는 `curl -fsS http://127.0.0.1:8088/v1/health`.
- 협업자 계정은 docker 그룹이 아니므로 서버에서 직접 배포·`docker compose ps` 를 할 수 없다. sudo 없이 서버에서 배포하는 길은 두지 않았다. 협업자를 docker 그룹에 넣으면 사실상 root 가 되어 아래 비밀 보호가 의미를 잃는다.
- 협업자 계정이 읽을 수 없는 것: `~moses/bozone-deploy/` 전부(compose.env·secrets 포함), `/srv/bozone/secrets/*`(0400).

## 6. `STAGING_KNOWN_HOSTS` 확인

secret 값은 GitHub 에서 다시 읽을 수 없으니, 같은 방법으로 만든 값의 지문을 비교하고 다르면 다시 넣는다.

```sh
# 서버 안(콘솔 또는 이미 신뢰하는 SSH 세션)에서 실제 호스트 키 지문
ssh moses@subpa.kr 'ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub'
# 로컬 known_hosts 에 고정된 지문
ssh-keygen -F subpa.kr -l | grep ED25519
# secret 에 넣을 값을 만들고 지문 확인 → 위 두 값과 같아야 한다
ssh-keyscan -t ed25519 subpa.kr 2>/dev/null | grep -v '^#' > /tmp/kh && ssh-keygen -lf /tmp/kh
gh secret set STAGING_KNOWN_HOSTS --env staging --repo OSQTR/bozone < /tmp/kh && rm /tmp/kh
```

Actions 쪽에서 맞지 않으면 SSH 가 `Host key verification failed` 로 실패한다(그 자체가 확인이다). 서버 호스트 키를 바꾸면 이 secret 도 다시 넣는다.

## 7. 스크립트 갱신

`infra/staging/*.sh` 를 고쳐 main 에 커밋한 뒤 moses 로:

```sh
scp infra/staging/deploy.sh infra/staging/deploy-gate.sh moses@subpa.kr:bozone-deploy/bin/
ssh moses@subpa.kr 'chmod 700 ~/bozone-deploy/bin/*.sh'
```

배포가 스스로 스크립트를 갱신하지는 않는다. main 에 push 할 수 있는 사람이 서버 실행 코드를 바꾸지 못하게 일부러 수동으로 둔다.

secrets 를 바꿀 때: `$R/secrets` 는 root 소유라 docker 로 고친다. 예: `docker run --rm --network none -u 0 -v $R/secrets:/d --entrypoint sh bozone-api:<sha7> -c '...'`. 파일은 uid 10001(mailpit_ui_auth 는 root) 0400 으로 맞춘다.

## 8. 배포 키 교체·회수

교체(예: 유출 의심): 새 ed25519 키를 만들고 → authorized_keys 의 `gha-deploy-staging` 줄을 새 공개키로 바꾸고 → `gh secret set STAGING_SSH_KEY --env staging` → 로컬 개인키 삭제.
authorized_keys 줄은 따옴표가 셸을 거치며 빠지기 쉬우니 파일로 만들어 scp 한 뒤 붙인다.

회수(전부 되돌리기):

```sh
# 1) 배포 키: authorized_keys 에서 gha-deploy-staging 줄만 지운다(다른 줄은 그대로)
ssh moses@subpa.kr "sed -i '/ gha-deploy-staging\$/d' ~/.ssh/authorized_keys"
# 2) environment secrets 와 environment
gh secret delete STAGING_SSH_KEY --env staging --repo OSQTR/bozone
gh secret delete STAGING_KNOWN_HOSTS --env staging --repo OSQTR/bozone
gh api -X DELETE repos/OSQTR/bozone/environments/staging
# 3) 읽기 deploy key
gh repo deploy-key list --repo OSQTR/bozone          # staging-server-read 의 ID 확인
gh repo deploy-key delete <ID> --repo OSQTR/bozone
ssh moses@subpa.kr 'rm -f ~/.ssh/bozone_deploy_read ~/.ssh/bozone_deploy_read.pub'   # ~/.ssh/config 의 Host github-bozone 블록도 지운다
# 4) 워크플로: .github/workflows/deploy-staging.yml 삭제 커밋(또는 gh workflow disable)
```

예전 수동 방식으로 돌아가기: `/srv/bozone/app/infra/compose` 에서 `docker compose -f compose.yml -f compose.staging.yml --env-file .env up -d`. 그 `.env` 는 전환 직전 상태 그대로이고 `BZ_SECRETS_DIR=/srv/bozone/secrets`(원본 남아 있음)를 가리킨다. 이미지 태그는 `$R/compose.env` 쪽을 보고 맞춘다.

## 9. 남은 위험

- `/srv/bozone` 그룹 쓰기·sticky 없음: 배포는 더 이상 이 아래를 쓰지 않지만 `app`·`caddy-apply.sh`·`setup.sh` 등 moses 가 실행할 수 있는 파일은 바꿔치기될 수 있다. 실행 전에 확인하거나 관리자가 `sudo chmod +t /srv/bozone` 을 한다.
- main push 권한 = 스테이징에서 임의 코드 실행(컨테이너 안, secrets 마운트 포함). 협업자 push 를 그대로 배포하는 이상 본질적이다.
- `workflow_dispatch` 로 origin/main 의 옛 조상 sha 를 배포하면 새 스키마와 맞지 않아 스테이징이 깨질 수 있다(되돌리면 된다).
- 이미지 태그는 sha 앞 7자리라 접두가 겹치면 덮어쓴다(확률 낮음).

## KEK(SE-21)

- 비밀 파일 `$R/secrets/kek_local_key`: 32바이트 난수 base64url 한 줄(`openssl rand 32 | basenc --base64url`), 소유자 10001, 0400. 잃으면 tenant_kek 로 래핑된 DEK 를 못 푼다 — 백업은 비밀 저장소에.
- `$R/compose.env` 에 `BZ_KEK_PROVIDER=local` 을 둔다(compose 는 병합 전에 보간하므로 필수). compose.staging.yml 이 api 에 `local` 과 `BZ_KEK_LOCAL_KEY_FILE=/run/secrets/kek_local_key` 를 고정한다. jobs(bootstrap 은 키를 쓰지 않는다)·audit-verify 에는 키를 주지 않는다.
- bootstrap 은 멱등이라 deploy.sh 가 매 배포마다 migrate 뒤 실행한다. 수동: `$C --profile ops run --rm jobs bootstrap`.
- 서버의 설치본 `~/bozone-deploy/bin/deploy.sh` 는 Master 가 갱신한다(저장소 변경만으로 바뀌지 않는다).
- 운영(SE-22): `BZ_KEK_PROVIDER=aws-kms`, `BZ_KMS_KEY_ID`, kms 자격 파일. `kek_local_key` 는 두지 않는다.
