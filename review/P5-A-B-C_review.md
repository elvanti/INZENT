# P5 컨테이너(R50·R51)·CI 정렬(D2~D5)·배포 전 D1·D2·D6 검수

- 일자: 2026-11-25 / 검증자: reviewer. 대상: 미커밋 작업 트리(묶음별 파일은 각 절).
- docker·nginx는 로컬에 없다. 이미지 빌드·실행, nginx 동작은 **미검증이며 R53 CI에서 확인**한다.

## 판정

| 묶음 | 판정 | 차단 | 권고·참고 |
|---|---|---|---|
| A. R50 back 이미지 | **PASS** | 0 | 3 |
| B. R51 front 이미지 | **PASS** | 0 | 4 |
| C. CI 정렬 D2~D5 | **PASS** | 0 | 4 |
| D. 배포 전 D1·D2·D6 | **PASS** | 0 | 3 |

## 실행

| 명령 | 결과 |
|---|---|
| `pnpm verify` | **exit 0, 70초.** lint·format·typecheck·test(182 files, **2233 passed**, 17 skipped)·tokens·erd·nginx·openapi·codegen이 모두 일치한다. 실행 뒤 작업 트리 변화 없음 |
| `pnpm test` | verify 안에서 실행했다(위와 같음) |
| `npx vitest run tooling/docker` | 2 files, **54 passed** |
| D: `npx vitest run back/jobs back/api/test/secret-files-shared.test.ts front/web/test/features/sensitive-cache-coverage.test.ts` | 12 files, **112 passed**, 1 skipped |
| ci.yml YAML 파싱(node `yaml`) | 정상. 잡 5개(verify-common·front·back·db-postgres·integration) |
| **A 재현:** `pnpm --filter @bozone/{api,jobs} deploy --prod --config.node-linker=hoisted`(scratchpad) → `prune-runtime.mjs` → 이미지와 같은 배치(`dist/`+`node_modules/`+`{"type":"module"}`) | api는 16개만 남기고 88개를 지웠다(`@node-rs/argon2`+플랫폼 패키지, pg 폐포). jobs는 14개만 남기고 30개를 지웠다. `import('pg')`·`import('@node-rs/argon2')` 성공. **운영 설정으로 api 번들 실행 → 모듈 오류 없이 DB 접속 단계까지 간다**(ECONNREFUSED, exit 1, 출력에 비밀번호·JWT 키 0회). jobs `audit:verify`도 DB 접속 단계까지 간다. 번들의 외부 정적 import는 `@node-rs/argon2`·pg와 node 내장뿐이고, pglite·`drizzle-orm/pglite`는 동적 import(개발 경로) 안에만 있다 |

## A. R50 back 이미지 — PASS

- **prune 누락 위험**
  - `dependencies`·`optionalDependencies`·`peerDependencies`를 Node 해석 순서로 따라가므로 argon2 플랫폼 패키지(optional)가 남는다. 로컬에서는 darwin-arm64판이 남았다. 이미지에서는 같은 방식으로 linux-gnu판이 남는다(lockfile에 linux-x64-gnu·arm64-gnu가 있다).
  - pg의 선택 의존 `pg-native`는 설치되지 않아 건너뛰고, `pg-cloudflare`(optional)는 남는다(무해).
  - **위험은 낮다.** 플랫폼마다 그 플랫폼 베이스에서 install하므로(buildx 플랫폼별 단계) 바이너리가 어긋나지 않는다.
- **비밀 경로**
  - 빌드 컨텍스트에서 env.md·`.env*`·`*.pem`·`*.key`·`secrets/`·`.git`·문서가 빠진다(테스트 54건).
  - 빌드 단계는 `COPY . .`이지만 최종 이미지는 `/app`만 복사한다.
  - 비밀은 실행할 때 `_FILE`로만 받는다.
  - 남은 경로는 빌드 캐시 하나다. `--cache-to mode=max`로 레지스트리에 캐시를 올리면 빌드 단계 레이어(전체 컨텍스트)도 올라간다. 컨텍스트에 비밀이 없으니 지금은 무해하다(참고 A-3).
- **HEALTHCHECK·비루트·읽기 전용**
  - uid 10001에 파일은 root 소유다. api는 쓰기 경로가 없어 `read_only: true`가 가능하다.
  - HEALTHCHECK는 node `fetch`로 `/v1/health`를 확인한다. 127.0.0.1에서 XFF 없이 오므로 R45 설정과 충돌하지 않는다.
  - jobs에는 HEALTHCHECK가 없다. 일회성 작업이면 맞지만 상주 `outbox:dispatch --loop`에는 없다(참고 A-2).
