# R14 CI 잡 분리·통합 서비스 연결 검수

- 일자: 2026-11-21 / 검증자: reviewer.
- 대상(미커밋): `.github/workflows/ci.yml`, `docs/infra/ci-policy.md`, `tooling/eslint/boundaries.test.mjs`, `package.json`(engines), `.githooks/pre-push`.
  - `.nvmrc`는 이번 변경에 없다(내용 `22`, TASK-001 이후 그대로).
  - back/api·back/jobs 변경(M1·R43)은 제외했다.
- 기준: plan/tasks.md R14 행, P4 후속 요건, `git show HEAD:.github/workflows/ci.yml`.

## 판정: PASS (차단 0, 권고 4, 참고 3)

## 실행 결과

| 명령 | 결과 |
|---|---|
| ci.yml YAML 파싱 | 정상. 잡 5개: verify-common, verify-front, verify-back, db-postgres, integration |
| `npx vitest run tooling/`(verify-common) | 5 files, 165 passed |
| `npx vitest run front/`(verify-front) | 16 files(1 skipped), 138 passed, 1 skipped |
| `npx vitest run back/ packages/`(verify-back) | 94 files(4 skipped), 1212 passed, 9 skipped |
| **세 잡 합계 대 루트 `npx vitest run`** | 파일 5+16+94 = **115 = 115**, 테스트 165+139+1221 = **1525 = 1525**. 빠진 것도 겹친 것도 없다 |
| 경로 필터 중복(추적 테스트 파일 중 front·back·packages·tooling 문자열이 둘 이상 들어간 경로) | 0 |
| `pnpm lint` / `pnpm format:check` | exit 0 / "All matched files use Prettier code style!" |
| 그 밖의 잡 명령 | tokens·web build·csp-check·api·jobs build는 앞선 검수(R40~R42)와 같은 명령이고 모두 통과했었다. db-postgres·integration은 서비스가 없어 로컬 미실행 |

## 1. 옛 verify 단계 대조

