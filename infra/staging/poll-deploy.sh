#!/usr/bin/env bash
# bozone 스테이징 폴링 배포(cron 2분 주기). 사용: poll-deploy.sh   (runbook: infra/runbooks/staging-deploy.md)
# origin/main 머리 sha 가 $ROOT/current 와 다르고 failed-<sha> 표식이 없으면 deploy.sh <sha> 를 실행한다.
# 겹침 방지: poll.lock(비차단). deploy.sh 는 자체 deploy.lock 으로 수동 배포와도 겹치지 않는다.
# 같은 sha 가 실패하면 failed-<sha> 표식을 남겨 다시 시도하지 않는다(새 커밋이 오면 시도, 재시도는 표식 삭제).
set -Eeuo pipefail

ROOT=$HOME/bozone-deploy
SRC=$ROOT/src
LOGS=$ROOT/logs
POLL_LOG=$LOGS/poll.log
MAX_LOG=$((1024 * 1024))
export PATH=/usr/local/bin:/usr/bin:/bin

umask 077
mkdir -p "$LOGS"
if [[ -f $POLL_LOG && $(stat -c %s "$POLL_LOG") -gt $MAX_LOG ]]; then
  mv -f "$POLL_LOG" "$POLL_LOG.1"
fi
exec >>"$POLL_LOG" 2>&1

say() { echo "$(date -Iseconds) $*"; }

exec 8>"$ROOT/poll.lock"
flock -n 8 || { say "skip: 다른 poll 실행 중"; exit 0; }

if ! git -C "$SRC" fetch --quiet origin +refs/heads/main:refs/remotes/origin/main; then
  say "fetch 실패"
  exit 1
fi
head=$(git -C "$SRC" rev-parse refs/remotes/origin/main)
cur=$(cat "$ROOT/current" 2>/dev/null || true)

if [[ $head == "$cur" ]]; then
  [[ ${POLL_VERBOSE:-0} == 1 ]] && say "변경 없음 ${head:0:7}"
  exit 0
fi
if [[ -e $ROOT/failed-$head ]]; then
  [[ ${POLL_VERBOSE:-0} == 1 ]] && say "건너뜀: ${head:0:7} 는 이전에 실패(표식 failed-$head)"
  exit 0
fi

say "배포 시작 ${head:0:7} (current=${cur:0:7})"
rc=0
"$ROOT/bin/deploy.sh" "$head" >/dev/null 2>&1 || rc=$?
dlog=$(find "$LOGS" -maxdepth 1 -name "deploy-*-${head:0:7}.log" -printf '%T@ %f\n' | sort -n | tail -n 1 | cut -d' ' -f2)
if ((rc == 0)); then
  find "$ROOT" -maxdepth 1 -name 'failed-*' -delete
  say "배포 성공 ${head:0:7} (log: ${dlog:-?})"
else
  : >"$ROOT/failed-$head"
  say "배포 실패 ${head:0:7} exit=$rc (log: ${dlog:-?}) → failed 표식, 재시도 안 함"
  exit 1
fi
