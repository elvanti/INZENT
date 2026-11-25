# R52 compose·R53 CI 이미지 빌드 잡 검수 (공개 스테이징 보안 관점)

- 일자: 2026-11-25 / 검증자: reviewer. 대상: 미커밋 작업 트리.
  - `infra/compose/{compose.yml, compose.staging.yml, .env.example}`, `tooling/compose/compose.test.mjs`, `tooling/docker/image-smoke.sh`
  - `back/jobs/src/{tasks/seed-import.ts, cli.ts}`(`--publish-drafts`), `.github/workflows/ci.yml`(images), `.gitignore`
- docker는 로컬에 없다. compose 실행, 이미지 빌드, smoke는 **미검증**이다(CI images 잡, R56에서 확인).

## 판정

| TASK | 판정 | 차단 | 권고 |
|---|---|---|---|
| **R52 compose** | **FAIL** | 1(S1) | 6 |
| **R53 images 잡** | **PASS** | 0 | 2 |

## 실행

| 명령 | 결과 |
|---|---|
| `pnpm verify` | exit 0. 190 files, **2321 passed**, 17 skipped. generated 일치 |
| `npx vitest run tooling/compose` | 1 file, **10 passed** |

## R52

### S1(차단) 공개 스테이징이 `BZ_ENV=development`로 돈다

- compose의 모든 서비스가 `BZ_ENV: ${BZ_ENV:-development}`를 쓰고, `.env.example`의 `BZ_ENV=` 값은 비어 있다. **`.env`에 BZ_ENV를 빠뜨리면 운영 서버에서도 development가 된다**(compose.yml은 운영과 공용이다).
- development에서 꺼지는 것을 전수 확인했다. api는 config.ts:147~182, 289, 298이고, jobs는 아래와 같다. 이 밖에 `BZ_ENV`를 보는 곳은 LogMailer 생성자 하나뿐이다(grep).

| 꺼지는 운영 가드 | 공개 서버 위험 |
|---|---|
| `BZ_DEV_PGLITE`·`BZ_DEV_SEED` 거부 | 이미지에 pglite가 없어 시작 실패로 끝난다(낮음) |
| fs 저장소 거부 | 컨테이너가 read_only라 쓰기가 실패한다(낮음) |
| `BZ_DB_URL_APP`·`CRYPTO` 필수 | APP만 있으면 crypto 경로의 동작이 달라질 수 있다(중) |
| **`BZ_DEVICE_CODE_PEPPER` 필수** | 빠지면 기기 등록 코드를 페퍼 없이 해시한다(**중**, 비밀 파일을 빼먹는 실수 하나로 생긴다) |
| **`BZ_MAILER=log` 거부, LogMailer 거부** | `.env`에 log를 두면 **재설정·초대 토큰이 로그에 남는다**(공개 가입 사용자 계정 탈취 경로, **높음**) |
| `BZ_MAILER` 필수, SMTP 자격 증명 필수 | 낮음 |
| `BZ_ALLOWED_ORIGINS` https만 | http Origin이 허용될 수 있다(중) |
| `REQUIRE_TLS=0`은 loopback만 | dev에서도 loopback 검사는 남는다(유지) |
| **api MIGRATOR 거부 → 경고만** | compose test가 막지만, 운영자가 서비스를 추가하거나 env_file을 쓰면 경고만 남는다(**높음**, R44-S1) |
| **신뢰 대역 빈 값 허용** | compose가 /32를 넣는다. 지우면 전역 429(R45-P1)가 생긴다(중) |
| jobs: 상주 명령 MIGRATOR 거부 → 경고, 저장소 미설정 허용(D1), `--publish-drafts` 허용 | cron 서비스 설정 실수가 조용히 지나간다. 운영 DB에 draft가 게시될 수 있다(아래 S6) |

- 지금 compose 값으로는 바로 악용되는 경로가 없다(api에는 smtp·/32·s3·비밀 파일이 들어간다). 그러나 **공개 서버에서 위 가드 전부가 설정 실수 하나 차이로 꺼져 있다.** 게다가 같은 compose.yml이 운영에도 쓰이는데 기본값이 development라 실패 쪽이 안전하지 않다(fail-open).
- **권고: `BZ_ENV=staging`을 새로 둔다**(production + 예외 플래그보다 낫다).
  - 예외 플래그 방식은 플래그가 운영 `.env`로 옮겨져도 운영 모드에서 가드가 풀린다.
  - `staging`은 값 자체가 "운영이 아님"을 말하므로 운영 DB·운영 compose에 섞이면 바로 드러난다.
  - 규칙: 코드의 `=== 'production'` 가드를 `isProdLike(env) = env === 'production' || env === 'staging'`으로 바꾼다. staging만의 예외는 세 가지로 한정한다.
    1. `REQUIRE_TLS=0` + loopback(mailpit)
    2. SMTP 자격 증명 생략(loopback일 때만)
    3. `--publish-drafts`
  - compose의 기본값은 `${BZ_ENV:?BZ_ENV 필요}`(필수)로 바꾸고, staging 파일은 `BZ_ENV: staging`으로 고정한다.
