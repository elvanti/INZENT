# 환경변수 (back/api)

> 원천: back/api/openapi.json (커밋 c513d87). 환경변수는 openapi에 없고 `back/api/src/config.ts`의 zod 스키마(`loadConfig`)를 원천으로 했다.

API 서버는 시작할 때 `loadConfig(process.env)`로 아래 변수를 검증한다. 하나라도 잘못되면 변수 이름과 이유만 출력하고 시작하지 않는다(fail fast, 값은 출력하지 않는다). **비밀 값은 이 문서에 적지 않는다.** 비밀은 시크릿 저장소·`env.md`(커밋 금지)로만 주입한다. 이 파일 외에 서버 코드가 직접 읽는 환경변수는 없다.

`BZ_ENV`가 `production` 또는 `staging`이면 아래 "운영 제약"(§7)이 추가로 적용된다. `staging`의 예외는 §7 끝에 있다.

## 1. 서버·로그

| 이름 | 필수 | 기본값 | 형식·설명 |
|---|---|---|---|
| `BZ_ENV` | 아니오(compose 는 필수) | `development` | `development` \| `staging` \| `production` \| `test`. 운영 제약의 스위치. `staging`(공개 스테이징, R52-S1)은 `production`과 같은 제약을 쓰고 예외는 셋뿐이다(§7). 그 밖의 값(오타)은 시작 거부 |
| `PORT` | 아니오 | `8080` | 1~65535 정수 |
| `HOST` | 아니오 | `127.0.0.1` | 바인드 주소 |
| `BZ_TRUST_PROXY_ALLOW_PUBLIC` | 아니오 | `0` | `1` 이면 공인 대역 CIDR 도 신뢰 프록시로 받는다(프록시가 다른 호스트에 있을 때만) |
| `BZ_LOG_LEVEL` | 아니오 | `info` | `fatal` \| `error` \| `warn` \| `info` \| `debug` \| `trace` |
| `BZ_TRUST_PROXY_CIDRS` | 운영 필수(직접 노출이면 `none`) | 빈 값 | 쉼표로 구분한 CIDR(예: `172.30.0.0/24`) 또는 `none`. 사설·루프백·링크로컬 대역만, 접두 길이 IPv4 `/8`·IPv6 `/32` 이상(`0.0.0.0/0`·`::/0` 거부). 운영에서 비우면 시작 실패(모든 요청이 nginx IP 로 묶여 속도 제한 키가 하나가 되므로). 이 대역에서 온 연결만 `X-Forwarded-For`를 따른다(오른쪽부터 신뢰 대역이 아닌 첫 주소가 클라이언트 IP). 비우면 XFF를 믿지 않는다. 맨 주소·`true`·홉 수는 받지 않는다(R45). 이 값 하나가 감사 체인·세션·비밀번호 재설정·대면 서명 증빙·속도 제한의 IP를 정한다 |

**프록시(nginx, R51) 요건** — `BZ_TRUST_PROXY_CIDRS`가 안전하려면 앞단이 다음을 지켜야 한다. 구현은 `front/nginx/default.conf`(이미지 `front/Dockerfile`)다.

요청 흐름(스테이징 `bozone.subpa.kr`, 서버 작업 폴더 `/srv/bozone`):

```
클라이언트 ─TLS─▶ 호스트 Caddy(80·443) ─▶ web 컨테이너 nginx(127.0.0.1:<포트>에만 게시, 컨테이너 8080) ─▶ api 컨테이너(미게시, 8080)
```

- **nginx가 실제 클라이언트 IP를 복원한다.**
  - 앞단 Caddy에서 게시 포트로 들어온 연결은 컨테이너 안에서 compose 게이트웨이 주소(고정 서브넷 `172.31.250.0/24`의 `172.31.250.1`, R52)로 보인다.
  - 그래서 nginx는 `set_real_ip_from 172.31.250.1; real_ip_header X-Forwarded-For; real_ip_recursive on;`으로 그 게이트웨이만 믿고 `$remote_addr`를 클라이언트 IP로 바꾼다.
  - **전제:** Caddy `reverse_proxy`에 `trusted_proxies`를 두지 않는다. 그러면 Caddy는 인터넷 클라이언트가 보낸 X-Forwarded-For를 버리고 자기가 본 클라이언트 IP로 바꿔 넣는다. 이 설정을 바꾸면(Caddy 앞에 또 프록시를 두는 등) nginx 설정도 다시 판단한다.
  - 호스트의 다른 프로세스도 게이트웨이 주소로 보이므로 호스트는 신뢰 경계 안이다.
  - compose 서브넷을 바꾸면 `set_real_ip_from`도 함께 바꾼다.
  - 게시 포트를 거친 연결의 출발 주소가 정말 게이트웨이인지(docker-proxy 사용 여부에 따라 다르다)는 R52·R56에서 접근 로그로 확인한다(**미검증**).
