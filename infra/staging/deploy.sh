#!/usr/bin/env bash
# bozone 스테이징 배포. 사용: deploy.sh <40자 sha>   (runbook: infra/runbooks/staging-deploy.md)
# 순서: fetch → origin/main 조상 확인 → git archive 로 릴리스 펼침 → 이미지 3개 빌드 → 태그 교체
#       → migrate → bootstrap(멱등) → seed:import --publish-drafts --overwrite-published → up -d --wait → health. 실패하면 이전 이미지로 되돌린다.
# 스키마는 전진만 하므로 migrate 이후 실패는 이미지만 롤백한다.
# 종료 코드: 0 성공 / 1 실패(롤백 성공 또는 바뀐 것 없음) / 2 롤백도 실패
set -Eeuo pipefail

# 배포 상태는 전부 moses 홈 아래(0700)에 둔다. /srv/bozone 은 그룹 쓰기 디렉터리라 바꿔치기할 수 있어 쓰지 않는다
ROOT=$HOME/bozone-deploy
SRC=$ROOT/src # bare clone(읽기 전용 deploy key)
RELEASES=$ROOT/releases
ENV_FILE=$ROOT/compose.env # 0600, 릴리스 밖 고정 위치(BZ_SECRETS_DIR=$ROOT/secrets)
CURRENT=$ROOT/current
LOGS=$ROOT/logs
LOCK=$ROOT/deploy.lock
KEEP=5
HEALTH_TIMEOUT=60

sha=${1:-}
if [[ ! $sha =~ ^[0-9a-f]{40}$ ]]; then
  echo "usage: deploy.sh <40-hex sha>" >&2
  exit 1
fi
s7=${sha:0:7}
me=$(id -u)
umask 077

