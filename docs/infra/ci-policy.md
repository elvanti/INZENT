# CI 정책 (.github/workflows/ci.yml)

- **액션 SHA 고정**: `uses:` 는 태그가 아니라 전체 커밋 SHA로 적고, 뒤에 `# v4.x.y` 버전 주석을 단다. 태그는 이동할 수 있어 공급망 위험이 있다.
- **갱신 절차**: 담당자(작업 에이전트 또는 인프라 담당)가 `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` 로 조회한다. annotated 태그면 `git/tags/<sha>` 로 한 번 더 역참조해 커밋 SHA를 얻는다. SHA와 주석을 함께 바꾸고 `docs/infra/` 작업 기록에 남긴다. 추측으로 SHA를 적지 않는다.
- **permissions 최소화**: 워크플로 최상위는 `permissions: contents: read` 로 둔다. 쓰기 권한이 필요한 잡이 생기면 그 잡에만 부여한다.
- **동시 실행 취소**: `concurrency` 그룹은 워크플로 이름과 ref로 잡고 `cancel-in-progress: true` 로 둔다. 같은 브랜치의 오래된 실행을 취소한다.
- **생성물 검사**: 생성 스크립트 실행 후 `git status --porcelain` 이 비어 있어야 한다. `git diff --exit-code` 는 미추적 생성물을 놓치므로 쓰지 않는다. 비어 있지 않으면 목록과 diff를 출력하고 실패한다.
- **pnpm 버전**: `pnpm/action-setup` 은 `package.json` 의 `packageManager` 를 따른다. 버전을 워크플로에 중복 기재하지 않는다.
- **서비스 컨테이너 이미지 고정**: `services.*.image` 는 태그 뒤에 `@sha256:<digest>` 를 붙여 고정하고 조회일을 주석으로 단다(태그 이동 방지, 액션 SHA 고정과 같은 이유). 조회: Docker Hub 토큰(`auth.docker.io/token?…scope=repository:library/<image>:pull`)으로 `registry-1.docker.io/v2/library/<image>/manifests/<tag>` 를 HEAD 해 `docker-content-digest` 를 읽는다(멀티 아키텍처 index digest).
- **서비스 이미지 digest**: postgres:17·mailpit v1.27.0 은 9항 절차로 index digest 를 고정했다(mailpit: 2026-11-21 조회). 태그를 올릴 때는 digest 도 같은 절차로 다시 조회해 함께 바꾼다.
- **Node 버전 단일 원천**: `.nvmrc`(정확한 버전, 현재 22.23.4)가 원천이다. 모든 잡의 `setup-node` 는 `node-version-file: .nvmrc` 를 쓰고 `node-version` 을 직접 적지 않는다. `front/Dockerfile`·`back/Dockerfile`(있으면)의 `FROM node:<x.y.z>-…` 태그와 루트 `engines.node`(>=) 가 이와 맞는지 `tooling/node-version/check.test.mjs` 가 검사한다. 올릴 때는 `.nvmrc`·Dockerfile 태그를 같은 커밋에서 바꾼다. 로컬에서 그 버전이 없으면 `nvm install` 이 필요하다(pre-push 는 >=22.18 이면 통과).
- **명령 정의 한 곳(D4)**: 검사 명령은 루트 `package.json` 의 `verify*` 스크립트에 둔다. `pnpm verify` = lint·format:check·typecheck·test·`verify:tokens`·`erd:check`·`verify:nginx`·`verify:openapi`·`verify:codegen`. pre-push 는 old-guard·Node 검사 뒤에 `pnpm verify` 를 부른다. CI 는 잡을 나눈 구조를 유지하되 `verify:tokens`·`verify:nginx`·`verify:codegen`·`verify:openapi` 를 그대로 부른다. `vitest run <경로>` 줄은 잡별 분할이라 ci.yml 에 남기고, `tooling/ci-check` 가 필터가 모든 테스트를 덮는지 검사한다.
- **CI에만 두는 검사**: `pnpm audit --prod`(네트워크·레지스트리 의존, 느리고 외부 상태로 흔들림), 서비스 컨테이너 잡(db-postgres·integration), old-guard 의 PR base 분기, 이미지 빌드. pre-push 에 넣으면 오프라인·지연으로 push 가 막히므로 CI 신호로만 본다.
- **생성물 비교 방식**: CI 는 `git status --porcelain`, 로컬(`verify:openapi`·`verify:codegen`, `tooling/verify/generated.mjs`)은 재생성 전후 파일 내용 비교다(커밋 안 한 변경이 있어도 쓸 수 있게). 다르면 새로 만든 파일이 남으므로 그대로 커밋한다.
- **nginx 헤더 일치(D2)**: `verify:nginx` 가 `front/nginx/security-headers.conf` 와 `front/web/security-headers.json` 을 대조한다. verify-front 잡과 `pnpm verify` 에 들어 있다.
- **`{API_ORIGIN}` 치환(D3)**: `tooling/csp-check/api-origin.mjs` 한 곳(`stripApiOrigin`, `API_ORIGIN_PLACEHOLDER`)을 check.mjs·nginx-headers.mjs·`front/web/vite.config.ts` 가 쓴다.
- **캐시**: 잡마다 `actions/setup-node` 의 `cache: pnpm`(pnpm store 캐시)을 쓴다.
- **테스트용 자격 증명**: 통합 잡의 MinIO·mailpit 값은 CI 안에서만 쓰는 고정 더미이며 실제 비밀이 아니다. 실제 비밀은 저장소·로그에 쓰지 않는다.

