#!/usr/bin/env bash
# R53: 빌드한 이미지 점검(CI images 잡). push 하지 않는다. 로컬에서도 같은 순서로 돌릴 수 있다:
#   docker build -f back/Dockerfile --target api  -t bozone-api:ci .
#   docker build -f back/Dockerfile --target jobs -t bozone-jobs:ci .
#   docker build -f back/Dockerfile --target admin-api -t bozone-admin-api:ci .
#   docker build -f front/Dockerfile -t bozone-web:ci .
#   bash tooling/docker/image-smoke.sh bozone-api:ci bozone-jobs:ci bozone-web:ci bozone-admin-api:ci
# 확인: ① 크기(back 300MB 이하) ② 비루트 uid(이미지 설정과 실제 id) ③ nginx -t ④ jobs --help
#       ⑤ api: 읽기 전용·cap_drop ALL 로 띄워 모듈(@node-rs/argon2 네이티브·pg)을 모두 불러온 뒤 DB 연결 단계까지 가는지
#          (CI 에는 앱 역할이 준비된 PG 가 없어 health 200 은 R56 스테이징 실점검에서 본다) + argon2 해시 1회
#       ⑥ api 운영 경로: BZ_ENV=production, 비밀은 /run/secrets 파일(소유 10001·0400, R52-S2)로만 → 가드·파일 읽기를 지나 DB 연결 단계
#          compose 의 `${X:-}` 처럼 빈 문자열 env 도 섞는다(빈 값 = 없음. 스테이징 첫 기동 때 BZ_SMTP_USER='' 로 기동 실패한 결함)
#       ⑦ web 실응답: 보안 헤더(CSP·nosniff·HSTS)와 캐시(index no-cache, /assets immutable, /v1 no-store — api 없이 502)
set -euo pipefail
API=${1:?api 이미지}
JOBS=${2:?jobs 이미지}
WEB=${3:?web 이미지}
ADMIN=${4:?admin-api 이미지}
MAX=$((300 * 1024 * 1024))
fail() { echo "실패: $*" >&2; exit 1; }

echo "── ① 크기"
for img in "$API" "$JOBS" "$WEB" "$ADMIN"; do
  bytes=$(docker image inspect -f '{{.Size}}' "$img")
  echo "$img $((bytes / 1024 / 1024))MB"
done
for img in "$API" "$JOBS" "$ADMIN"; do
  bytes=$(docker image inspect -f '{{.Size}}' "$img")
  [ "$bytes" -le "$MAX" ] || fail "$img 가 300MB 를 넘는다($((bytes / 1024 / 1024))MB)"
done

echo "── ② 비루트 uid"
check_user() { # 이미지 USER 설정과 실제 실행 uid
  local img=$1 want=$2 cfg uid
  cfg=$(docker image inspect -f '{{.Config.User}}' "$img")
  uid=$(docker run --rm --entrypoint id "$img" -u)
  echo "$img USER=$cfg uid=$uid"
  [ "$uid" = "$want" ] || fail "$img uid $uid (기대 $want)"
  [ "$uid" != 0 ] || fail "$img 가 root 로 돈다"
}
check_user "$API" 10001
check_user "$JOBS" 10001
check_user "$ADMIN" 10001
check_user "$WEB" 101

echo "── ③ nginx -t"
docker run --rm --read-only --tmpfs /tmp --cap-drop ALL --entrypoint nginx "$WEB" -t

echo "── ④ jobs --help"
docker run --rm --read-only --cap-drop ALL "$JOBS" --help | head -3

echo "── ⑤ api: argon2 네이티브 로드 + DB 연결 단계"
docker run --rm --read-only --cap-drop ALL --entrypoint node "$API" \
  --input-type=module -e "const { hash } = await import('@node-rs/argon2'); await hash('x'); const pg = await import('pg'); console.log('argon2·pg ok', typeof pg.default.Pool)"
key() { head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '='; }
set +e
out=$(timeout 60 docker run --rm --read-only --cap-drop ALL \
  -e BZ_DB_URL_APP=postgres://bz_app@127.0.0.1:59999/bz \
  -e BZ_JWT_SECRET="$(key)" -e BZ_PEPPER="$(key)" -e BZ_TOTP_KEY="$(key)" \
  -e BZ_WEB_BASE_URL=https://app.example.com -e BZ_ALLOWED_ORIGINS=https://app.example.com \
  "$API" 2>&1)
set -e
echo "$out" | tail -3
echo "$out" | grep -q "ECONNREFUSED" || fail "api 가 DB 연결 단계까지 가지 못했다(모듈 로드·설정 실패)"

echo "── ⑤b admin-api: argon2 네이티브 로드 + DB 연결 단계"
set +e
out=$(timeout 60 docker run --rm --read-only --cap-drop ALL \
  -e BZ_ADMIN_DB_URL=postgres://bz_operator@127.0.0.1:59999/bz \
  -e BZ_ADMIN_JWT_SECRET="$(key)" -e BZ_ADMIN_TOTP_KEY="$(key)" -e BZ_ADMIN_ALLOWED_ORIGIN=https://internal.example.com \
  -e BZ_FORMS_S3_BUCKET= -e BZ_S3_ENDPOINT= \
  "$ADMIN" 2>&1)
set -e
echo "$out" | tail -3
echo "$out" | grep -q "ECONNREFUSED" || fail "admin-api 가 DB 연결 단계까지 가지 못했다(모듈 로드·설정 실패)"
docker run --rm --read-only --cap-drop ALL --entrypoint node "$ADMIN" \
  --input-type=module -e "const { hash } = await import('@node-rs/argon2'); await hash('x'); console.log('argon2 ok')"

