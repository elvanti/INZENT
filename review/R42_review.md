# R41-R1(S3 "없음" 판정)·R42(SMTP·Log 메일러) 검수

- 일자: 2026-11-21 / 검증자: reviewer. 대상: back/api 작업 트리(back/jobs 제외). 두 판정을 따로 낸다.
- 기준: plan/tasks.md R42 행과 done_when, D-048, review/R41_review.md R1.
- 메일 본문에 재설정·초대 토큰이 들어가므로 토큰 누출 경로를 중심으로 봤다.

## 판정

| TASK | 판정 | 차단 | 권고 |
|---|---|---|---|
| **R41-R1** | **PASS** | 0 | 1 |
| **R42** | **PASS** | 0 | 3(그중 M1은 오픈 전 필수 권고) |

## 실행 결과

| 명령 | 결과 |
|---|---|
| `npx vitest run back/api` | 37 passed, 2 skipped, 39 files. 테스트 257 passed, 3 skipped. 건너뛴 것은 MinIO·mailpit 실서버 테스트. exit 0 |
| `npx eslint back/api` / `pnpm --filter @bozone/api typecheck` | exit 0 / exit 0 |
| `pnpm --filter @bozone/api build` | 성공, `dist/server.js` **4.49MB**(R41 4.07MB, +0.42MB). 외부 정적 import는 argon2·pg 그대로(nodemailer는 번들 안) |
| 번들 실행 health(PGlite 개발, LogMailer) | **200** |
| 번들 실행, 운영 + smtp + 자격 증명 없음 | `설정 오류: BZ_SMTP_USER: 운영 SMTP 는 BZ_SMTP_USER·BZ_SMTP_PASSWORD 필수` |
| 번들 실행, 운영 + log | `설정 오류: BZ_MAILER: 운영에서 log 메일러 금지(토큰이 로그에 남음)` |
| 번들 실행, `BZ_MAIL_FROM`에 `\r\nBcc:` 삽입 | `설정 오류: BZ_MAIL_FROM: 메일 주소 형식` |
| STARTTLS 미지원 평문 SMTP 서버 재현(scratchpad/smtpprobe, nodemailer 10.3.1 직접) | `requireTLS=true`: 거부, **본문 미전송**. `requireTLS=false`: 평문으로 전송(개발 동작) |
| nodemailer 10.3.1 / @types/nodemailer 8.0.2 배포 시각(npm) | 2026-10-29 / 2026-09-15. lockfile 변경은 추가만(삭제 줄 0) |

## R41-R1

- `isNotFound`가 `NoSuchKey`·`NotFound` 이름만 "없음"으로 본다. `NoSuchBucket`과 이름 없는 404는 `ObjectStoreError`로 던진다. 테스트(s3.test.ts:45)가 고정한다. R41 R1이 해소됐다.
  - get: 버킷 설정 오류가 이제 다운로드 404로 숨지 않는다.
  - delete: S3는 없는 키 삭제에 204를 주므로 동작이 그대로다.
- **HeadObject의 한계(버킷이 없을 때도 본문 없는 404, 이름은 NotFound): 수용한다.**
  - 응답에 구분 정보가 없어 어댑터 수준에서는 고칠 수 없다.
  - 영향은 `exists`를 쓰는 claimDocumentReady의 "업로드 안 됨" 409뿐이다.
  - 같은 버킷 설정 오류면 put·get이 먼저 던지므로 오래 숨지 않는다.
- 권고 R1-a: 시작할 때 `HeadBucket` 한 번으로 버킷 존재·권한을 확인한다(fail fast). 그러면 이 한계가 운영에서 의미를 잃는다. R43이나 P5 health 확장 때 넣는다.

## R42

### 1. 운영 TLS 강제

- `smtpOptions`: `secure = SECURE==='1'`, `requireTLS = BZ_ENV==='production' && SECURE!=='1'`.
  - 운영에서는 465 TLS이거나 STARTTLS가 필수다. 개발에서는 기회적 STARTTLS다(nodemailer 기본).
  - **운영 판정은 BZ_ENV로 한다.** config.test.ts:104–112가 세 조합을 고정한다.
- 재현: STARTTLS를 광고하지 않는 서버에 `requireTLS=true`로 보내면 실패하고 본문이 서버에 닿지 않는다. 다운그레이드 중간자 공격(STARTTLS 제거)에 평문으로 떨어지지 않는다.
- `tls` 옵션을 넘기지 않으므로 **`rejectUnauthorized` 기본값(true)이 유지된다.** `ignoreTLS`도 쓰지 않는다.
- 참고: `SECURE=1`인데 포트가 587인 것 같은 잘못된 조합은 검증하지 않는다. 연결이 실패할 뿐 누출은 없다.
- 참고: BZ_ENV가 production이 아닌 공유 스테이징(N51)이 실제 SES를 쓰면 TLS가 강제되지 않는다. 스테이징도 production으로 돌리거나, `requireTLS`를 "host가 localhost가 아니면"으로 넓히는 것을 검토할 것.

### 2. 토큰 누출 경로

