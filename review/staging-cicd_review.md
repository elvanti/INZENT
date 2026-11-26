# 스테이징 CI/CD 반박 검토 (2026-11-26)

대상(커밋 전): `.github/workflows/deploy-staging.yml`, `infra/staging/{deploy.sh,deploy-gate.sh}`, `infra/runbooks/staging-deploy.md`, `docs/infra/2026-11-26_staging-cicd.md`, 서버 설치본.
방법: 정적 읽기와 서버 읽기 전용 점검(`stat`, `find`, `grep`, `sha256sum`). 서버 상태는 바꾸지 않았다. 비밀 값은 출력하지 않았다.
설치본 일치: 서버 `~/bozone-deploy/bin/*.sh` 의 sha256 이 저장소 원본과 같다(확인).

## 판정: FAIL

치명 1건(C1)을 고치면 조건부 PASS로 본다. H1·H2는 커밋 전에 고치거나 사용자 수용 결정을 받아야 한다.

## 치명

### C1. `/srv/bozone/src` bare clone 이 mowoolabs 그룹 쓰기 상태다. 협업자가 moses 권한으로 코드를 실행할 수 있고, docker 그룹이라 사실상 root가 된다
- 서버 확인: `src` 는 `drwxrwsr-x moses:mowoolabs`, `src/config` 는 `-rw-rw-r--`이고 `hooks/`·`refs/`·`objects/`·`packed-refs` 도 g+w 다. 처음 clone 할 때 moses 의 umask 가 `0002` 였다. mowoolabs 에는 `nveoloen` 이 들어 있다.
- 공격 경로: 협업자가 `src/config` 에 `core.sshCommand=<명령>`(또는 `core.fsmonitor`, `hooks/reference-transaction`)을 써 둔다. 다음 배포 때 `deploy.sh:101` `git -C "$SRC" fetch` 가 그 명령을 moses 권한으로 실행한다. moses 는 docker 그룹이라 호스트 root 와 같고, `compose.env`·secrets 도 읽을 수 있다. 그룹 쓰기가 되는 `objects/` 에 loose object 를 심어 `git archive` 결과를 바꾸는 공격도 이론상 가능하다.
- `owned()`(deploy.sh:50)는 최상위 디렉터리의 소유자만 보므로 이 경로를 막지 못한다. 문서(docs §49)도 rename 위험만 적었고 이 경로는 빠져 있다.
- 개선: (권장) bare clone 을 `/home/moses/bozone-deploy/src` 로 옮긴다. 홈은 0750이고 그룹원이 건드릴 수 없다. 최소한 `chmod -R g-w,o-w /srv/bozone/src` 와 `chgrp -R moses` 를 하고, deploy.sh 가 fetch 전에 `find "$SRC" -perm /022 -o ! -user "$me"` 결과가 비어 있는지 확인하게 한다. 이미 변조됐을 수 있으므로 `git -C src config --list`·`hooks/` 를 사람이 확인하거나 아예 새로 clone 한다.

## 높음

### H1. `/srv/bozone`(root:mowoolabs 2770, sticky 없음) 항목의 rename 바꿔치기(TOCTOU)
- `owned()` 는 사용 시점이 아니라 시작할 때 한 번만 확인한다. 빌드가 몇 분 걸리므로 틈이 넓다. 그 사이 협업자가 다음을 바꿔칠 수 있다.
  - `releases`(moses 소유지만 부모 디렉터리에 그룹 쓰기가 있다): 통째로 rename 하고 같은 이름의 디렉터리를 만들면 `compose "$rel"`(deploy.sh:131·137)이 공격자의 `compose.yml`(privileged, `/:/host` 마운트)을 읽는다. root 획득이다.
  - `compose.env`: 바꿔치면 `BZ_*_IMAGE` 를 공개 레지스트리의 임의 이미지로 바꿀 수 있다. 그 이미지가 secrets 마운트와 함께 실행되므로 비밀이 탈취된다.
  - `current` 를 바꾸거나 지우면 `prev_dir=$LEGACY_DIR`(deploy.sh:175)로 떨어진다. 이어서 `app/` 를 바꿔치면 롤백 때 공격자의 compose 가 실행된다.
  - `current.tmp`(deploy.sh:187)는 이름을 예측할 수 있다. 심볼릭 링크를 미리 만들어 두면 moses 파일(예: `~/.ssh/authorized_keys`)이 덮어써진다. 디렉터리가 world-writable 이 아니라서 `fs.protected_symlinks=1` 이 적용되지 않는다.
