# 환경변수 (back/api)

> 원천: back/api/openapi.json (커밋 c513d87). 환경변수는 openapi에 없고 `back/api/src/config.ts`의 zod 스키마(`loadConfig`)를 원천으로 했다.

API 서버는 시작할 때 `loadConfig(process.env)`로 아래 변수를 검증한다. 하나라도 잘못되면 변수 이름과 이유만 출력하고 시작하지 않는다(fail fast, 값은 출력하지 않는다). **비밀 값은 이 문서에 적지 않는다.** 비밀은 시크릿 저장소·`env.md`(커밋 금지)로만 주입한다. 이 파일 외에 서버 코드가 직접 읽는 환경변수는 없다.

`BZ_ENV`가 `production`이면 아래 "운영 제약"이 추가로 적용된다.

## 1. 서버·로그

| 이름 | 필수 | 기본값 | 형식·설명 |
|---|---|---|---|
| `BZ_ENV` | 아니오 | `development` | `development` \| `production` \| `test`. 운영 제약의 스위치 |
| `PORT` | 아니오 | `8080` | 1~65535 정수 |
| `HOST` | 아니오 | `127.0.0.1` | 바인드 주소 |
| `BZ_LOG_LEVEL` | 아니오 | `info` | `fatal` \| `error` \| `warn` \| `info` \| `debug` \| `trace` |

## 2. 데이터베이스

| 이름 | 필수 | 기본값 | 형식·설명 |
|---|---|---|---|
| `BZ_DB_URL_APP` | 운영 필수. 개발·테스트는 `BZ_DEV_PGLITE=1`이 아니면 필수 | 없음 | `bz_app` 역할로 로그인하는 접속 URL(URL 형식) |
| `BZ_DB_URL_CRYPTO` | 운영 필수 | 없음 | `bz_crypto` 역할 접속 URL. 민감 경로 전용 풀. 개발에서 비우면 `BZ_DB_URL_APP`을 같이 쓴다 |
| `BZ_DEV_PGLITE` | 아니오 | `0` | `0` \| `1`. 개발 전용: 인메모리 PGlite에 마이그레이션을 적용해 로컬 PostgreSQL 없이 띄운다 |
| `BZ_DEV_SEED` | 아니오 | `0` | `0` \| `1`. 개발 전용: `BZ_DEV_PGLITE=1`일 때만. `data/` 청구 양식과 '(개발용)' 가짜 보험사를 시드 |
| `BZ_MIGRATIONS_DIR` | 아니오 | 소스 실행 기준 `@bozone/db` 기본 위치 | 마이그레이션 SQL 디렉터리(개발 PGlite 경로가 읽음). 지정하면 디렉터리가 있어야 한다. 번들 실행에서는 주입 필요(R40) |
| `BZ_DATA_DIR` | 아니오 | 소스 실행 기준 저장소 루트 `data/` | 개발 시드가 `claim-templates`를 읽는 위치. 지정하면 디렉터리가 있어야 한다. 번들 실행에서는 주입 필요(R40) |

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
| `BZ_SMTP_SECURE` | 아니오 | `0` | `1`: 연결부터 TLS(465). `0`: STARTTLS(587). 운영에서 `0`이면 STARTTLS를 강제(`requireTLS`) |
| `BZ_SMTP_USER` | 아니오(운영 smtp는 필수) | 없음 | `BZ_SMTP_PASSWORD`와 둘 다 주거나 둘 다 비운다 |
| `BZ_SMTP_PASSWORD` | 아니오(운영 smtp는 필수) | 없음 | 위와 짝 |
| `BZ_MAIL_FROM` | `BZ_MAILER=smtp`일 때 필수 | 없음 | 보내는 주소. `이름 <addr@example.com>` 또는 주소만(줄바꿈 불가) |

## 7. 운영 제약 (`BZ_ENV=production`)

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

모든 모드에 적용되는 교차 제약:

- `BZ_DEV_SEED=1`은 `BZ_DEV_PGLITE=1`일 때만 허용.
- `BZ_ENV`가 `production`이 아니고 `BZ_DEV_PGLITE`가 `1`이 아니면 `BZ_DB_URL_APP` 필수.
- `BZ_MAILER=smtp`이면 `BZ_SMTP_HOST`·`BZ_MAIL_FROM` 필수, `BZ_SMTP_USER`·`BZ_SMTP_PASSWORD`는 짝으로만.
- `BZ_OBJECT_STORE=s3`이면 `BZ_S3_BUCKET` 필수, `BZ_S3_ACCESS_KEY_ID`·`BZ_S3_SECRET_ACCESS_KEY`는 짝으로만.

## 8. 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096). `back/api/src/config.ts` 기준 |
| 2026-11-22 | `BZ_DEVICE_CODE_PEPPER` 추가(D-053 T1-1, 운영 필수) |