- **api에서 migrations를 뺀 것과 R41**
  - 맞다. `requireDir('BZ_MIGRATIONS_DIR'|'BZ_DATA_DIR')`는 `devPglite()`(BZ_DEV_PGLITE=1, 운영 config 거부) 안에서만 불린다(server.ts:42·49).
  - env를 지정하지 않았을 때 `dirPath`는 optional이라 검사하지 않는다. 운영 경로는 두 디렉터리를 쓰지 않는다.

| ID | 심각도 | 내용 | 제안 |
|---|---|---|---|
| A-1 | 참고 | `COPY . .`가 install보다 앞에 있어, 소스 한 줄만 바뀌어도 의존 설치 캐시가 무효가 된다(속도만 영향) | lockfile·package.json만 먼저 복사하고 `pnpm fetch`를 쓰는 단계로 나눈다(R53 시간 보고 후 판단) |
| A-2 | 참고 | 상주 jobs(outbox 루프)에 상태 확인 수단이 없다 | compose에서 재시작 정책과 로그 경보로 대신하거나, 루프 heartbeat 파일 + HEALTHCHECK를 둔다(R52) |
| A-3 | 참고 | 레지스트리 캐시(mode=max)는 빌드 단계 레이어를 올린다 | R53에서 `mode=min`을 쓰거나 캐시 저장소를 비공개로 한다고 명시한다 |

## B. R51 front 이미지 — PASS

- **real_ip:** `set_real_ip_from 172.31.250.1`(게이트웨이만), `real_ip_recursive on`, XFF 덮어쓰기(`$remote_addr`)는 R45 반박 검토 요구와 맞다.
  - Caddy는 trusted_proxies가 없으면 클라이언트가 보낸 XFF를 버린다(Caddy 2.5+ 기본 동작으로 알고 있음, 추정). 그러면 nginx가 받는 XFF는 [클라이언트] 하나다.
  - 게시 포트가 127.0.0.1에만 열리면, Caddy를 거치지 않고 nginx에 직접 들어오는 연결은 호스트 프로세스뿐이다. 문서가 "호스트 = 신뢰"로 명시한다. 외부에서 직접 위조할 경로는 없다.
  - 출발 주소가 정말 .1인지(docker-proxy 여부)는 문서에 미검증이라고 적혀 있다(R52·R56).
- **api 쪽 신뢰 대역이 넓다(B-1).** api의 `BZ_TRUST_PROXY_CIDRS=172.31.250.0/24`는 nginx뿐 아니라 **게이트웨이(.1 = 호스트)와 같은 망의 다른 컨테이너(jobs·db 등)**도 신뢰한다.
  - 리눅스 호스트는 브리지로 컨테이너 IP에 직접 닿을 수 있다. 호스트 프로세스나 같은 망의 컨테이너가 api:8080에 XFF를 위조해 보내면 그대로 감사 IP가 된다.
  - 호스트는 문서상 신뢰 경계 안이지만, jobs 컨테이너가 뚫리면 감사 IP를 위조할 수 있다. 영향은 제한적이다(jobs는 이미 DB 접근이 있다).
- **X-Forwarded-Host·Proto:** Host는 `$host`(Caddy가 사이트로 매칭한 값), Proto는 `https`로 고정하고 `Forwarded ""`도 둔다. 맞다.
- **CSP 원천:** `security-headers.json` 하나다.
  - `nginx-headers.mjs --write/--check`가 conf를 생성하거나 검사한다. 이 검사는 Docker 빌드 단계, CI(verify-front), verify 세 곳에서 돈다.
  - `vite.config.ts` preview 헤더도 같은 json에서 `stripApiOrigin`으로 만든다. 원천은 하나다.
- **캐시**
  - sw.js·registerSW·manifest·index.html·SPA 폴백은 no-cache, `/assets/`·workbox는 immutable, `/v1/`은 `no-store always`다. `/v1/`은 gzip을 끈다(BREACH 대응).
  - `client_max_body_size 20m`은 `FILE_MAX_BYTES` 20MiB와 같다. 이 한도가 암호문 기준인지는 api 쪽 판정과 같다.
- **alpine 빌드:** front 의존은 네이티브가 esbuild·rollup류뿐이고, lockfile에 linux musl·gnu판이 모두 있다. `prepare`의 `git config … || true`는 .git이 없어도 통과한다. 실제 빌드는 미검증이다(R53).

