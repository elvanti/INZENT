# bozone

보험 설계사를 위한 다중 테넌트 청구 지원 SaaS. 민감 정보는 브라우저가 암호화한 봉투만 서버가 다룬다(D-024).

## 요구 사항

- Node.js >= 22.18 (`package.json` `engines`)
- pnpm 11.28.9 (`packageManager` 필드, corepack 사용 가능)

## 설치

```sh
pnpm install
```

## 개발 실행

- `pnpm dev` — 웹(`@bozone/web`) 개발 서버. `pnpm preview`는 빌드 미리보기.
- API: `pnpm --filter @bozone/api dev`(`tsx watch src/server.ts`) 또는 `start:dev`(감시 없음). `BZ_DEV_PGLITE=1`이면 로컬 PostgreSQL 없이 인메모리 PGlite로 뜨고, `BZ_DEV_SEED=1`을 더하면 개발 시드가 들어간다(원본 양식 PDF 위 출력까지 보려면 `BZ_FORMS_DIR`에 `data/claim-forms/_base` 절대 경로)(인메모리 PGlite 전용, 운영·실 DB에서는 설정 검증이 거부). 환경변수 전체는 [docs/api/environment.md](docs/api/environment.md).
- 번들 빌드·실행: `pnpm --filter @bozone/api build` 후 `start`.

## 검사 4종

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
```

push 전 훅(`.githooks/pre-push`)이 같은 검사를 돌린다. 그 밖에 `pnpm erd:check`(ERD 최신 여부), `pnpm tokens:check`(디자인 토큰).

## 디렉터리

- `front/` — 클라이언트(`web`, `ui`, `design-tokens`, `pdf`)
- `back/` — 서버(`api`, `jobs`, `db`)
- `packages/` — 공용 라이브러리(`shared` 등)
- `tooling/` — lint 경계·ERD 생성·문서/시드 검증 등 개발 도구
- `data/` — 보험사·청구 양식 시드 데이터
- `plan/` — 결정(`decisions.md`)·TASK·진행·스키마 설계
- `docs/` — API 명세·ERD·인프라 문서

## 문서 지도

- [AGENTS.md](AGENTS.md) — 작업 규칙·기여 규칙(기여 전 필독)
- [ARCHITECTURE.md](ARCHITECTURE.md) — 코드 위치·의존 규약
- [SPECS.md](SPECS.md) — 제품 사양
- [REFACTOR_PLAN.md](REFACTOR_PLAN.md) — 리팩터·로드맵
- [docs/api/README.md](docs/api/README.md) — API 명세
- [docs/erd/](docs/erd/) — DB ERD(자동 생성)
- [plan/decisions.md](plan/decisions.md) — 결정 기록