- 판정 근거: 공개 인터넷에 열리는 첫 배포라 기본값이 fail-open인 상태로 올리지 않는다. 위 변경은 config 조건 몇 줄과 compose 두 줄 수준이다.

### S2(권고 높음) 비밀 파일 권한과 uid 10001

- compose(swarm 아님)의 file secret은 **호스트 파일 bind mount**라 호스트 권한·소유자가 그대로 보인다. `.env.example`은 "0400"을 권한다. 호스트 파일이 root:root 0400이면 **api·jobs(uid 10001)가 읽지 못해 시작에 실패한다**(R43 `readSecretFiles`가 EACCES로 거부).
- compose long syntax `uid`/`mode`는 file secret에서는 적용되지 않는 것으로 알고 있다(추정, compose 버전마다 다르다).
- 제안: R55 runbook에 `chown 10001:10001 secrets/*; chmod 0400`을 적는다(seaweedfs `s3_config`는 root가 읽으므로 그대로). R56에서 실제로 확인하고, smoke에도 0400 비밀 파일 마운트 경우를 넣는다(R53-2).

### mailpit `network_mode: service:api` (중점 2)

- api의 read_only·cap_drop·no-new-privileges는 컨테이너별 설정이라 **영향이 없다.** 공유하는 것은 네트워크 이름공간(인터페이스·loopback·포트)뿐이다. mailpit도 자체 하드닝(read_only·cap_drop·tmpfs)이 있다.
- 부작용(S3, 권고):
  - mailpit은 기본으로 `0.0.0.0:1025/8025`에서 수신한다. 그래서 **같은 망의 다른 컨테이너(web 등)가 `api의 IP:8025`로 mailpit UI(재설정·초대 토큰 원문)에 닿는다.**
  - 호스트 게시는 127.0.0.1:8025뿐이라, 외부에서는 SSH 터널로만 볼 수 있다. 맞다.
  - 그러나 이름공간 안에서는 열려 있다. 현재 망에는 신뢰 컨테이너뿐이라 영향이 작다.
  - 제안: `MP_SMTP_BIND_ADDR=127.0.0.1:1025`(api만 보내면 된다), `MP_UI_AUTH_FILE`(비밀)로 UI 인증을 건다.
- api가 다시 만들어지면 mailpit은 옛 이름공간에 남는다(재시작 필요). `depends_on`만으로는 따라가지 않는다. 운영 메모로 남긴다.

### 호스트 PG listen (중점 3)

- **`listen_addresses='*'` + pg_hba(172.31.250.0/24, scram) + 호스트 방화벽(5432 외부 차단): 수용한다.** 단 조건이 둘 있다.
  1. 방화벽은 INPUT 체인 기준(ufw 등)이다. docker의 iptables는 published 포트에만 개입하므로 호스트 PG에는 ufw가 그대로 적용된다.
  2. pg_hba 맨 끝에 `host all all 0.0.0.0/0 reject`와 `::/0 reject`를 명시한다.
- 대안 `listen_addresses='localhost,172.31.250.1'`: 노출면은 가장 작다. 그러나 **docker 브리지가 PG보다 늦게 올라오면 PG가 bind에 실패한다**(부팅 순서). systemd `After=docker.service` 의존이나 `net.ipv4.ip_nonlocal_bind=1`이 필요해 운영이 복잡하다.
- 권고: 기본은 `'*'` + 방화벽 + pg_hba로 하고, R55에 다음을 넣는다.
  - pg_hba를 역할별로 좁힌다. `bz_app`·`bz_crypto`는 api 고정 IP(/32)에서만 허용한다. 이를 위해 api에도 `ipv4_address`를 준다. `bz_migrator`·`bz_jobs`는 서브넷.
  - 외부 포트 스캔으로 5432가 닫혔는지 확인하는 단계(S4)

### compose 검사 10건 (중점 4)

- MIGRATOR 키 이름, `db_url_migrator` secret, `_FILE` 경로와 secrets의 일치, env 값 금지, 하드닝 3종, 127.0.0.1 게시, /32, digest 고정, .env.example 값 없음을 본다. 동작한다.
- **우회 가능 경로**(S5):
  1. `env_file:`을 검사하지 않는다. 서비스에 `env_file: secrets.env`를 두면 MIGRATOR·비밀 값이 검사 밖에서 들어간다. `.env`(`--env-file`)는 보간 전용이라 컨테이너 env로 들어가지 않으므로 그 자체는 안전하다.
  2. `cap_add`를 검사하지 않는다. seaweedfs가 `cap_add: [SETUID, SETGID, CHOWN, DAC_OVERRIDE]`로 다시 열고 있는데, 주장인 "전 서비스 cap_drop ALL"과 다르다(이유는 주석에 있다).
  3. `BZ_ENV` 값을 검사하지 않는다(S1).
  4. secret 파일이 가리키는 **내용**(예: `db_url_app` 파일에 마이그레이터 URL)은 정적 검사로 볼 수 없다. 이 경우는 R44-S3 `assertRole`이 런타임에 막는다.