| ID | 심각도 | 내용 | 제안 |
|---|---|---|---|
| B-1 | 권고(중) | api 신뢰 대역 /24가 게이트웨이(호스트)·다른 컨테이너까지 포함한다 | R52 compose에서 nginx(web)에 `ipv4_address`(예: 172.31.250.10)를 고정하고 api `BZ_TRUST_PROXY_CIDRS=172.31.250.10/32`로 좁힌다. docs의 예시 값도 같이 바꾼다 |
| B-2 | 권고 | real_ip가 안 먹는 경우(출발 주소가 .1이 아님)를 바로 알 수 없다. 그러면 모든 요청이 한 IP로 묶여 R45-P1의 전역 429가 다시 생긴다 | R56 체크리스트에 "nginx access log의 `$remote_addr` = 실제 클라이언트, api 감사 IP = 실제 클라이언트"를 넣는다 |
| B-3 | 참고 | `/v1/`에서 `add_header Cache-Control`을 쓴다. api가 나중에 Cache-Control을 붙이면 헤더가 두 개가 된다 | `proxy_hide_header Cache-Control;`을 같이 둔다 |
| B-4 | 참고 | `location = /v1`(404)·`/nginx-health`에는 보안 헤더 include가 없다 | 무해(본문 없음). 일관성을 원하면 include한다 |

## C. CI 정렬 D2~D5 — PASS

- **CI와 `pnpm verify`의 대응**
  - 같은 것: lint·format·typecheck·test(CI는 tooling/·front/·back+packages 셋으로 나뉘고 합이 전체다), tokens, erd, nginx, openapi, codegen. 명령은 `verify:*` 하나의 정의를 CI와 verify가 같이 부른다(D4).
  - CI에만 있는 것: `pnpm audit`(느려서 제외, 문서에 있음), api·jobs tsup build, web build + csp-check(pre-push는 변경 범위에 따라 조건부), 실 PG, integration. 이미지 빌드는 아직 없다(R53).
  - 빠진 검사는 없다. tsup build는 로컬에서 130ms 수준이라 verify에 넣어도 된다(참고 C-1).
- **pre-push 시간:** verify 70초에 front 변경 시 web build가 더해진다. 이전(lint~test)보다 늘어난 것은 tokens·erd·nginx·openapi·codegen 몇 초뿐이다. 수용한다.
  - 참고: verify:openapi·codegen은 다르면 **작업 트리 파일을 새로 만든 내용으로 남긴다**. push는 막히므로 안전하지만, 사용자가 놀랄 수 있다는 점을 hook 메시지에 적을 것(C-2).
- **.nvmrc 정확 고정(22.23.4):** CI(`node-version-file`), 두 Dockerfile, engines와의 일치를 `tooling/node-version`이 검사한다.
  - 로컬 Node 자체는 검사하지 않는다(pre-push는 >=22.18만 요구한다). 그래서 협업자 부담은 작다.
  - 다만 `nvm use`는 22.23.4가 설치돼 있지 않으면 실패한다(이 기기도 기본이 22.23.5). README·AGENTS에 "`nvm install`로 받거나, 22.18 이상이면 그대로 써도 된다"를 적을 것(C-3).
- **boundaries.test 필터:** `package.json`이 없는 디렉터리(front/nginx)만 실경로 glob 매치 검사에서 뺀다.
  - pnpm 워크스페이스도 package.json이 없는 디렉터리를 패키지로 보지 않으므로 기준이 같다.
  - 다만 앞으로 코드를 담은 비패키지 디렉터리가 생겨도 조용히 빠진다. 명시적 제외 목록(`['nginx']`)이 더 엄격하다(C-4).

| ID | 심각도 | 내용 | 제안 |
|---|---|---|---|
| C-1 | 참고 | api·jobs tsup build가 CI에만 있다(번들 실패를 push 뒤에야 안다) | verify에 `pnpm --filter @bozone/api build && pnpm --filter @bozone/jobs build`를 추가한다(1초 미만) |
| C-2 | 참고 | verify:openapi·codegen이 불일치일 때 생성물을 작업 트리에 덮어쓴다 | 실패 메시지에 "갱신된 파일이 작업 트리에 남았다, 확인 후 커밋"을 적는다 |
| C-3 | 참고 | `.nvmrc` 정확 버전과 로컬 nvm 기본값이 다를 수 있다 | 문서에 `nvm install` 안내를 둔다 |
| C-4 | 참고 | boundaries 필터가 "package.json 없음" 전체를 뺀다 | 제외 목록을 명시한다 |

## D. 배포 전 D1·D2·D6 — PASS

