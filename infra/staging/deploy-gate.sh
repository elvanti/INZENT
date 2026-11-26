#!/usr/bin/env bash
# bozone 스테이징 배포 게이트(authorized_keys forced command).
# GitHub Actions 배포 키는 이 스크립트만 실행할 수 있다. 허용 형식은 "deploy <40자 소문자 hex sha>" 하나뿐이다.
# 설치 위치: /home/moses/bozone-deploy/bin/deploy-gate.sh (runbook: infra/runbooks/staging-deploy.md)
set -euo pipefail
export LC_ALL=C # 정규식 범위 해석을 locale 과 무관하게

cmd=${SSH_ORIGINAL_COMMAND:-}
if [[ $cmd =~ ^deploy\ ([0-9a-f]{40})$ ]]; then
  exec "$(dirname "$0")/deploy.sh" "${BASH_REMATCH[1]}"
fi

# 받은 명령 원문은 남기지 않는다(임의 입력을 로그에 쓰지 않는다)
logger -t bozone-deploy-gate "rejected command from ${SSH_CLIENT%% *}" 2>/dev/null || true
echo "deploy-gate: rejected (allowed: deploy <40-hex sha>)" >&2
exit 126
