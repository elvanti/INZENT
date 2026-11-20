# R41 S3 호환 ObjectStore 어댑터 검수

- 일자: 2026-11-21 / 검증자: reviewer.
- 대상: 작업 트리의 R41 파일.
  - `back/api/package.json`, `pnpm-lock.yaml`
  - `back/api/src/adapters/object-store/{fs,s3}.ts`, `config.ts`, `server.ts`
  - `back/api/test/{config,server}.test.ts`, `back/api/test/adapters/object-store/{s3,s3-minio}.test.ts`
  - back/jobs(R44 진행 중)는 대상이 아니다.
- 기준: plan/tasks.md R41 행, D-047, review/R40_review.md R1, ARCHITECTURE §0·§3.2.

## 판정: PASS (차단 0, 권고 3, 참고 4)

## 실행 결과

| 명령 | 결과 |
|---|---|
| `npx vitest run back/api` | 36 passed, 1 skipped, 37 files. 테스트 245 passed, 1 skipped. 건너뛴 1건은 `s3-minio.test.ts`(MinIO URL이 없을 때 `describe.skipIf`). exit 0 |
| `pnpm lint` | **exit 1.** 오류 1건은 `back/jobs/src/config.ts:27 no-useless-assignment`(R44 진행 중, 대상 밖). `npx eslint back/api/src back/api/test`는 exit 0 |
| `pnpm typecheck` | exit 0 |
| `pnpm --filter @bozone/api build` | 성공, `dist/server.js` **4.07MB**(R40 때 3.00MB). 외부 정적 import는 argon2·pg 그대로 |
| 번들 실행(PGlite 개발, cwd=/private/tmp, 경로 주입) | `/v1/health` **200** |
| 번들 실행, 경로 주입 없음 | `설정 오류: BZ_MIGRATIONS_DIR: 경로 없음(기본값). 번들 실행에서는 BZ_MIGRATIONS_DIR 를 주입한다`. **R40 R1 해소** |
| 번들 실행, 운영 + fs | `설정 오류: BZ_OBJECT_STORE: 운영에서 fs 파일 저장소 금지(…D-047)` |
| 번들 실행, s3 + 키 하나만 | `설정 오류: BZ_S3_ACCESS_KEY_ID·BZ_S3_SECRET_ACCESS_KEY 는 둘 다 주거나 둘 다 비운다` |
| fs.ts | HEAD의 `adapters/fs-object-store.ts`와 내용이 같다(diff 0). 이동만 했다 |

## 1. 오류 매핑

| 항목 | 코드 | 판정 |
|---|---|---|
| get·exists·delete의 "없음" | `isNotFound` = name `NoSuchKey`·`NotFound` 또는 HTTP 404 → get null, exists false, delete 성공 | 기본은 맞다. **다만 404 전체를 "없음"으로 봐서 `NoSuchBucket`(404)까지 숨긴다**(권고 R1) |
| 403 등 | `ObjectStoreError`를 던지고 원인은 `cause`에 둔다 | 맞다. 테스트(s3.test.ts:50–64·77)가 exists 403을 던지는지, 메시지에 키가 없는지 고정한다 |
| exists가 권한 오류를 숨기는가 | 숨기지 않는다 | 맞다. 단 S3는 **`s3:ListBucket` 권한이 없으면 없는 키에도 404 대신 403**을 준다. 그 경우 exists가 던지므로 documentReady가 409 대신 500이 된다(권고 R2) |
| 메시지 | `s3 <연산> 실패 (HTTP <코드>)`. 키·버킷·자격 증명 없음 | 맞다. `cause`는 SDK 오류 객체다(RequestId 등). 로그 직렬화에 자격 증명은 들어가지 않는다 |
| 키 검증·경로 조작 | `^[A-Za-z0-9_-][A-Za-z0-9/_-]*$`(점 불가)이고 `..` 조각을 거부한다. S3를 부르기 전에 거부한다(테스트 :95) | 맞다. 점을 허용하지 않아 `..`·절대 경로가 원천적으로 불가능하다. 저장 키는 서버가 만들고(`t/<tenant>/<uuid>`, `s/<uuid>`) 클라이언트가 고를 수 없다 |
| 서명 URL(presign) | 이 어댑터에는 없다. 업로드는 API(`PUT /files/:id/content`)를 거치고 키는 DB 값이다 | 위조할 업로드 경로가 없다 |

## 2. 운영 가드

- production + fs: 시작 거부(실행 확인).
- **기본값 fs**: 개발·테스트가 설정 없이 돈다. 운영은 이 가드 때문에 s3를 명시해야만 시작한다. 맞는 설계다(실수로 fs가 운영에 들어갈 수 없다).
- s3면 버킷 필수, 키 둘 다 주거나 둘 다 비움: 맞다(실행 확인).
- **비우면 SDK 기본 자격 증명 체인**:
  - 이 체인은 `AWS_*` 환경 변수, 공유 자격 증명 파일, 컨테이너·인스턴스 메타데이터 순으로 찾는다. 코드상 문제는 없다.
  - 그러나 D-044 배포처는 **Lightsail 인스턴스**다. Lightsail 인스턴스에는 EC2처럼 IAM 인스턴스 역할을 붙일 수 없다(추정, 확인 필요). 그래서 config 주석 "인스턴스 역할 등"이 운영 경로와 맞지 않을 수 있다.
  - 운영은 `BZ_S3_*` 키(R43 비밀 파일 주입)나 `AWS_*` 환경 변수가 필요할 가능성이 높다(권고 R3).