- 제안: `env_file` 금지, `cap_add`는 허용 목록(seaweedfs만, 이유 포함), `BZ_ENV`는 필수이고 staging 파일은 `staging`인지 단언한다.

### `--publish-drafts` (중점 6)

- 비운영 전용으로 **warn 로그만 남기는 것은 수용할 수 있다.** 단 S1이 먼저 해결돼야 한다.
- 지금 거부 조건은 `BZ_ENV === 'production'`뿐인데 compose 기본값이 development다. **운영 ops 컨테이너에서 BZ_ENV를 빠뜨리면 운영 DB에 draft 양식이 게시된다.**
- 주석대로 게시본은 보호되어 draft로 되돌릴 수 없다. 그래서 되돌릴 수 없는 운영 데이터 오염이 된다(S6).
- 제안:
  - S1의 staging 도입과 함께 허용 조건을 "`BZ_ENV`가 development·staging"으로 바꾼다.
  - 가능하면 **DB 쪽 표식**(예: bootstrap이 `ref` 설정 행에 환경 이름을 기록)과 대조해서, 운영으로 표시된 DB에서는 거부한다. env는 컨테이너마다 다르지만 DB 표식은 하나다.
  - 게시 시각·방법을 ref 행에 남기면(예: `published_via='seed-drafts'`) 감사 체인 없이도 추적할 수 있다.

### R52 권고 요약

| ID | 심각도 | 내용 |
|---|---|---|
| S1 | **차단** | BZ_ENV development 기본값(fail-open). `staging` 모드를 신설하고, compose에서 BZ_ENV를 필수로 |
| S2 | 권고(높음) | 비밀 파일 소유자 10001·0400(R55·R56) |
| S3 | 권고 | mailpit SMTP·UI bind 제한·UI 인증 |
| S4 | 권고 | PG: reject 줄, 역할별 pg_hba(api 고정 IP), 외부 스캔 확인 |
| S5 | 권고 | compose 검사에 env_file 금지·cap_add 허용 목록·BZ_ENV 단언 |
| S6 | 권고(높음, S1과 함께) | `--publish-drafts` 허용 조건을 비운영 명시값으로, DB 환경 표식 |

## R53 images 잡 — PASS

- action 3개(`checkout`·`setup-buildx`·`build-push-action`)는 40자 SHA로 고정하고 버전 주석이 있다. SHA와 태그가 대응하는지는 오프라인이라 확인하지 못했다.
- `push: false`, `load: true`다. 워크플로 권한은 `contents: read`다. gha 캐시는 저장소 전용이고, 컨텍스트에 비밀이 없다(P5 A-3 판단과 같다).
- smoke 범위
  - 확인하는 것: 크기 ≤300MB(back), 실제 uid(10001·101, root 아님), `nginx -t`(read-only·cap_drop), jobs `--help`, api argon2 해시와 pg import, DB 연결 단계(ECONNREFUSED)
  - 이것으로 R50 prune 누락과 플랫폼 바이너리 문제를 CI에서 잡는다. 적절하다.

| ID | 심각도 | 내용 | 제안 |
|---|---|---|---|
| R53-1 | 권고 | web은 `nginx -t`만 본다. 실제 응답 헤더·캐시 정책은 보지 않는다 | web을 띄워 `/nginx-health` 200, `index.html` CSP·`Cache-Control: no-cache`, `/assets/x` 404, `/v1/x`가 502/504이면서 `no-store`인지를 curl로 확인한다 |
| R53-2 | 권고 | api smoke가 env 직접 주입과 dev 모드다. 운영 경로(비밀 파일 `_FILE`, uid 10001이 0400 파일을 읽는지, production 가드)를 거치지 않는다 | `--tmpfs`·`-v secrets:/run/secrets:ro`(소유 10001, 0400) + `BZ_ENV=production` 최소 설정으로 한 번 더 띄워 DB 연결 단계까지 가는지 본다(S2를 CI에서 잡는다) |

## 미결(사용자 결정)

- 스테이징에 실제 고객 데이터(베타 사용자)를 넣는지. 넣는다면 S1·S2·S4는 운영과 같은 수준으로 다뤄야 한다.

---

## 재검수 (2026-11-25)

### 판정: **R52 PASS**(차단 0, S1 해소), **R53 PASS**(권고 2건 반영). 새 권고 1건