- 문서도 이 틈이 남는다고 인정한다. 다만 C1과 합치면 실제로 쓸 수 있는 권한 상승 경로가 된다.
- 개선: 배포 상태 전부(src·releases·current·compose.env·logs)를 moses 소유이고 그룹 쓰기가 없는 디렉터리로 옮긴다(예: `/srv/bozone/deploy` 0750 moses:mowoolabs, 또는 홈 아래). 이렇게 하면 부모 디렉터리 경로 전체를 검증할 수 있다. 차선은 관리자 `chmod +t /srv/bozone` 이다. 그래도 `current.tmp` 는 `mktemp` 로 바꾼다. `LEGACY_DIR` 롤백 경로는 첫 배포가 끝났으면 없앤다(현재 `current` 는 유효하다).

### H2. 배포 SSH 키가 저장소 secret 이라 쓰기 권한자 누구나 읽을 수 있다
- 쓰기 권한이 있는 사람은 아무 브랜치에 workflow 를 push 해서 `secrets.STAGING_SSH_KEY` 를 빼낼 수 있다. `workflow_dispatch` 도 아무 ref 에서 실행할 수 있다. forced command 덕분에 영향은 "origin/main 조상 아무거나 재배포"로 줄어든다. 하지만 스키마가 전진만 하므로 옛 sha 배포는 스테이징을 깨뜨릴 수 있고, 반복 배포로 서비스를 멈출 수도 있다.
- 개선: GitHub Environment `staging` 을 만들어 Deployment branches 를 `main` 으로 제한하고 secrets 를 environment 로 옮긴다. job 에 `environment: staging` 을 단다. 필요하면 required reviewer 도 둔다.

## 중간·낮음
- M1 (deploy-staging.yml:26-30): `branches: [main]` 필터에만 기대고 있다. 방어를 한 겹 더하려면 `github.event.workflow_run.head_branch == 'main'` 을 `if` 에 추가한다. fork 는 `head_repository` 검사와 `event == 'push'` 검사로 이미 막힌다.
- L1 (deploy-gate.sh:8): sshd 가 `AcceptEnv LANG LC_*` 를 허용한다. 따라서 클라이언트가 locale 을 바꿔 `[0-9a-f]` 범위 해석에 영향을 줄 수 있다. 실제 위험은 없다. 인자를 argv 로 `exec` 하고, deploy.sh:22 가 다시 검증하며, 키도 필요하다. 원하면 게이트 첫 줄에 `export LC_ALL=C` 를 넣는다.
- L2: 서버 `~/bozone-deploy/bin` 이 0775 다(runbook 표기는 0700). 부모가 0700이고 moses 그룹 구성원이 moses 하나뿐이라 영향은 없다. 표기와 맞춘다.
- L3 (deploy.sh:26): 이미지 태그가 7자리라 sha 접두가 겹치면 태그를 덮어쓴다. 확률은 낮다. 12자리로 늘리기를 권한다.
- L4: 로그는 mowoolabs 그룹이 읽을 수 있고 Actions 로그에도 나온다. 현재 로그 3개에서 DB URL·password·키 패턴은 0건이었다(확인). 다만 migrate·seed 출력이 앞으로 비밀을 찍지 않는다는 보장은 앱 쪽 책임이다.

