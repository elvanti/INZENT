# INZENT

보험 설계사를 위한 다중 테넌트 청구 지원 서비스. 웹앱(React PWA)과 API 서버(Fastify), 배치 작업(jobs)으로 이뤄진 pnpm 모노레포다.

| 문서 | 내용 |
|---|---|
| `SPEC.md` | 기능 명세: 역할, 기능별 제공 상태, 청구 상태 흐름, 데이터·보안 모델, 미결 사항 |
| `AGENTS.md` | 코딩 에이전트(와 사람) 작업 규칙: 경계, DB·보안 규칙, 테스트, git 흐름 |
| `back/api/openapi.json` | API 명세(코드에서 생성) |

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
- 보험사 원본 양식 PDF는 저장소에 없다(운영·스테이징은 양식 전용 R2 버킷 `BZ_FORMS_S3_BUCKET`). 로컬에서 원본 양식 위에 청구서를 만들려면 원본 PDF 사본을 `data/claim-forms/_base/`(git 무시)에 두고 `BZ_FORMS_DIR`로 가리킨다. 없으면 자체 서식으로 만든다. 버킷에 올리기: `pnpm --filter @bozone/api forms:upload data/claim-forms/_base`(쓰기 키 필요, `back/api/src/tools/forms-upload.ts` 참고).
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

## 배포

자동 배포는 없다. 운영(`BZ_ENV=production`)은 `compose.yml`에 `compose.production.yml`(SMTP 비밀번호·KMS 키 ARN·자격)을 덧붙여 쓴다.

1. `.env`의 `BZ_WEB_IMAGE`·`BZ_API_IMAGE`·`BZ_JOBS_IMAGE`를 새 릴리스 이미지로 바꾸고 받아 둔다(`docker compose ... pull`). jobs 이미지가 옛 릴리스면 새 마이그레이션이 적용되지 않는다
2. 마이그레이션: `docker compose ... --profile ops run --rm jobs migrate`
3. 기준 데이터가 바뀌었으면 `jobs seed:import`
4. API·웹 컨테이너 교체(`docker compose ... up -d`)

새 API는 그 버전의 마이그레이션이 만든 칼럼·함수를 쓰므로 순서를 바꾸지 않는다.

운영 CLI(`back/jobs`) 명령: `migrate`, `bootstrap`, `seed:import`, `consent:correct`, `audit:verify`, `outbox:dispatch`(`--loop`로 주기 실행). 명령마다 쓰는 DB 역할과 옵션은 `--help`로 본다.

## 검사

```sh
pnpm verify   # lint, format:check, typecheck, test, 토큰·nginx·openapi·codegen 생성물 일치
```

- push 전에 `.githooks/pre-push`가 `pnpm verify`를 돌리고, 실패하면 push를 막는다. 프론트·패키지·설정이 바뀐 push는 웹 빌드와 CSP 검사도 돈다.
- PR과 main push마다 GitHub Actions CI(`.github/workflows/ci.yml`)가 같은 검사, 실제 PostgreSQL 검사, 통합 검사, 이미지 빌드를 돌린다. PR에는 CodeRabbit 리뷰도 붙는다.

## 브랜치

- `main`: 기준 브랜치. 직접 커밋하지 않고 `fix/…`·`feat/…` 브랜치에서 PR로 합친다(병합 커밋).
- `backup/*`: 2026-12-01 정리 전 상태 보존용(`backup/pre-cleanup`에 정리 전 전체 이력과 문서, 옛 기능정의서가 있다). 수정하지 않는다.