# 홈과 배포 루트가 이 계정 소유이고 그룹·기타 쓰기가 없어야 한다(그 아래 경로는 남이 못 바꾼다)
for d in "$HOME" "$ROOT"; do
  if [[ -L $d || $(stat -c %u "$d") != "$me" || $(($(stat -c %#a "$d") & 022)) != 0 ]]; then
    echo "deploy: $d 소유자·권한이 안전하지 않다" >&2
    exit 1
  fi
done

# 한 번에 하나만(대기 최대 30분)
exec 9>"$LOCK"
if ! flock -w 1800 9; then
  echo "deploy: lock timeout" >&2
  exit 1
fi

mkdir -p "$LOGS" "$RELEASES"
log=$LOGS/deploy-$(date +%Y-%m-%d_%H%M%S)-$s7.log
: >"$log"
umask 022 # 릴리스 파일 모드가 이미지 COPY 로 그대로 들어간다(컨테이너 uid 10001 이 읽어야 한다)
# SSH 가 끊겨도(러너 취소 등) 배포가 중간에 죽지 않게 HUP·PIPE 를 무시하고, tee 는 파일 쓰기를 계속한다
trap '' HUP PIPE
exec > >(tee -a --output-error=warn-nopipe "$log") 2>&1

say() { echo "[$(date +%H:%M:%S)] $*"; }
stage=init

read_env() { grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2-; }

set_images() { # <web> <api> <jobs>
  local tmp
  tmp=$(mktemp "$ROOT/.compose.env.XXXXXX") || return 1 # mktemp 는 0600 으로 만든다
  awk -v w="$1" -v a="$2" -v j="$3" '
    /^BZ_WEB_IMAGE=/ { print "BZ_WEB_IMAGE=" w; next }
    /^BZ_API_IMAGE=/ { print "BZ_API_IMAGE=" a; next }
    /^BZ_JOBS_IMAGE=/ { print "BZ_JOBS_IMAGE=" j; next }
    { print }' "$ENV_FILE" >"$tmp" || { rm -f "$tmp"; return 1; }
  mv -f "$tmp" "$ENV_FILE" || return 1
  [[ $(read_env BZ_WEB_IMAGE) == "$1" && $(read_env BZ_API_IMAGE) == "$2" && $(read_env BZ_JOBS_IMAGE) == "$3" ]]
}

compose() { # <릴리스 디렉터리> <compose 인자...>
  local d=$1
  shift
  docker compose -p bozone --project-directory "$d/infra/compose" \
    -f "$d/infra/compose/compose.yml" -f "$d/infra/compose/compose.staging.yml" \
    --env-file "$ENV_FILE" "$@"
}

wait_health() {
  local port url end
  port=$(read_env BZ_WEB_PORT)
  url="http://127.0.0.1:${port:-8088}/v1/health"
  end=$((SECONDS + HEALTH_TIMEOUT))
  while ((SECONDS < end)); do
    if curl -fsS --max-time 5 "$url" >/dev/null 2>&1; then
      say "health ok ($url)"
      return 0
    fi
    sleep 2
  done
  say "health FAIL (${HEALTH_TIMEOUT}s, $url)"
  return 1
}

prepare() {
  stage=fetch
  [[ -f $ENV_FILE ]] || { say "FAIL: $ENV_FILE 없음"; return 1; }
  git -C "$SRC" fetch --quiet origin +refs/heads/main:refs/remotes/origin/main || return 1
  git -C "$SRC" cat-file -e "$sha^{commit}" 2>/dev/null || { say "FAIL: $sha 커밋 없음"; return 1; }
  git -C "$SRC" merge-base --is-ancestor "$sha" refs/remotes/origin/main || { say "FAIL: $sha 는 origin/main 조상이 아니다"; return 1; }

  stage=release
  rel=$RELEASES/$sha
  if [[ ! -d $rel ]]; then
    local tmp=$RELEASES/.tmp-$sha-$$
    rm -rf "$tmp" && mkdir "$tmp" || return 1
    git -C "$SRC" archive "$sha" | tar -x -C "$tmp" || { rm -rf "$tmp"; return 1; }
    mv "$tmp" "$rel" || return 1
  fi
  touch "$rel" # 정리 순서(최근 사용) 기준

  stage=build
  local labels=(--label "org.opencontainers.image.revision=$sha")
  say "build bozone-web:$s7"
  docker build --progress=plain "${labels[@]}" -f "$rel/front/Dockerfile" -t "bozone-web:$s7" "$rel" || return 1
  say "build bozone-api:$s7"
  docker build --progress=plain "${labels[@]}" -f "$rel/back/Dockerfile" --target api -t "bozone-api:$s7" "$rel" || return 1
  say "build bozone-jobs:$s7"
  docker build --progress=plain "${labels[@]}" -f "$rel/back/Dockerfile" --target jobs -t "bozone-jobs:$s7" "$rel" || return 1
}

apply() {
  stage=tags
  set_images "bozone-web:$s7" "bozone-api:$s7" "bozone-jobs:$s7" || return 1
  stage=migrate
  say "migrate"
  compose "$rel" --profile ops run --rm jobs migrate || return 1
  stage=bootstrap
  say "bootstrap (멱등: ref 행·tenant_kek)"
  compose "$rel" --profile ops run --rm jobs bootstrap || return 1
  stage=seed
  say "seed:import --publish-drafts --overwrite-published"
  compose "$rel" --profile ops run --rm jobs seed:import --publish-drafts --overwrite-published || return 1
  stage=up
  say "up -d"
  compose "$rel" up -d --wait --wait-timeout 120 || return 1
  stage=health
  wait_health || return 1
}

rollback() {
  say "ROLLBACK → $prev_web / $prev_api / $prev_jobs (compose: $prev_dir)"
  set_images "$prev_web" "$prev_api" "$prev_jobs" || return 1
  compose "$prev_dir" up -d --wait --wait-timeout 120 || return 1
  wait_health
}

cleanup() {
  local d t repo
  find "$RELEASES" -mindepth 1 -maxdepth 1 -name '.tmp-*' -mmin +60 -exec rm -rf {} + || true
  # 최근 사용 순 5개만 남긴다(현재 sha 는 항상 남긴다). 이름은 grep 으로 40자 hex 만 고른다
  # shellcheck disable=SC2010
  while read -r d; do
    [[ $d == "$sha" ]] && continue
    say "remove release $d"
    rm -rf "${RELEASES:?}/$d"
  done < <(ls -1t "$RELEASES" | grep -E '^[0-9a-f]{40}$' | tail -n +$((KEEP + 1)))
  # 이미지: bozone-{web,api,jobs} 의 7자리 hex 태그만 대상(다른 태그·다른 이미지는 건드리지 않는다)
  for repo in bozone-web bozone-api bozone-jobs; do
    while read -r t; do
      [[ $t == "$s7" ]] && continue
      docker image rm "$repo:$t" >/dev/null 2>&1 && say "remove image $repo:$t" || true
    done < <(docker image ls "$repo" --format '{{.Tag}}' | grep -E '^[0-9a-f]{7}$' | tail -n +$((KEEP + 1)))
  done
}

say "== deploy $sha start (log: $log)"
prev_web=$(read_env BZ_WEB_IMAGE 2>/dev/null || true)
prev_api=$(read_env BZ_API_IMAGE 2>/dev/null || true)
prev_jobs=$(read_env BZ_JOBS_IMAGE 2>/dev/null || true)
prev_sha=$(cat "$CURRENT" 2>/dev/null || true)
if [[ $prev_sha =~ ^[0-9a-f]{40}$ && -d $RELEASES/$prev_sha ]]; then
  prev_dir=$RELEASES/$prev_sha
fi
say "previous: ${prev_sha:-(none)} images=$prev_web $prev_api $prev_jobs"

if ! prepare; then
  say "== FAIL at $stage (운영 중인 컨테이너는 바뀌지 않았다)"
  exit 1
fi
prev_dir=${prev_dir:-$rel}

if apply; then
  t=$(mktemp "$ROOT/.current.XXXXXX") && echo "$sha" >"$t" && mv -f "$t" "$CURRENT"
  cleanup || say "cleanup 일부 실패(무시)"
  compose "$rel" ps
  say "== OK $sha"
  exit 0
fi

say "== FAIL at $stage"
if [[ -z $prev_web || -z $prev_api || -z $prev_jobs ]]; then
  say "== 이전 이미지 태그를 몰라 롤백할 수 없다"
  exit 2
fi
if rollback; then
  compose "$prev_dir" ps || true
  say "== ROLLED BACK (exit 1)"
  exit 1
fi
say "== ROLLBACK FAILED (exit 2)"
exit 2