- **직접 노출 구성**(Caddy 없이 nginx가 인터넷 연결을 바로 받는 경우)에서는 `set_real_ip_from` 줄을 지운다. 남기면 게이트웨이를 거쳐 온 외부 연결의 XFF를 믿게 되어 IP를 위조할 수 있다.
- `proxy_set_header X-Forwarded-For $remote_addr;` — **덮어쓴다**(`$proxy_add_x_forwarded_for`로 덧붙이지 않는다). 클라이언트 체인은 버리고, 위에서 복원한 클라이언트 IP 하나만 넘긴다. 덧붙이는 설정이어도 API는 오른쪽(nginx가 넣은 값)만 쓰지만, 로그·다른 소비자를 위해 덮어쓴다.
- `proxy_set_header X-Real-IP $remote_addr;` — 참고용. API는 `X-Real-IP`를 읽지 않는다.
- `X-Forwarded-Host`·`X-Forwarded-Proto`는 클라이언트 값을 넘기지 않는다.
  - nginx 설정: `X-Forwarded-Host $host`, `X-Forwarded-Proto https`(고정, TLS는 Caddy가 끝낸다), `Forwarded ""`(제거).
  - `$host`는 Caddy가 사이트 주소로 매칭한 Host 값이다.
  - API는 `req.hostname`·`req.protocol`을 쓰지 않고(lint `no-restricted-properties`), 링크·Origin은 `BZ_WEB_BASE_URL`·`BZ_ALLOWED_ORIGINS`로 만든다.
- API 쪽 방어: 신뢰 프록시가 넘긴 클라이언트 주소가 IP 가 아니면 연결 주소로 대체하고 경고한다. 신뢰 대역 밖 상대가 보낸 XFF 는 무시하고 표식만 로그에 남긴다(값은 남기지 않는다).
- compose 네트워크 subnet을 고정하고(`172.31.250.0/24`, R52) nginx(web) 주소를 `172.31.250.10`으로 고정해 `BZ_TRUST_PROXY_CIDRS=172.31.250.10/32`로 준다(B-1: 망 전체를 믿으면 같은 망의 다른 컨테이너가 XFF 를 위조할 수 있다). api 포트는 외부에 게시하지 않는다(nginx만 127.0.0.1에 게시). 그래야 신뢰 대역 밖에서 api에 직접 닿는 연결이 없다.
- CORS는 허용하지 않는다(D-043 같은 출처). nginx도 `Access-Control-Allow-*`를 붙이지 않는다.
- **그 밖의 nginx 설정**
  - 업로드 한도: `client_max_body_size 20m`(api `FILE_MAX_BYTES` 20MiB와 같다).
  - 캐시: `/assets/`·`workbox-*.js`는 1년 `immutable`이다. `index.html`·`sw.js`·`registerSW.js`·`manifest.webmanifest`와 SPA 폴백은 `no-cache`, `/v1/` 응답은 `no-store`다.
  - `/v1/` 응답은 gzip으로 압축하지 않는다.
  - `server_tokens off`.
  - api 주소는 docker 내장 DNS(`127.0.0.11`)로 요청 때 다시 푼다.
- **보안 헤더**
  - `front/nginx/security-headers.conf`는 `front/web/security-headers.json`에서 생성한 파일이다. 손으로 고치지 않는다.
  - 다시 만들기: `node tooling/csp-check/nginx-headers.mjs --write front/nginx/security-headers.conf front/web/security-headers.json`
  - 일치 검사: `--check` 옵션과 `tooling/csp-check/nginx-headers.test.mjs`, 그리고 이미지 빌드 단계.
  - `{API_ORIGIN}`은 같은 출처라 빈 값이다.
  - HSTS는 json 값(2년, includeSubDomains)을 그대로 쓴다. 스테이징 하위 도메인에서도 Caddy가 항상 HTTPS를 제공하므로 짧게 덮어쓰지 않는다.
  - Caddy에서 같은 헤더를 또 붙이지 않는다(중복 헤더 방지).