### D1 (jobs 운영 저장소 규칙)

- 조건을 `BZ_ENV === 'production'`이면 s3 외에는 전부 ConfigError로 바꿨다. key:shred는 `loadObjectStore` 실패를 `storeError`로 받는다. 그래도 `runKeyShred(db, null)`로 키 파기 단계(①~③, 단계마다 커밋)는 진행하고, 객체 단계에서 `objectsPending`만 센 뒤 **exit 1**로 끝난다. 테스트가 결과 출력과 `stage:"store"` 오류를 단언한다.
- **멱등성:** 객체 목록은 실행마다 DB 함수 `app.key_shred_objects($1)`로 다시 읽는다. 지운 것만 `key_shred_object_purged`로 표시하므로, 저장소를 고친 뒤 재실행하면 남은 객체를 이어서 지운다. 맞다.
- 참고: 운영에서는 이제 `storeError`가 항상 먼저 걸리므로 `unset`(cli.ts의 `!store && !storeError && production`) 분기는 도달할 수 없는 코드다. `objectsPending`은 저장소가 없으면 첫 페이지 수만 센다(하한값). 둘 다 낮음(D-1).

### D2 (readSecretFiles 공유 표)

- 8개 케이스(파일만, 끝 줄바꿈, 동시 지정, 없는 파일, 빈 파일, 권한 경고, 대상 외 키, 여러 키 부분 실패)를 두 앱 테스트가 같은 방식으로 돌리고 env·issues·warnings를 글자까지 단언한다. 입력이 바뀌지 않는지, 비밀 내용이 메시지에 없는지도 본다.
- 두 테스트 파일은 내용이 같다(diff 0). 제품 코드 변경은 없다. 맞다.
- 참고: 테스트 파일 두 벌도 갈라질 수 있다. 같은지 확인하는 검사 한 줄(tooling)을 두면 완결된다(D-2).

### D6 (민감 캐시 누락 검사)

- 구조: 경로 규칙(고객 데이터 아래 GET은 `keepUnusedDataFor 0`)에 더해, **나머지 query는 NOT_SENSITIVE 표에 있어야 통과하는 기본 거부**다. 그래서 정규식에 빠진 경로(예: `/v1/claim-targets/...`)에 새 GET이 생겨도 분류되지 않았다는 이유로 실패한다. 범위가 충분하다.
- 서명: `/v1/signatures`·`signing-links`가 정규식에 있다. 공개 서명 링크 경로는 baseApi 밖이다.
- `/v1/audit`(listAudit)를 NOT_SENSITIVE에 둔 근거를 확인했다. 응답 스키마는 action·actor·entity id·at·meta다. **IP·UA는 응답에 없고**, meta는 허용 키뿐이다. 다만 `reason` 자유 텍스트(예: consent_correct 사유)가 들어갈 수 있고, 그 값은 jobs의 개인정보 패턴 거부로만 막힌다. 수용한다.
- 나머지 11개(health·me·features·members·devices·recipientKeys·keyLoss·consentDocuments·assignments·supportAccess·insurers)는 직원·조직·공개 참조 데이터라 근거가 타당하다. listMembers는 직원 개인정보(이메일·이름)지만 고객 데이터가 아니다.
- `getClaimDelivery`를 추가한 것은 실제 누락을 고친 것이다(수신 번호·메모). 맞다.
- 한계: 경로 추출이 인자를 모두 `'X'`로 둔 한 번 호출뿐이다. 인자에 따라 경로가 갈리는 query는 한 갈래만 본다(D-3).

| ID | 심각도 | 내용 | 제안 |
|---|---|---|---|
| D-1 | 참고 | cli.ts의 `unset` 분기는 도달 불가. 저장소가 없을 때 `objectsPending`은 첫 페이지만 센다 | 분기를 지우고, 메시지에 "하한"이라고 적는다 |
| D-2 | 참고 | 공유 표 테스트 파일 두 벌의 일치 장치가 없다 | tooling에 두 파일 바이트 일치 검사 1줄 |
| D-3 | 참고 | 경로 추출이 인자 한 조합만 본다 | 분기 있는 query가 생기면 대표 인자를 표에 둔다 |

## 검증하지 못한 것 (R53 CI에서 확인)

- `docker build`(두 이미지), 이미지 크기, 비루트·read_only 실행, HEALTHCHECK.
- nginx 설정 문법(`nginx -t`), real_ip 실제 동작, 게시 포트의 출발 주소.
- Caddy의 XFF 처리(추정으로 적었다).
- alpine에서의 front 설치·빌드.