| 항목 | 결과 |
|---|---|
| `pnpm verify` | exit 0. 191 files, **2352 passed**, 17 skipped |
| S1 | 해소. 아래 1·2 |
| S3 | 해소. 아래 3 |
| S5 | 해소. compose 검사가 `env_file` 금지, `cap_add` 허용 목록(seaweedfs 4개), 공통 `${BZ_ENV:?}` 필수, 스테이징 앱 서비스 전부 `staging`을 단언한다 |
| S6 | 해소. `--publish-drafts`는 `BZ_ENV`가 development·staging·test로 **명시됐을 때만** 열린다. 미설정·production·오타는 거부한다(cli.ts:87). DB 환경 표식은 아직 없다(권고로 남김) |
| R53-1·2 | 반영. smoke ⑥은 production + `/run/secrets` 0400(소유 10001) 경로로 api를 띄워 DB 연결 단계까지 간다. ⑦은 web 헤더·캐시를 curl로 점검한다. 실행은 CI에서 한다(로컬 docker 없음) |

### 확인 질문별

1. **isProdLike 누락:** 없다.
   - api config.ts의 가드 6곳(:162·197·236·309·318과 예외 함수)과 jobs 3곳(cli.ts:197·332, config.ts:146)이 isProdLike를 쓴다.
   - `'production'`을 직접 비교하는 곳은 isProdLike 정의 하나뿐이다(grep, env-staging.test가 정적으로 고정).
   - LogMailer는 허용 목록(development·test) 방식이라 staging·오타도 거부한다.
   - jobs `loadConfig`(:109)와 `loadObjectStore`(:137)는 알 수 없는 BZ_ENV를 거부한다. 그래서 오타가 비운영으로 새지 않는다.
   - packages·front에는 BZ_ENV 판정이 없다. front의 `import.meta.env.DEV`(store devTools)는 빌드 시점 값이라 운영 빌드에서는 false다.
2. **예외 3개와 loopback 묶임:** 맞다.
   - ①② `stagingMailException = env==='staging' && host∈{localhost,127.0.0.1,::1,[::1]}`다. TLS 없음 판정(:197)은 prod-like일 때 이 함수 결과만 쓰고, 자격 생략(:176)도 같은 함수 조건이다. production은 열리지 않는다.
   - 외부 호스트는 staging이라도 거부한다. 예외가 host 문자열 비교라 DNS로 우회할 경로는 없다(`localhost`는 컨테이너 /etc/hosts 기준).
   - ③ publish-drafts는 위 S6.
3. **mailpit UI 0.0.0.0:8025:**
   - 호스트 게시는 `127.0.0.1:${BZ_MAILPIT_UI_PORT}:8025`뿐이다(staging api ports, compose 검사가 127.0.0.1만 허용).
   - 같은 망의 다른 컨테이너는 `api IP:8025`로 닿지만 `MP_UI_AUTH_FILE`(htpasswd·bcrypt) 인증을 거쳐야 한다. 인증은 mailpit API에도 적용되므로 인증 없는 경로는 없다.
   - SMTP는 127.0.0.1:1025에만 bind해서 같은 이름공간의 api만 보낼 수 있다.
4. **고정 IP와 fail-closed:** 판단은 맞다. `compose run`이 고정 주소를 쓰지 않거나 다른 주소를 받으면 pg_hba의 /32 규칙에 걸리지 않아 거부된다(scram 비밀번호와 별개의 두 번째 장치).
   - **새 권고 S7:** 서브넷에 `ip_range`가 없어 고정 주소를 받지 않는 컨테이너(seaweedfs, 다시 만든 컨테이너)의 동적 할당이 .10·.11·.20~.22와 겹칠 수 있다.
     - 겹치면 고정 주소 서비스가 "주소 사용 중"으로 시작에 실패한다(가용성).
     - 동적 컨테이너가 그 주소를 쓰는 동안에는 pg_hba의 역할별 허용 대상이 된다(scram이 남아 있어 영향은 제한적).
     - 제안: `ipam.config`에 `ip_range: 172.31.250.128/25`를 넣어 동적 할당을 위쪽 절반으로 분리하고, 고정 주소는 .2~.127에 둔다. compose 검사에 단언 1건.

### 남은 권고(이전 것 중 미반영·후속)

| ID | 상태 |
|---|---|
| S2 | runbook(R55)과 실측(R56) 대기. smoke ⑥이 CI에서 0400·10001 경로를 검증한다 |
| S4 | pg_hba 초안은 R55 입력으로 넘어갔다. reject 줄과 외부 스캔 확인을 R55 done_when에 넣을 것 |
| S6-b | DB 쪽 환경 표식(운영 DB에서 publish-drafts 거부)은 미반영(권고 유지) |
| S7 | 새 권고(위) |
