# syntax=docker/dockerfile:1
# R51: 웹(@bozone/web) 정적 빌드 + 비루트 nginx. 빌드 컨텍스트 = 저장소 루트(pnpm 워크스페이스·lockfile 이 루트에 있다).
#   docker build -f front/Dockerfile -t bozone-web .
# 제외 목록은 루트 .dockerignore(R50)를 쓴다. 이 빌드에는 front/·packages/·tooling/csp-check/·루트 package.json·pnpm-lock.yaml·
# pnpm-workspace.yaml 이 필요하다(back/ 은 쓰지 않는다).
# 베이스 태그는 정확한 버전으로 고정(2주 이상 지난 태그). 올릴 때는 CI 이미지 빌드(R53)로 확인한다.

# ───────── 빌드 ─────────
FROM node:22.23.4-alpine3.24 AS build
WORKDIR /repo
# pnpm 버전은 루트 package.json 의 packageManager(pnpm@11.28.9)를 corepack 이 따른다
RUN corepack enable
COPY . .
# 루트(typescript 등 공통 도구) + 웹과 그 워크스페이스 의존만 설치한다(api 의 네이티브 의존 argon2 등은 받지 않는다)
RUN pnpm install --frozen-lockfile --filter bozone --filter "@bozone/web..."
RUN pnpm tokens:build && pnpm --filter @bozone/web build
# 이미지에 들어갈 산출물과 nginx 헤더 조각을 여기서 다시 검사한다(CI 와 같은 검사, 어긋나면 빌드 실패)
RUN node tooling/csp-check/check.mjs front/web/dist front/web/security-headers.json \
 && node tooling/csp-check/nginx-headers.mjs --check front/nginx/security-headers.conf front/web/security-headers.json

# ───────── 런타임 ─────────
# nginx 안정판(짝수) 비루트 이미지: uid 101 로 실행, 8080 수신
FROM nginxinc/nginx-unprivileged:1.30.6-alpine3.24
COPY --chown=root:root front/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --chown=root:root front/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build --chown=root:root /repo/front/web/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/nginx-health || exit 1