## 2. 데이터베이스

| 이름 | 필수 | 기본값 | 형식·설명 |
|---|---|---|---|
| `BZ_DB_URL_APP` | 운영 필수. 개발·테스트는 `BZ_DEV_PGLITE=1`이 아니면 필수 | 없음 | `bz_app` 역할로 로그인하는 접속 URL(URL 형식) |
| `BZ_DB_URL_CRYPTO` | 운영 필수 | 없음 | `bz_crypto` 역할 접속 URL. 민감 경로 전용 풀. 개발에서 비우면 `BZ_DB_URL_APP`을 같이 쓴다 |
| `BZ_DEV_PGLITE` | 아니오 | `0` | `0` \| `1`. 개발 전용: 인메모리 PGlite에 마이그레이션을 적용해 로컬 PostgreSQL 없이 띄운다 |
| `BZ_DEV_SEED` | 아니오 | `0` | `0` \| `1`. 개발 전용: `BZ_DEV_PGLITE=1`일 때만. `data/` 청구 양식과 '(개발용)' 가짜 보험사를 시드. 가짜 보험사 3곳에는 실제 원본 배치(삼성화재·삼성생명·DB손보, 각 손해·생명과 치아)를 붙인다 — 원본 PDF 까지 보려면 `BZ_FORMS_DIR=<저장소>/data/claim-forms/_base` |
| `BZ_MIGRATIONS_DIR` | 아니오 | 소스 실행 기준 `@bozone/db` 기본 위치 | 마이그레이션 SQL 디렉터리(개발 PGlite 경로가 읽음). 지정하면 디렉터리가 있어야 한다. 번들 실행에서는 주입 필요(R40) |
| `BZ_DATA_DIR` | 아니오 | 소스 실행 기준 저장소 루트 `data/` | 개발 시드가 `claim-templates`를 읽는 위치. 지정하면 디렉터리가 있어야 한다. 번들 실행에서는 주입 필요(R40) |
| `BZ_FORMS_DIR` | 아니오 | 없음 | 보험사 원본 청구서·치과치료확인서 PDF 폴더(저장소 밖, 제3자 공개 서식). 하위 폴더까지 훑어 내용 sha256 이 양식 배치(`ref.claim_form_layout.base_pdf_sha256`)와 같은 파일만 `GET /v1/claim-form-layouts/:id/pdf` 로 내준다(파일 이름 무관, 처음 요청 때 색인 — 파일을 바꾸면 재시작). 지정하면 디렉터리가 있어야 한다. 없으면 청구서는 자체 서식으로만 만든다 |

커넥션 풀 크기는 코드 상수다(app 10, crypto 4). 환경변수로 바꿀 수 없다.

## 3. 비밀·키 (값은 적지 않음)

`BZ_JWT_SECRET`·`BZ_PEPPER`·`BZ_TOTP_KEY`는 필수이며 기본값이 없다. `BZ_DEVICE_CODE_PEPPER`는 운영에서만 필수다. base64url 문자열(`^[A-Za-z0-9_-]+={0,2}$`)을 디코드한 바이트 길이로 검증한다.