echo "── ⑥ api 운영 경로(비밀 파일 0400, uid 10001)"
SEC=$(mktemp -d)
cleanup() { sudo_ rm -rf "$SEC"; docker rm -f bz-smoke-web >/dev/null 2>&1 || true; }
sudo_() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
trap cleanup EXIT
# 순서: 권한은 러너 사용자가 소유한 동안 파일 이름을 직접 적어 바꾸고, 소유자(10001) 변경은 맨 마지막에 한다.
# (전에는 디렉터리를 먼저 10001 로 넘겨 러너가 목록을 못 읽었고, 펼쳐지지 않은 glob '*' 가 chmod 에 그대로 넘어가 실패했다)
SECRET_FILES=(db_url_app db_url_crypto jwt_secret pepper device_code_pepper totp_key smtp_password s3_access_key_id s3_secret_access_key)
printf 'postgres://bz_app:x@127.0.0.1:59999/bz' >"$SEC/db_url_app"
printf 'postgres://bz_crypto:x@127.0.0.1:59999/bz' >"$SEC/db_url_crypto"
for f in jwt_secret pepper device_code_pepper totp_key; do key >"$SEC/$f"; done
printf 'smtp-pw' >"$SEC/smtp_password"
printf 'AKIDSMOKE' >"$SEC/s3_access_key_id"
printf 'smoke-secret' >"$SEC/s3_secret_access_key"
for f in "${SECRET_FILES[@]}"; do
  [ -f "$SEC/$f" ] || fail "비밀 파일을 만들지 못했다: $f"
  chmod 0400 "$SEC/$f"
done
chmod 0500 "$SEC"
sudo_ chown -R 10001:10001 "$SEC" # 컨테이너 uid 10001 이 0400 파일을 읽는다(S2 와 같은 조건)
set +e
out=$(timeout 60 docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges:true \
  -v "$SEC:/run/secrets:ro" \
  -e BZ_ENV=production -e BZ_TRUST_PROXY_CIDRS=172.31.250.10/32 \
  -e BZ_KEK_PROVIDER=aws-kms -e BZ_KMS_KEY_ID=arn:aws:kms:ap-northeast-2:000000000000:key/smoke \
  -e BZ_WEB_BASE_URL=https://app.example.com -e BZ_ALLOWED_ORIGINS=https://app.example.com \
  -e BZ_OBJECT_STORE=s3 -e BZ_S3_BUCKET=bz-smoke \
  -e BZ_MAILER=smtp -e BZ_SMTP_HOST=smtp.example.com -e BZ_SMTP_USER=u -e BZ_MAIL_FROM=no-reply@example.com \
  -e BZ_DB_URL_APP_FILE=/run/secrets/db_url_app -e BZ_DB_URL_CRYPTO_FILE=/run/secrets/db_url_crypto \
  -e BZ_JWT_SECRET_FILE=/run/secrets/jwt_secret -e BZ_PEPPER_FILE=/run/secrets/pepper \
  -e BZ_DEVICE_CODE_PEPPER_FILE=/run/secrets/device_code_pepper -e BZ_TOTP_KEY_FILE=/run/secrets/totp_key \
  -e BZ_SMTP_PASSWORD_FILE=/run/secrets/smtp_password \
  -e BZ_S3_ACCESS_KEY_ID_FILE=/run/secrets/s3_access_key_id -e BZ_S3_SECRET_ACCESS_KEY_FILE=/run/secrets/s3_secret_access_key \
  -e BZ_S3_ENDPOINT= -e BZ_S3_FORCE_PATH_STYLE= -e BZ_SMTP_SECURE= -e BZ_LOG_LEVEL= -e BZ_DEV_PGLITE= -e BZ_DB_URL_MIGRATOR_FILE= \
  "$API" 2>&1)
set -e
echo "$out" | tail -3
echo "$out" | grep -q "설정 오류\|설정 경고" && fail "api 운영 설정이 거부·경고됐다(위 출력)"
echo "$out" | grep -q "ECONNREFUSED" || fail "api 운영 경로가 DB 연결 단계까지 가지 못했다"

echo "── ⑦ web 실응답 헤더·캐시"
docker run -d --name bz-smoke-web --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  -p 127.0.0.1:18080:8080 "$WEB" >/dev/null
for i in $(seq 1 20); do curl -fsS -o /dev/null http://127.0.0.1:18080/nginx-health && break; sleep 1; done
hdr() { curl -sS -o /dev/null -D - "http://127.0.0.1:18080$1" | tr -d '\r'; }
expect_hdr() { # 경로, 기대 상태, 헤더 정규식...
  local path=$1 status=$2 h
  shift 2
  h=$(hdr "$path")
  echo "$h" | head -1 | grep -q " $status" || fail "$path 상태: $(echo "$h" | head -1) (기대 $status)"
  for re in "$@"; do echo "$h" | grep -qi "$re" || fail "$path 헤더 없음: $re"; done
  echo "$path $status ok"
}
SEC_H=('^content-security-policy: default-src' '^x-content-type-options: nosniff' '^strict-transport-security: max-age=')
expect_hdr / 200 "${SEC_H[@]}" '^cache-control: no-cache'
asset=$(docker exec bz-smoke-web sh -c 'ls /usr/share/nginx/html/assets | head -1')
[ -n "$asset" ] || fail "assets 파일이 없다"
expect_hdr "/assets/$asset" 200 "${SEC_H[@]}" '^cache-control: public, max-age=31536000, immutable'
expect_hdr /v1/health 502 "${SEC_H[@]}" '^cache-control: no-store'
# admin-api 경로(접두사 제거 프록시). 컨테이너가 없으니 502, SPA 폴백(200 index.html)이 아니어야 한다
expect_hdr /internal-api/health 502 "${SEC_H[@]}" '^cache-control: no-store'
echo "이미지 점검 통과"