- `BZ_MIGRATIONS_DIR`·`BZ_DATA_DIR`이 config(zod)로 들어와 R40 R1이 해소됐다.
  - 지정했는데 디렉터리가 없으면 config 오류가 난다.
  - 지정하지 않았는데 기본값도 없으면 `requireDir`가 변수 이름을 알려 준다.
  - 참고: back/db `paths.ts`는 여전히 `process.env.BZ_MIGRATIONS_DIR`를 직접 읽는다(api의 fallback). 값의 출처가 두 곳이지만 같은 변수라 결과는 같다.

## 3. 의존성

- `@aws-sdk/client-s3` 3.1164.0 정확 고정이다. npm 배포 시각은 2026-11-06T20:14Z로 15일 지났다.
- lockfile에 `@aws-sdk/*`·`@smithy/*`·`@aws-crypto/*` 등 약 23개 패키지가 추가됐다. 모두 AWS·Smithy 공식 네임스페이스다.
- 번들 크기: +1.07MB(3.00 → 4.07MB).
  - 번들은 컨테이너 안에서 디스크 몇 MB 차이라 영향이 작다.
  - 다만 R40 R2대로 `pnpm deploy --prod`가 dependencies 전체를 설치하므로, 이미지 안 node_modules에도 SDK 전체(수십 MB 단위로 추정)가 한 번 더 들어간다. P5에서 정할 사항이다.
- 공급망: 직접 의존 1개가 전이 의존 20여 개를 끌어온다. 모두 lockfile 정확 버전·integrity로 고정된다.
  - 서드파티 S3 클라이언트(minio-js 등)보다 공식 SDK가 낫다는 선택에 동의한다.
  - 버전 갱신은 lockfile diff 검수로 관리할 것.

## 4. tsx 개발 실행

- 경로 변수를 주지 않으면 `requireDir`가 소스 기준 기본값(`MIGRATIONS_DIR` = back/db/migrations, `../../../data/` = 저장소 data/)을 쓴다. tsx로 src/server.ts를 실행하면 둘 다 존재한다.
- server.test(PGlite 개발 경로)가 통과한다.
- `dirPath`는 `.optional()`이라 미지정일 때 검증하지 않는다.
- **깨지지 않는다.** 실제 `tsx watch` 실행은 하지 않았고 코드 대조와 테스트로 판정했다.

## 권고

| ID | 심각도 | 파일:줄 | 문제 | 제안 |
|---|---|---|---|---|
| R1 | 권고(중) | adapters/object-store/s3.ts `isNotFound` | HTTP 404를 모두 "없음"으로 본다. 버킷 이름을 잘못 설정하면 `NoSuchBucket`(404)이 다음처럼 조용히 바뀐다. put만 실패로 드러난다 | `name === 'NoSuchBucket'`이면 던지도록 제외하고 테스트 1건 추가 |
|  |  |  | ・ get → null → 다운로드 404 |  |
|  |  |  | ・ exists → false → documentReady 409 "업로드 안 됨" |  |
|  |  |  | ・ delete → 성공 |  |
| R2 | 권고 | P5 IAM 정책(문서) | `s3:ListBucket`이 없으면 S3는 없는 키에 403을 준다. 그러면 exists가 던지고 claimDocumentReady가 500이 된다. 어댑터는 맞게 동작하지만 권한 구성에 달려 있다 | 운영 버킷 정책에 `s3:GetObject`·`PutObject`·`DeleteObject`와 버킷 단위 `s3:ListBucket`을 함께 적는다. P5·R43 done_when에 넣는다 |
| R3 | 권고 | config.ts 주석, R43 | "비우면 SDK 기본 체인(인스턴스 역할 등)"은 Lightsail(D-044)에서 인스턴스 역할이 없을 수 있어 운영 경로와 다를 수 있다(추정) | R43에서 운영 자격 증명 주입 방식을 확정하고(비밀 파일 → `BZ_S3_*` 또는 `AWS_*`), 주석을 실제 배포처 기준으로 고친다 |

## 참고

- `FsObjectStore.exists`는 모든 오류를 false로 숨긴다. 이동 전부터 있던 동작이고 S3 쪽 원칙("권한 오류는 숨기지 않는다")과 다르다. fs는 베타 전용이라 낮은 우선순위다.
- `get`에서 Body가 없으면 null이 아니라 빈 배열을 준다. S3 정상 응답에서는 생기지 않는 경우다.
- S3 키 정규식은 `//`(빈 조각)를 허용한다. 서버가 만든 키에는 생기지 않는다.
- `pnpm lint` 실패는 R44 작업 파일 탓이다. R41 커밋 전에 R44 쪽이 정리됐는지, 또는 R41 파일만 lint 통과인지 Master가 확인할 것.

## 검증하지 못한 것

- 실제 MinIO·S3 대상 실행(`s3-minio.test.ts`는 환경 변수가 없어 건너뜀).
- Lightsail에서의 자격 증명 체인 동작.