| 이름 | 필수 | 기본값 | 검증 | 용도 |
|---|---|---|---|---|
| `BZ_JWT_SECRET` | 예 | 없음 | 32바이트 이상 | access·mfa 토큰 서명 키 |
| `BZ_PEPPER` | 예 | 없음 | 32바이트 이상 | 백업 코드 HMAC 페퍼 |
| `BZ_DEVICE_CODE_PEPPER` | 운영 필수 | 개발·테스트: 비우면 `BZ_PEPPER`에서 용도별 HMAC으로 파생 | 32바이트 이상 | 기기 등록 6자리 코드 HMAC 페퍼(D-053 T1-1). 코드 해시 = HMAC-SHA256(페퍼, 라벨 ‖ user_id ‖ 새 기기 공개키 sha256 ‖ 코드). 바꾸면 진행 중인 등록 코드만 무효가 된다(10분 수명) |
| `BZ_TOTP_KEY` | 예 | 없음 | 정확히 32바이트 | TOTP 시크릿 봉투 키(LocalKeyProvider). 운영 KMS 어댑터가 생기기 전까지 사용 |
| `BZ_TOTP_KMS_VERSION` | 아니오 | `1` | 1 이상 정수 | TOTP 시크릿 키 버전(`ref.kms_key_version.id`, active) |
| `BZ_KEK_PROVIDER` | 아니오(SE-03: 아직 데이터 경로 미연결) | 없음 | `local` \| `aws-kms` | 테넌트 DEK·색인 키의 KEK(D-060 ②). `production`에서 `local`이면 시작 거부(M2) |
| `BZ_KEK_LOCAL_KEY` | `BZ_KEK_PROVIDER=local`일 때 필수 | 없음 | 정확히 32바이트 | 로컬 마스터키(로컬·CI·스테이징). `_FILE` 주입. `production`에서는 주기만 해도 시작 거부 |
| `BZ_KMS_KEY_ID` | `BZ_KEK_PROVIDER=aws-kms`일 때 필수 | 없음 | 문자열 | KMS 대칭 키 ARN(또는 alias ARN) |
| `BZ_KMS_REGION` | 아니오 | `ap-northeast-2` | 리전 | KMS 리전 |
| `BZ_KMS_ACCESS_KEY_ID` | 아니오 | 없음 | `BZ_KMS_SECRET_ACCESS_KEY`와 짝 | KMS 자격 증명(`_FILE`). 둘 다 없으면 SDK 기본 체인 |
| `BZ_KMS_SECRET_ACCESS_KEY` | 아니오 | 없음 | 위와 짝 | 위와 같음 |

## 4. 웹 출처

| 이름 | 필수 | 기본값 | 형식·설명 |
|---|---|---|---|
| `BZ_WEB_BASE_URL` | 예 | 없음 | URL. 재설정·초대 메일 링크의 웹 주소(예: `https://app.example.com`) |
| `BZ_ALLOWED_ORIGINS` | 예 | 없음 | 쉼표로 구분한 출처 목록(공백 제거, 빈 항목 무시). `refresh`·`logout`의 `Origin` 검사(CSRF)에만 쓴다. API는 CORS 헤더를 내지 않는다(같은 출처 프록시, D-043) |

## 5. 파일 저장소 (D-047)

| 이름 | 필수 | 기본값 | 형식·설명 |
|---|---|---|---|
| `BZ_OBJECT_STORE` | 아니오 | `fs` | `fs` \| `s3` |
| `BZ_OBJECT_DIR` | 아니오 | `.data/objects` | `fs`일 때 암호문 파일 저장 폴더 |
| `BZ_S3_BUCKET` | `BZ_OBJECT_STORE=s3`일 때 필수 | 없음 | 버킷 이름 |
| `BZ_S3_REGION` | 아니오 | `ap-northeast-2` | 리전 |
| `BZ_S3_ENDPOINT` | 아니오 | 없음 | URL. MinIO 등 S3 호환 엔드포인트 |
| `BZ_S3_FORCE_PATH_STYLE` | 아니오 | `0` | `0` \| `1`. path-style 주소(MinIO는 `1`) |
| `BZ_S3_ACCESS_KEY_ID` | 아니오 | 없음 | `BZ_S3_SECRET_ACCESS_KEY`와 둘 다 주거나 둘 다 비운다. 둘 다 없으면 SDK 기본 자격 증명 체인(인스턴스 역할 등) |
| `BZ_S3_SECRET_ACCESS_KEY` | 아니오 | 없음 | 위와 짝 |

## 6. 메일 (D-048)