| 경로 | 판정 |
|---|---|
| 어댑터 오류 | `MailerError`는 코드·응답 코드만 담고 `cause`·`response`(서버 응답 원문)·수신자·본문을 버린다. 테스트(smtp.test.ts:33)가 메시지와 속성에 토큰이 없음을 고정한다 |
| nodemailer 로그 | `logger: false`, `debug: false`. 테스트(:68)가 보내는 동안 콘솔 출력 0을 고정한다 |
| LogMailer | config 거부와 생성자 거부의 이중 장치(번들 실행·테스트 :94 확인) |
| 헤더 주입 | `to`·`subject`에 줄바꿈이 있으면 거부(테스트 :61). `from`은 config 정규식이 줄바꿈을 거부(실행 확인). 본문은 자유 |
| Fastify 요청 로그 | 재설정·초대 링크 토큰은 `#token=` fragment라 서버로 오지 않는다. 확인 요청의 토큰은 본문에 있고, 요청 로그는 method·path만 남긴다. 기존 log-leak 테스트가 통과한다 |
| 오류 핸들러·미처리 예외 | `mailer.send`는 두 곳(auth/routes.ts:370, tenants/routes.ts:273) 모두 `await`한다. 실패하면 `MailerError`가 오류 핸들러로 가고 500이 된다. 메시지·스택에 토큰이 없고 `cause`도 없어서, 로거가 직렬화해도 토큰이 나가지 않는다 |
| **놓친 경로: 계정 존재 여부(토큰 아님)** | 아래 M1 |

**M1(권고 높음, 오픈 전 필수): 비밀번호 재설정 요청의 계정 열거.**
- `passwordResetRequest`(auth/routes.ts:369–374)는 계정이 있을 때만 `await deps.mailer.send(...)`한다.
- LogMailer에서는 차이가 무시할 수준이었지만, 실제 SMTP(SES)는 왕복에 수백 ms가 걸린다. 그래서 다음 두 신호로 계정 존재 여부가 드러난다.
  - ① 응답 시간 차이
  - ② SMTP 장애나 일시 오류 때 **있는 계정만 500**, 없는 계정은 202
- 속도 제한(IP·이메일당)이 있어도 표적 확인에는 충분하다.
- R42가 이 경로를 처음 실효화하므로 여기서 지적한다.
- 수정: 발송을 응답과 분리한다.
  - 최소: `void deps.mailer.send(...).catch(e => req.log.warn({ code: e.code }, …))`
  - 정식: outbox
  - 그리고 두 경우 모두 즉시 202. 테스트 1건(SMTP가 실패해도 202, 계정 유무로 응답이 같다)을 추가한다.
- 초대(tenants)는 owner·admin만 호출하므로 열거 위험이 없다. 다만 초대 행을 커밋한 뒤 메일이 실패하면 500이 되고 행은 남는다. 재발송 경로가 있는지 확인할 것(참고).

### 3. 운영 config 규칙

- 운영 + smtp + USER·PASSWORD 없음: 거부(실행 확인).
- smtp면 HOST·FROM 필수이고, USER·PASSWORD는 둘 다 주거나 둘 다 비운다.
- 운영에서 `BZ_MAILER` 미지정은 거부한다.
- **맞다.** SES SMTP는 자격 증명이 필수라 운영 규칙과 일치한다.

### 4. 의존성

- nodemailer 10.3.1 정확 고정이고 배포 후 23일 지났다. 운영 의존성 중 전이 의존이 0인 패키지라 공급망 표면이 작다.
- @types/nodemailer는 devDependency다.
- 번들 +0.42MB는 영향이 작다. R40 R2대로 `pnpm deploy --prod`면 node_modules에도 한 벌 더 들어간다.

## 권고

| ID | 심각도 | 위치 | 문제 | 제안 |
|---|---|---|---|---|
| R42-M1 | 권고(높음, 오픈 전) | auth/routes.ts:369–375 | 재설정 요청에서 SMTP 발송을 계정이 있을 때만 `await`한다. 응답 시간·500 여부로 계정 열거가 된다 | 발송을 응답과 분리(fire-and-forget + 경고 로그, 또는 outbox)하고 항상 202. 테스트 추가 |
| R42-M2 | 권고 | server.ts `smtpOptions` | TLS 강제가 `BZ_ENV==='production'`일 때만이다. 실제 SES를 쓰는 비운영 환경(스테이징)은 평문 다운그레이드가 가능하다 | 스테이징 운용 방침(N51)에 맞춰 "localhost 외 호스트면 requireTLS"로 넓히거나, 스테이징을 production 모드로 돌리도록 문서화 |
| R42-M3 | 참고 | SmtpMailer | `to`의 쉼표(다중 수신자)는 어댑터가 막지 않는다. 지금은 호출부의 zod Email 검증이 막는다 | 경계 방어로 단일 주소 검사를 추가할 수 있다(낮음) |
| R41-R1-a | 권고 | server.ts 시작 | HeadObject의 버킷 없음·키 없음 구분 불가 한계 | 시작할 때 HeadBucket 확인(fail fast) |

## 검증하지 못한 것

- 실제 SES·mailpit 전송(`smtp-mailpit.test.ts` 미실행). TLS 거부는 nodemailer 직접 재현(평문 가짜 서버)으로만 확인했다.
- M1의 실제 시간 차이 측정(실 SMTP 없음). 코드 대조로 판정했다.
