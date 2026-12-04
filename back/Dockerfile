# syntax=docker/dockerfile:1
# R50: back 이미지. 빌드 단계 하나에서 api·jobs·admin-api 를 함께 만들고 대상(target)만 진입점이 다르다.
#   docker build -f back/Dockerfile --target api       -t bozone-api       .
#   docker build -f back/Dockerfile --target jobs      -t bozone-jobs      .
#   docker build -f back/Dockerfile --target admin-api -t bozone-admin-api .
# 빌드 컨텍스트 = 저장소 루트(pnpm 워크스페이스·lockfile). 제외 목록은 루트 .dockerignore(env.md·.git·node_modules 등).
#
# 베이스: Debian(glibc) slim. alpine(musl)은 쓰지 않는다: @node-rs/argon2 의 플랫폼 바이너리를 glibc 판으로 받기 위해서다.
#   node:22.23.4-bookworm-slim(2026-11-05 게시, 2주 이상). 멀티 아키텍처 index digest 를 고정한다(amd64·arm64).
#   올릴 때는 태그·digest 를 함께 바꾸고 CI 이미지 빌드(R53)로 확인한다.
# 비밀은 이미지에 넣지 않는다. 실행할 때 BZ_*_FILE(R43, 컨테이너 비밀 마운트)로 준다.
ARG NODE_IMAGE=node:22.23.4-bookworm-slim@sha256:5ec23b7c622b00547753bc6ffd78085dd868a68aeb41c8e0a1418f033e13d96d

# ───────── 빌드 ─────────
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
ENV CI=true
# pnpm 버전은 루트 package.json 의 packageManager(pnpm@11.28.9)를 corepack 이 따른다
RUN corepack enable
COPY . .
# 루트(tsup·typescript 등 공통 도구) + back 앱과 그 워크스페이스 의존만 설치한다(front 의존은 받지 않는다)
RUN pnpm install --frozen-lockfile --filter bozone --filter "@inzent/api..." --filter "@inzent/jobs..." --filter "@inzent/admin-api..."
RUN pnpm --filter @inzent/api build && pnpm --filter @inzent/jobs build && pnpm --filter @inzent/admin-api build
# 런타임 node_modules: tsup 번들이 external(pg·@node-rs/argon2) 말고 모든 의존을 이미 담고 있다(D-046).
# lockfile 버전 그대로 prod 의존을 펼친 뒤(hoisted) external 과 그 의존 폐포만 남긴다(api 67MB → 약 1.5MB).
# PGlite(개발 전용 devDependency)는 prod 설치에 들어오지 않는다.
RUN pnpm --filter @inzent/api deploy --prod --config.node-linker=hoisted /out/api \
 && pnpm --filter @inzent/jobs deploy --prod --config.node-linker=hoisted /out/jobs \
 && pnpm --filter @inzent/admin-api deploy --prod --config.node-linker=hoisted /out/admin-api \
 && node tooling/docker/prune-runtime.mjs /out/api pg @node-rs/argon2 \
 && node tooling/docker/prune-runtime.mjs /out/jobs pg \
 && node tooling/docker/prune-runtime.mjs /out/admin-api pg @node-rs/argon2
# 이미지에 들어갈 배치: /app/{package.json(type: module), dist/, node_modules/}. jobs 는 migrations/·data/ 도 함께
RUN set -eu; for t in api jobs admin-api; do \
      mkdir -p "/app/$t"; cp -R "back/$t/dist" "/app/$t/dist"; mv "/out/$t/node_modules" "/app/$t/node_modules"; \
      printf '{ "type": "module" }\n' > "/app/$t/package.json"; \
    done; \
    cp -R back/db/migrations /app/jobs/migrations; cp -R data /app/jobs/data; \
    # 보험사 원본 양식 PDF 는 이미지에 넣지 않는다(양식 전용 버킷, BZ_FORMS_S3_BUCKET). 개발용 사본이 빌드 문맥에 있어도 뺀다
    rm -rf /app/jobs/data/claim-forms/_base

# ───────── 런타임 공통 ─────────
# 고정 uid 10001 로 실행한다(이미지 파일은 root 소유·읽기 전용). 쓰기 경로가 없어 read_only 컨테이너로 돌릴 수 있다.
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app

# ───────── jobs: 일회성 배포 작업(migrate·bootstrap·seed:import)과 상주 작업(outbox:dispatch --loop) ─────────
# 마이그레이터 URL(BZ_DB_URL_MIGRATOR)은 일회성 작업 컨테이너에만 준다(R44-S1). 상주 컨테이너에는 BZ_DB_URL_JOBS 만.
FROM runtime AS jobs
COPY --from=build --chown=0:0 /app/jobs /app
ENV BZ_MIGRATIONS_DIR=/app/migrations \
    BZ_DATA_DIR=/app/data
USER 10001:10001
ENTRYPOINT ["node", "--enable-source-maps", "dist/cli.js"]
CMD ["--help"]

# ───────── admin-api: 내부 작업자 도구 API(bz_operator). 사용자 API 와 따로 띄운다 ─────────
FROM runtime AS admin-api
COPY --from=build --chown=0:0 /app/admin-api /app
ENV HOST=0.0.0.0 \
    PORT=8081
USER 10001:10001
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8081)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/server.js"]

# ───────── api ─────────
# 마이그레이션은 api 가 하지 않는다(jobs migrate). 개발 PGlite 도 이미지에 없으므로 migrations/·data/ 와
# BZ_MIGRATIONS_DIR·BZ_DATA_DIR 를 두지 않는다(지정하면 디렉터리가 있어야 해서 시작이 거부된다).
# 기본 대상이 되도록 마지막에 둔다.
FROM runtime AS api
COPY --from=build --chown=0:0 /app/api /app
ENV HOST=0.0.0.0 \
    PORT=8080
USER 10001:10001
EXPOSE 8080
# slim 에는 curl 이 없어 node 의 fetch 로 확인한다
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/server.js"]