| 이름 | 필수 | 기본값 | 형식·설명 |
|---|---|---|---|
| `BZ_MAILER` | 운영 필수 | 개발: 미지정이면 LogMailer | `log` \| `smtp`. `log`는 본문·링크 토큰을 콘솔에 찍는 개발 전용 |
| `BZ_SMTP_HOST` | `BZ_MAILER=smtp`일 때 필수 | 없음 | SMTP 호스트 |
| `BZ_SMTP_PORT` | 아니오 | `587` | 1~65535 |
| `BZ_SMTP_SECURE` | 아니오 | `0` | `1`: 연결부터 TLS(465). `0`: STARTTLS(587). STARTTLS 강제 여부는 `BZ_SMTP_REQUIRE_TLS` |
| `BZ_SMTP_REQUIRE_TLS` | 아니오 | `1` | `0` \| `1`. `1`이면 `BZ_SMTP_SECURE=0`일 때 STARTTLS 필수(`requireTLS`, 실패하면 보내지 않음). `0`은 `development`·`test`·`staging`이면서 `BZ_SMTP_HOST`가 loopback(`localhost`·`127.0.0.1`·`::1`, mailpit)일 때만 허용(R42-M2·R52-S1). `production`은 불가 |
| `BZ_SMTP_USER` | 아니오(운영 smtp는 필수) | 없음 | `BZ_SMTP_PASSWORD`와 둘 다 주거나 둘 다 비운다 |
| `BZ_SMTP_PASSWORD` | 아니오(운영 smtp는 필수) | 없음 | 위와 짝 |
| `BZ_MAIL_FROM` | `BZ_MAILER=smtp`일 때 필수 | 없음 | 보내는 주소. `이름 <addr@example.com>` 또는 주소만(줄바꿈 불가) |

## 7. 운영 제약 (`BZ_ENV=production`·`staging`)

아래를 어기면 서버가 시작되지 않는다.

| 제약 | 위반 예 | 오류 변수 |
|---|---|---|
| PGlite 금지 | `BZ_DEV_PGLITE=1` | `BZ_DEV_PGLITE` |
| 개발 시드 금지 | `BZ_DEV_SEED=1` | `BZ_DEV_SEED` |
| fs 파일 저장소 금지(베타 전용, D-047) — `s3` 사용 | `BZ_OBJECT_STORE=fs`(기본값 포함) | `BZ_OBJECT_STORE` |
| DB 접속 URL 둘 다 필수 | `BZ_DB_URL_APP`·`BZ_DB_URL_CRYPTO` 중 하나라도 없음 | `BZ_DB_URL_APP` |
| log 메일러 금지(토큰이 로그에 남음) | `BZ_MAILER=log` | `BZ_MAILER` |
| 메일러 지정 필수 | `BZ_MAILER` 미지정(= `smtp` 필수) | `BZ_MAILER` |
| 운영 SMTP 자격 증명 필수 | `smtp`인데 `BZ_SMTP_USER`·`BZ_SMTP_PASSWORD` 없음 | `BZ_SMTP_USER` |
| 허용 출처는 https만 | `BZ_ALLOWED_ORIGINS`에 `http://...` | `BZ_ALLOWED_ORIGINS` |
| 기기 등록 코드 페퍼 필수 | `BZ_DEVICE_CODE_PEPPER` 없음 | `BZ_DEVICE_CODE_PEPPER` |
| SMTP TLS 강제를 끌 수 없음 | `BZ_SMTP_REQUIRE_TLS=0`(loopback 호스트여도) | `BZ_SMTP_REQUIRE_TLS` |
| 로컬 마스터키 KEK 금지(`production`만, D-060 M2) | `BZ_KEK_PROVIDER=local` 또는 `BZ_KEK_LOCAL_KEY` 지정 | `BZ_KEK_PROVIDER` |
| 마이그레이터 URL 금지(일회성 배포 작업 전용, R44-S1) | api 에 `BZ_DB_URL_MIGRATOR` 또는 `BZ_DB_URL_MIGRATOR_FILE` 지정. 비운영에서는 경고만 | `BZ_DB_URL_MIGRATOR` |

`staging` 예외(R52-S1, 이 넷 말고는 `production`과 같다. `back/api/test/env-staging.test.ts`가 고정):

1. `BZ_SMTP_HOST`가 loopback(같은 네트워크 이름공간의 mailpit)이면 `BZ_SMTP_REQUIRE_TLS=0` 허용.
2. 같은 조건에서 SMTP 자격 증명(`BZ_SMTP_USER`·`BZ_SMTP_PASSWORD`) 생략 허용. loopback 이 아닌 호스트는 `staging`에서도 둘 다 필수.
3. jobs `seed:import --publish-drafts` 허용(`BZ_ENV`가 `development`·`staging`·`test`로 명시됐을 때만. 미설정·`production` 거부, `jobs --help`).
4. 로컬 마스터키 KEK(`BZ_KEK_PROVIDER=local`) 허용(D-060 K1, 합성 데이터 전용).