## 확인된 양호 항목
- 게이트: `^deploy\ ([0-9a-f]{40})$` 를 bash ERE 로 검사한다. `$` 가 문자열 끝이라 개행이나 `;`·공백을 덧붙인 입력은 거부된다. 인자는 argv 로 `exec` 하고 셸에 보간하지 않는다. 거부 로그에 원문을 남기지 않는다. authorized_keys 줄은 `command=`, `no-port/agent/X11-forwarding`, `no-pty`, `no-user-rc` 이고 `PermitUserEnvironment` 는 기본값(no)이라 `BZ_ROOT` 등을 덮어쓸 수 없다.
- workflow: `uses:` 액션이 없어 고정할 대상이 없다. `permissions: {}`. sha 는 `env` 로 넘기고 정규식으로 검증한다. `StrictHostKeyChecking=yes` 와 전용 `UserKnownHostsFile`, 임시 디렉터리 0600 과 trap 삭제를 쓴다. `STAGING_KNOWN_HOSTS` 의 내용은 읽을 수 없어 미검증이다. 서버 `ssh-keyscan` 지문과 맞는지 Master 가 한 번 대조한다.
- deploy.sh: `set -Eeuo pipefail`, 홈의 flock(30분), 함수마다 `|| return 1`(`if` 문맥이라 errexit 가 꺼지는 것을 보완), compose.env 를 mktemp(0600) 후 원자적 mv 와 재검증, 실패 단계별 롤백(태그 교체 이전 실패는 무변경), 롤백 실패는 exit 2, 정리는 `bozone-{web,api,jobs}` 의 7자리 hex 태그만 대상(현재 태그 제외, 사용 중 이미지는 rm 실패로 남는다). 릴리스 정리는 40자 hex 이름만 대상이다.
- 협업자 직접 실행: docker 그룹이 아니고 moses 홈에 접근할 수 없다(0750). sudo 에는 비밀번호가 필요하다. C1·H1을 빼면 직접 올라갈 경로는 찾지 못했다.

---

## 재검토 (2026-11-26, 수정 후)

### 판정: PASS

확인 방법은 정적 읽기, 서버 읽기 전용 점검, `gh api`/`gh secret list`(이름만)다. 서버 설치본 `~/bozone-deploy/bin/*.sh` 의 sha256 은 저장소 원본과 같다(gate `ac80…`, deploy `2692…`).

| 항목 | 결과 | 근거 |
|---|---|---|
| C1 src 그룹 쓰기 | 해결 | `~/bozone-deploy/src` 0700 moses. `find $R ( -perm /022 -o ! -user moses )` 로 찾은 항목은 root 소유 `secrets/`(0555, 원본과 같은 소유·모드로 복사)뿐이다. config 키는 기본값과 `remote.origin.url` 뿐이고 sample 이 아닌 hook 은 0개다. |
| H1 /srv/bozone 바꿔치기 | 해결(배포 경로 한정) | deploy.sh 가 `/srv/bozone` 을 더 이상 참조하지 않는다. `LEGACY_DIR` 롤백 경로를 없앴다. 시작할 때 `$HOME`·`$ROOT` 가 소유자 moses 이고 그룹·기타 쓰기가 없는지 검사한다(홈 0750, $R 0700). `current` 는 mktemp 로 쓴 뒤 mv 한다. `BZ_SECRETS_DIR` 은 `$R/secrets` 를 가리킨다. 컨테이너 web·api 가 healthy 이고 `/v1/health` 응답은 200이다. |
| H2 secret 범위 | 해결 | 저장소 secret 은 0개다. environment `staging` 에 `STAGING_SSH_KEY`·`STAGING_KNOWN_HOSTS` 가 있다. deployment branch policy 는 custom 이고 `main`(branch) 하나만 허용한다. workflow 에 `environment: staging` 이 있다. authorized_keys 에는 `gha-deploy-staging` 줄이 1개(새 키)이고 forced command 와 제한 옵션이 그대로 있다. |
| M1 head_branch | 해결 | `if` 에 `head_branch == 'main'` 을 추가했다. |
| L1 locale | 해결 | gate 에 `export LC_ALL=C` 를 넣었다. |

### 남은 사항(차단 아님)
- `/srv/bozone` 은 여전히 2770이고 sticky 가 없다. `app`·`caddy-apply.sh`·`setup.sh` 처럼 moses 가 손으로 실행하는 파일은 바꿔치기될 수 있다. runbook §9 와 docs 에 적혀 있다. 근본 해결은 관리자의 `sudo chmod +t /srv/bozone` 이다(사용자 결정 필요).
- main 에서 `workflow_dispatch` 를 쓰면 쓰기 권한자 누구나 main 의 조상 커밋을 배포할 수 있다. 이것은 설계 의도이며, 스키마가 전진만 하므로 옛 sha 를 배포하면 스테이징이 깨질 수 있다. 필요하면 environment 에 required reviewer 를 둔다.
- 서버 로그가 `$R/logs`(0700)로 옮겨져 협업자는 서버에서 로그를 읽을 수 없다. Actions 로그로 본다. runbook §5 와 맞는지 한 번 확인할 것(§76 은 "읽을 수 없음"으로 맞게 적혀 있다).
- L3(7자리 태그), `STAGING_KNOWN_HOSTS` 내용 대조(미검증)는 이전 그대로다.