| 옛 단계 | 새 위치 | 판정 |
|---|---|---|
| checkout fetch-depth 0 + old-guard(before..sha / PR base..head) | verify-common(같은 식) | 옮겨짐 |
| lint, format:check, typecheck | verify-common | 옮겨짐 |
| `pnpm test`(전체) | tooling/ · front/ · back/ packages/ 세 잡으로 분할 | 옮겨짐. 합계 일치 |
| tokens:build·check·check:spec | verify-front | 옮겨짐 |
| web build + csp-check | verify-front | 옮겨짐 |
| 생성물 일치(porcelain) | verify-front에만 있음 | 옮겨졌지만 **범위가 줄었다**(권고 R14-2) |
| db-postgres(back/db 직렬) | db-postgres + `back/jobs/test/cli-pg.test.ts` | 옮겨지고 확장됨 |
| branch-name(PR의 probe/* 차단) | **제거** | ci-policy.md:26에 "main 일자 운영 전환으로 제거"라고 적혀 있다. 그러나 `pull_request` 트리거는 남아 있고, `probe/*`를 main에 넣지 않는다는 규칙(AGENTS.md §6.1)은 이제 어떤 장치로도 강제되지 않는다(권고 R14-1) |

## 2. 잡 의존·누락

- vitest include(`front/*/test`, `back/*/test`, `packages/*/test`, `tooling/**`)의 네 접두사가 세 잡의 필터와 정확히 대응한다. 합계 대조로 확인했다.
- 루트 `test/`(PoC)와 `data/`는 원래 vitest include 밖이다. data/ 검증은 `tooling/seed-validate`(tooling 잡)가 한다. 누락이 없다.
- vitest 필터는 경로 **부분 문자열**이다. 앞으로 `front/web/test/features/feedback/`처럼 `back/`이 들어간 경로가 생기면 verify-back에서도 돈다. 이것은 중복일 뿐 누락이 아니다(참고).
- `boundaries.test.mjs` 새 검사는 "CI의 vitest 경로마다 테스트 파일 ≥1개"와 "db-postgres가 back/db를 돈다"를 본다. **CI 필터의 합집합이 vitest include 전체를 덮는지는 보지 않는다.** 그래서 include에 새 접두사가 생기면 어느 잡도 돌리지 않아도 초록이 된다(권고 R14-3).
- 잡 사이에 `needs` 의존이 없다. 모두 병렬이고, 서로의 산출물을 쓰지 않으므로 맞다.

## 3. integration 잡

- MinIO: step에서 `docker run`하고 `/minio/health/ready`를 최대 60초 기다린다. 실패하면 `docker logs` 후 exit 1. 맞다.
- mailpit: `services`로 띄우고 `/api/v1/info`를 기다린다. services에 health 옵션은 없지만 step 대기로 대신한다. 맞다.
- 자격 증명은 ci.yml에 적힌 고정 더미(`ci-minio-user` / `ci-minio-dummy-secret`)뿐이고 GitHub secrets를 쓰지 않는다. 테스트는 버킷을 스스로 만든다(s3-minio.test.ts:20). 맞다.
- env 이름이 테스트와 일치한다: `BZ_S3_TEST_*`, `BZ_SMTP_TEST_URL`, `BZ_MAILPIT_API_URL`.
- **이미지(권고 R14-4).**
  - 두 이미지 모두 `@sha256`이 TODO라 태그만 고정돼 있다. 태그는 재푸시될 수 있다.
  - MinIO는 2025년에 커뮤니티판 배포 정책을 바꿨을 가능성이 있다(공식 Docker 이미지·바이너리 배포 중단 또는 축소 발표로 알고 있음, 확인 필요). 그러면 `RELEASE.2025-09-07…` 태그가 마지막 공개본 근처라 보안 갱신이 끊기거나 이미지가 내려갈 수 있다.
  - 첫 CI 실행에서 pull이 되는지 확인하고, digest를 채운다. 대안 S3 호환 테스트 서버(예: 다른 경량 구현)를 후보로 둘 것.
- 단위 테스트(s3.test·smtp.test)가 integration 잡에서도 한 번 더 돈다. 중복이지만 무해하다.

## 4. db-postgres의 cli-pg(슈퍼유저 URL로 역할 생성)

**테스트 하네스로서 허용한다.**
- 슈퍼유저 연결은 README의 "최초 1회 준비 ①"(역할·DB 권한)을 재현하는 데만 쓴다.
- 그 뒤 CLI 명령은 `bz_migrator`·`bz_jobs` URL로 돈다. 그래서 운영 방식 A(마이그레이터가 0000부터 적용)를 그대로 검증한다.
- 클러스터 전역 역할의 비밀번호를 CI 값으로 바꾸지만, 일회용 서비스 컨테이너라 영향이 없다.
- `--no-file-parallelism`으로 pg-real.test와 직렬이다.

## 5. pre-push Node 검사

- 검사가 stdin 읽기·old-guard보다 **앞**에 있다. 맞다.
- 로직 `a>22 || (a===22 && b>=15)`: 22.14는 거부, 22.15·22.23은 허용, 23 이상은 허용, 21은 거부. 맞다.
- node가 없으면 "(현재 없음)"으로 거부한다.
- `engines: ">=22.15"`와 일치한다. CI는 `node-version: 22`(최신 22.x)라 조건을 만족한다.
- `.nvmrc`가 `22`라 `nvm use`가 설치된 22.x 중 22.15 미만을 고를 수 있지만, 그때 hook이 잡는다(참고: `.nvmrc`를 `22.15` 이상으로 올리거나 CI에 `node-version-file: .nvmrc`).

## 권고

| ID | 심각도 | 위치 | 문제 | 제안 |
|---|---|---|---|---|
| R14-1 | 권고 | ci.yml(branch-name 제거) | `pull_request` 트리거는 남았는데 probe/* 차단이 사라졌다. probe 규칙을 강제하는 장치가 없다 | PR을 쓰지 않으면 `pull_request` 트리거와 PR 전용 식(old-guard의 base.sha)을 정리하거나, branch-name을 유지한다. 둘 중 하나로 일관되게 |
| R14-2 | 권고 | verify-back | 생성물·작업 트리 일치 검사가 verify-front에만 있다. 예전에는 한 잡이라 back 테스트·빌드가 추적 파일을 바꾸거나(예: openapi.json 스냅숏) 저장소 안에 미추적 파일을 남겨도 잡혔지만, 지금은 back 쪽이 빠졌다 | verify-back(과 verify-common) 끝에 같은 porcelain 검사 step 추가 |
| R14-3 | 권고 | boundaries.test.mjs CI 검사 | CI 필터의 합집합이 vitest include 전체를 덮는지 검사하지 않는다 | include가 잡는 모든 테스트 파일이 ci.yml의 어떤 `vitest run` 필터(부분 문자열)에 걸리는지 단언 |
| R14-4 | 권고 | integration 이미지 | MinIO·mailpit의 digest 미고정, MinIO 배포 정책 변경 가능성(추정) | 첫 CI 실행에서 pull 확인 → digest 고정, MinIO 대체 후보 검토 |

## 참고

- vitest 부분 문자열 필터는 `back/`이 들어간 front 경로에서 중복 실행을 일으킬 수 있다.
- `.nvmrc`(22)와 engines(>=22.15)의 하한이 다르다.
- integration 잡이 단위 어댑터 테스트를 중복 실행한다.

## 검증하지 못한 것

- GitHub Actions 실제 실행(서비스 기동, 이미지 pull, before..sha).
- db-postgres·integration 잡의 로컬 재현(PostgreSQL·Docker 없음).