가드 판정은 코드에서 `isProdLike(BZ_ENV)` 하나로 한다(`production` 직접 비교 금지). `LogMailer`는 `development`·`test`에서만 만들어진다.

모든 모드에 적용되는 교차 제약:

- `BZ_DEV_SEED=1`은 `BZ_DEV_PGLITE=1`일 때만 허용.
- `BZ_ENV`가 `production`·`staging`이 아니고 `BZ_DEV_PGLITE`가 `1`이 아니면 `BZ_DB_URL_APP` 필수.
- `BZ_MAILER=smtp`이면 `BZ_SMTP_HOST`·`BZ_MAIL_FROM` 필수, `BZ_SMTP_USER`·`BZ_SMTP_PASSWORD`는 짝으로만.
- `BZ_SMTP_REQUIRE_TLS=0`은 `production`이 아닌 모드 + loopback 호스트에서만(위 §6).
- `BZ_OBJECT_STORE=s3`이면 `BZ_S3_BUCKET` 필수, `BZ_S3_ACCESS_KEY_ID`·`BZ_S3_SECRET_ACCESS_KEY`는 짝으로만.
- `BZ_KEK_PROVIDER=local`이면 `BZ_KEK_LOCAL_KEY`, `aws-kms`이면 `BZ_KMS_KEY_ID` 필수. `BZ_KMS_ACCESS_KEY_ID`·`BZ_KMS_SECRET_ACCESS_KEY`는 짝으로만.

## 8. 비밀 파일 주입 (`<이름>_FILE`, R43)

아래 비밀은 값 대신 **파일 경로**를 `<이름>_FILE`로 줄 수 있다(컨테이너 비밀 마운트용). 서버는 시작할 때 파일을 읽어 `<이름>`으로 채운 뒤 위 표의 검증(길이·형식·운영 필수)을 똑같이 적용한다.

- 대상: `BZ_JWT_SECRET`, `BZ_PEPPER`, `BZ_DEVICE_CODE_PEPPER`, `BZ_TOTP_KEY`, `BZ_DB_URL_APP`, `BZ_DB_URL_CRYPTO`, `BZ_SMTP_PASSWORD`, `BZ_S3_ACCESS_KEY_ID`, `BZ_S3_SECRET_ACCESS_KEY`, `BZ_KEK_LOCAL_KEY`, `BZ_KMS_ACCESS_KEY_ID`, `BZ_KMS_SECRET_ACCESS_KEY`. (back/jobs 는 `BZ_DB_URL_MIGRATOR`·`BZ_DB_URL_JOBS`)
- 같은 변수를 env 와 `_FILE` 로 **동시에 주면 시작 실패**(어느 값이 쓰였는지 모호해지므로).
- 파일 끝의 줄바꿈(`\n`·`\r\n`, 여러 개)만 뗀다. 그 밖의 공백은 값의 일부다. 빈 파일·읽을 수 없는 파일은 시작 실패.
- 파일이 group·other 에 열려 있으면(권한 `& 077`) **경고만** 한다(시작은 계속). 컨테이너 비밀 마운트가 0444 로 보이는 경우가 있어서다. 호스트 원본은 0400 으로 둔다.
- 오류·경고에는 변수 이름·파일 경로·권한만 나오고 **내용은 나오지 않는다**(log-leak 테스트).
- S3 자격 증명은 Lightsail(D-044)에 인스턴스 역할이 없을 수 있으므로 운영 기본은 `_FILE` 주입이다(R41-R3).

## 9. 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096). `back/api/src/config.ts` 기준 |
| 2026-11-22 | `BZ_DEVICE_CODE_PEPPER` 추가(D-053 T1-1, 운영 필수) |
| 2026-11-22 | `BZ_SMTP_REQUIRE_TLS`(R42-M2), 비밀 파일 주입 §8(R43), 운영 마이그레이터 URL 거부(R44-S1) |
| 2026-11-23 | `BZ_TRUST_PROXY_CIDRS`(R45), 프록시 요건 |