## 잡 구성

| 잡 | 내용 | 서비스 | 실패 조건 |
|---|---|---|---|
| verify-common | old-guard(fetch-depth 0, before..sha), lint, format:check, typecheck, `vitest run tooling/`(Node 버전 일치 포함), `erd:check`, `pnpm audit --prod --audit-level=high` | 없음 | `.old` 경로 비-rename 변경, 린트·포맷·타입 오류, tooling 테스트 실패, ERD 생성물 불일치, 운영 의존성 high 이상 취약점 |
| verify-front | `vitest run front/`, `verify:tokens`, web build, csp-check(TASK-097), `verify:nginx`, `verify:codegen`, 생성물 일치 | 없음 | front 테스트 실패, 토큰 불일치, 빌드 오류, CSP 위반, 생성물이 커밋본과 다름 |
| verify-back | `vitest run back/ packages/`(DB는 PGlite), api·jobs build, `verify:openapi`(재생성 후 일치) + porcelain | 없음 | back·packages 테스트 실패, tsup 빌드 오류, openapi.json 스냅샷 불일치·미추적 파일 잔존 |
| db-postgres | `back/db` + `back/jobs/test/cli-pg.test.ts` + `back/api/test/idempotency/concurrency-pg.test.ts`(멱등성 I-1~I-5 동시 요청) 직렬 실행. `BZ_PG_URL`(슈퍼유저). cli-pg 가 `bz_migrator`·`bz_jobs` 역할을 스스로 만들므로 준비 단계 없음 | postgres:17(digest 고정) | 실 PG에서만 드러나는 실패(역할 연결, 풀 누수, session_user, jobs CLI 역할 분리) |
| integration | S3 호환 서버 SeaweedFS(step 에서 `docker run`, 버킷 생성 성공까지 대기. MinIO 공개 이미지 배포 중단으로 교체)·mailpit(services 1025·8025). `back/api/test/adapters/object-store`·`mailer` 직렬 | SeaweedFS, mailpit | S3ObjectStore·SmtpMailer 실서버 계약 실패, 서비스 기동 실패(헬스체크 60초 초과) |
| images | docker buildx 로 `back/Dockerfile`(api·jobs)·`front/Dockerfile` 빌드(push 없음, 캐시 `type=gha` mode=max) 후 `tooling/docker/image-smoke.sh`: 크기(back 300MB 이하), 비루트 uid(api·jobs 10001, web 101), `nginx -t`, `jobs --help`, api 를 `--read-only --cap-drop ALL` 로 띄워 argon2 네이티브·pg 로드와 DB 연결 단계(ECONNREFUSED) 확인, `BZ_ENV=production` + 비밀 파일(소유 10001·0400)로 운영 가드·파일 읽기를 지나 같은 단계까지 가는지, web 실응답의 보안 헤더(CSP·nosniff·HSTS)와 캐시(`/` no-cache·`/assets` immutable·`/v1` no-store) (R53) | 없음 | 이미지 빌드 실패, 크기 초과, root 실행, nginx 설정 오류, 런타임 모듈 누락 |

- 이 잡 초록이 TASK-014 착수 전 게이트(db-postgres, TASK-004d·D-025)다. 로컬(PRoot)은 PGlite로만 돈다.
- 스키마 마이그레이션(`back/db/migrations/`)을 바꾸면 `pnpm erd:write`로 `docs/erd/` 생성물을 **같은 커밋에서** 갱신한다(verify-common 의 `erd:check` 가 불일치를 잡는다).
- 서비스 필요 테스트는 env(`BZ_PG_URL`, `BZ_S3_TEST_URL`, `BZ_SMTP_TEST_URL`)가 없으면 skip 되므로 verify-* 잡에서는 건너뛴다.
- `pull_request` 트리거는 유지한다(main 직행이라 평소 PR 없음, 협업자 PR 대비). old-guard 의 base/head sha 식은 PR 에서도 유효하다.
- `branch-name` 잡(PR 전용 probe 브랜치 차단)은 main 일자 운영 전환으로 제거했다.
