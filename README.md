# INZENT

보험 설계사를 위한 다중 테넌트 청구 지원 서비스. 웹앱(React PWA)과 API 서버(Fastify), 배치 작업(jobs)으로 이뤄진 pnpm 모노레포다.

## 구조

| 경로 | 내용 |
|---|---|
| `front/web` | 웹앱(React, Vite, PWA) |
| `front/ui` | 공용 UI 컴포넌트 |
| `front/design-tokens` | 디자인 토큰(`tokens.json` → CSS 변수) |
| `front/pdf` | 브라우저 청구서 PDF 생성 |
| `front/nginx` | 운영 nginx 설정·보안 헤더 |
| `back/api` | API 서버(Node.js, TypeScript, Fastify) |
| `back/db` | PostgreSQL 마이그레이션 |
| `back/jobs` | 운영 CLI·주기 작업(마이그레이션 적용, 감사 검증 등) |
| `packages/shared` | 프론트·백이 같이 쓰는 도메인 엔진 |
| `packages/crypto-core` | 브라우저 암호화 |
| `data` | 기준 데이터: 보험사, 청구 양식(PDF), 청구 템플릿, 약관 |
| `infra/compose` | docker compose(web·api·jobs) |
| `tooling` | lint 규칙·검사 스크립트 |

## 요구 사항

- Node.js 22.18 이상(`.nvmrc`: 22.23.4)
- pnpm 11.28.9(`package.json`의 `packageManager`)

## 설치

```sh
pnpm install
```

`pnpm install` 때 `.githooks/pre-push` 훅이 자동으로 설정된다.

## 로컬 실행

API는 PostgreSQL 없이 인메모리 DB(PGlite)로 띄울 수 있다. 비밀 값은 32바이트 임의 값(base64url)이어야 한다.

```sh
# API (기본 포트 8080)
key() { node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"; }
BZ_DEV_PGLITE=1 BZ_DEV_SEED=1 \
BZ_WEB_BASE_URL=http://127.0.0.1:5173 BZ_ALLOWED_ORIGINS=http://127.0.0.1:5173 \
BZ_FORMS_DIR="$PWD/data/claim-forms/_base" \
BZ_JWT_SECRET=$(key) BZ_PEPPER=$(key) BZ_DEVICE_CODE_PEPPER=$(key) BZ_TOTP_KEY=$(key) \
pnpm --filter @bozone/api dev

# 웹 (기본 포트 5173, /v1 요청을 BZ_DEV_API로 프록시. 기본 http://127.0.0.1:8080)
pnpm tokens:build
pnpm dev
```

- `BZ_DEV_SEED=1`이면 `data/`의 청구 양식·템플릿을 게시본으로 넣는다. 인메모리 DB에서만 쓸 수 있다.
- 환경 변수 전체 목록과 검증 규칙: `back/api/src/config.ts`

## 빌드

```sh
pnpm tokens:build
pnpm --filter @bozone/web build    # front/web/dist
pnpm --filter @bozone/api build    # back/api/dist/server.js
pnpm --filter @bozone/jobs build
```

번들된 API(`node dist/server.js`)는 `BZ_MIGRATIONS_DIR`(→ `back/db/migrations`)와 `BZ_DATA_DIR`(→ `data`)를 따로 줘야 한다.

컨테이너 이미지는 `front/Dockerfile`, `back/Dockerfile`로 만들고 `infra/compose/compose.yml`로 띄운다. 필요한 변수 이름은 `infra/compose/.env.example`에 있다.

## 검사

```sh
pnpm verify   # lint, format:check, typecheck, test, 토큰·nginx·openapi·codegen 생성물 일치
```

- push 전에 `.githooks/pre-push`가 `pnpm verify`를 돌리고, 실패하면 push를 막는다. 프론트·패키지·설정이 바뀐 push는 웹 빌드와 CSP 검사도 돈다.
- main에 push하면 GitHub Actions CI(`.github/workflows/ci.yml`)가 같은 검사와 이미지 빌드를 돌린다. 배포는 하지 않는다.

## 브랜치

- `main`: 작업 브랜치. main에 직접 커밋·push한다.
- `backup/*`: 2026-12-01 정리 전 상태 보존용(`backup/pre-cleanup`에 정리 전 전체 이력과 문서가 있다). 수정하지 않는다.
