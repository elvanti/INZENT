# R42-M1(재설정 메일 열거)·R42-M2+R43★(TLS 강제, 비밀 파일 주입) 검수 — 반박 검토 겸함

- 일자: 2026-11-22 / 검증자: reviewer. 대상: back/api·back/jobs 미커밋 작업 트리(R14 파일 제외).
- 기준: plan/tasks.md P4 R43 행, review/R42_review.md M1·M2, review/R41_review.md R3, review/R44_review.md S1.

## 판정

| TASK | 판정 | 차단 | 권고 |
|---|---|---|---|
| **R42-M1** | **PASS** | 0 | 1(참고) |
| **R42-M2 + R43** | **PASS** | 0 | 3 |

## 실행 결과

| 명령 | 결과 |
|---|---|
| `npx vitest run back/api back/jobs` | 첫 실행: 45 files, 293 passed, **3 failed**, 4 skipped. 실패 3건은 `jobs cli.test S3`, `characterize/claim-files reorder`, `characterize/signing 잠긴 링크`. 부하 load 5.6(다른 세션 동시 실행) 상태였다 |
| 실패 3개 파일 단독 재실행 | **3 files, 52 passed.** 코드 회귀가 아니라 부하 아래 불안정(시간 초과)으로 판정. CI 통과로 다시 확인할 것(참고) |
| `pnpm lint` / `pnpm typecheck` | 통과 / 통과 |
| `pnpm --filter @bozone/api build` | 성공, 4.49MB |
| 번들 실행, `BZ_JWT_SECRET_FILE`(0644, 끝 줄바꿈 포함)로 주입 | `/v1/health` **200**. 경고 1줄 `BZ_JWT_SECRET_FILE: 권한 0644 … 0400 을 권한다`. **출력에 비밀 값 0회** |
| 번들 실행, env와 파일 동시 | `설정 오류: BZ_JWT_SECRET: env 와 BZ_JWT_SECRET_FILE 을 동시에 지정할 수 없다` |
| 번들 실행, 형식이 틀린 비밀 파일 | `설정 오류: BZ_JWT_SECRET: Invalid string: must match pattern …`. **파일 내용 노출 0회** |
| 번들 실행, 운영 + `BZ_DB_URL_MIGRATOR` | `BZ_DB_URL_MIGRATOR: api 에 주지 않는다 — 일회성 배포 작업 … 전용(R44-S1)` |

## R42-M1

- `void deps.mailer.send(...).catch(e => req.log.warn({ mailErrorCode }, …))`로 응답과 발송을 분리했다. 항상 즉시 202를 준다.
- 테스트(password-reset-enum.test.ts)가 다음을 고정한다.
  - 계정 있음·없음 × 발송 성공·실패의 상태·본문·content-type이 모두 같다.
  - 발송이 끝나지 않아도(hang) 202가 먼저 온다.
  - 메일은 실제 계정에만 간다.
- **남은 신호:**
  - DB 조회·토큰 행 INSERT의 차이는 같은 트랜잭션 안의 ms 단위다. SMTP 왕복(수백 ms)보다 몇 자릿수 작아 실용적 신호가 아니다.
  - rate limit은 이메일 키로 DB 조회 **전**에 걸리므로 계정 유무와 무관하다.
  - audit은 두 경우 모두 1행이다(`outcome`만 다르고 외부에 안 보인다).
  - 실패 경고 로그는 서버 내부에만 있고 응답에 영향이 없다.
  - 외부에서 관측할 수 있는 신호는 남지 않는다.
- **unhandled rejection 없음.** `.catch`가 붙어 있다. SmtpMailer·LogMailer의 `send`는 `async`라 헤더 검사 실패도 동기 throw가 아니라 거부된 promise가 된다. 로그에는 오류 코드만 남고 수신자·토큰·원문은 없다.
- **초대의 await 유지: 맞다.** 호출자는 owner·admin(인증·권한 필요)이고, 응답이 피초대자 계정 유무에 따라 달라지지 않는다. 실패하면 초대자에게 500으로 알리는 편이 운영상 낫다.
- 참고: 응답 뒤 프로세스가 끝나면 진행 중인 재설정 메일이 유실된다(주석에 명시). 사용자가 재요청하면 되므로 수용한다. 영속 재시도는 outbox(R46) 때 다룬다.

## R42-M2 + R43 (반박 검토)

### TLS (M2)

- `BZ_SMTP_REQUIRE_TLS` 기본값은 1이고, `requireTLS = SECURE!=='1' && REQUIRE_TLS==='1'`다. BZ_ENV와 무관하게 강제되므로 R42-M2(스테이징이 실제 SES를 쓸 때의 다운그레이드)가 해소됐다.
- 0은 "운영이 아니고 host가 localhost·127.0.0.1·::1"일 때만 허용한다. mailpit 테스트·CI(127.0.0.1)와 맞다.
- 참고: 개발 compose에서 mailpit을 서비스 이름(`mailpit`)으로 부르면 loopback이 아니라 거부된다. 그때는 mailpit에 TLS를 켜거나 허용 목록 정책을 정한다(P5 개발 compose 설계 때).

### 비밀 파일 주입 (R43)

| 반박 질문 | 판정 |
|---|---|
| 비밀 내용이 새는 경로 | **없음.** 오류·경고에는 변수 이름·파일 경로·errno·권한만 있다. zod 4의 regex·url 오류 메시지는 입력값을 넣지 않는다(실행 확인: 내용 노출 0). 읽은 값은 env **사본**에만 넣고 `process.env`에 되돌리지 않는다. 자식 프로세스·`/proc/<pid>/environ`으로도 새지 않는다(env로 직접 준 비밀은 원래대로 남는다). 예외는 Error 메시지 하나뿐이고 `cause`가 없다 |
| 파일 경로 노출 | **괜찮다.** 경로는 배포 설정(compose의 `/run/secrets/...`)이고 비밀이 아니다. 운영자가 원인을 찾는 데 필요하다 |
| 심볼릭 링크·/proc | `readFileSync`는 링크를 따라간다. 그러나 `_FILE` 경로를 정하는 주체는 env를 정하는 운영자다. 같은 주체가 값 자체를 바로 넣을 수 있으므로 **위협 모델 밖**이다. 엉뚱한 파일을 가리키면 형식 검증에서 실패하고, 그 내용은 출력되지 않는다. `/dev/zero` 같은 무한 파일은 시작 시 메모리 고갈(운영자 실수)이다. 참고로만 둔다 |
| 권한은 경고만 | **compose 실태와 맞다.** compose(비 swarm)의 file secrets는 호스트 파일을 bind mount해 호스트 권한이 그대로 보이고, swarm secrets는 기본 0444다. 컨테이너 안은 단일 사용자라 거부하면 정상 배포가 막힌다. 호스트 원본 0400은 runbook(R55·R60)에서 지키는 것이 맞다 |
| 끝 줄바꿈 제거와 base64url | **안전하다.** `/(\r?\n)+$/`만 떼고 다른 공백은 값으로 둔다. base64url 알파벳과 `=` 패딩에는 줄바꿈이 없다. DB URL·SMTP 비밀번호도 끝 줄바꿈이 값일 수 없다. 끝 공백이 있으면 형식 검증으로 실패한다 |
| env와 파일 동시 지정 거부 | 맞다(실행 확인) |
| jobs 복제 | 앱끼리 import 금지(A1·R10 경계) 아래에서는 복제가 맞고, R20 server-core 통합 권고에 동의한다. 다만 두 사본이 갈라지지 않게 할 장치가 없다(권고 R43-2) |

### MIGRATOR URL 거부와 P5

- api가 운영에서 `BZ_DB_URL_MIGRATOR`(또는 `_FILE`)를 받으면 시작을 거부한다(실행 확인). 비운영이면 경고만 한다.
- 일회성 migrate 작업은 jobs CLI(`node back/jobs/dist/cli.js migrate`)이고 api의 `loadConfig`를 부르지 않는다. 그래서 **jobs 이미지를 쓰든 api와 같은 이미지에서 jobs CLI를 부르든 문제가 없다.** 거부가 걸리는 것은 api 서버 프로세스에 마이그레이터 URL이 섞인 경우뿐이고, R44-S1이 막으려던 바로 그 경우다.
- 서비스 사이에 `env_file`을 공유하는 실수도 운영 시작 시 바로 드러난다.
- **남은 구멍(권고 R43-1):** 상주 jobs 프로세스(`outbox:dispatch --loop`, audit 크론)에 마이그레이터 URL이 함께 들어 있어도 jobs config는 아무 말도 하지 않는다. R44-S1은 "api·**상주 jobs**에는 금지"였다.

## 권고

| ID | 심각도 | 위치 | 문제 | 제안 |
|---|---|---|---|---|
| R43-1 | 권고 | back/jobs/src/cli.ts·config.ts | bz_jobs 명령(audit:verify·outbox:dispatch)이 `BZ_DB_URL_MIGRATOR`가 함께 주입된 환경에서도 그냥 돈다. 상주 jobs 컨테이너에 마이그레이터 비밀이 섞여도 드러나지 않는다(R44-S1의 절반) | bz_jobs 명령이 시작할 때 MIGRATOR(또는 `_FILE`)가 있으면 운영에서는 거부(`--loop`일 때만 거부해도 된다), 그 밖에서는 경고. 테스트 1건 |
| R43-2 | 권고 | api config.ts·jobs config.ts의 `readSecretFiles` | 같은 함수 두 사본이 갈라질 수 있다 | R20 전까지 두 사본에 같은 표 기반 테스트(동시 지정·끝 줄바꿈·빈 파일·권한 경고·내용 미출력)를 공유 fixture로 돌리거나, tooling에 두 파일의 함수 본문 일치 검사를 둔다 |
| R43-3 | 참고 | config.ts REQUIRE_TLS | loopback 판정이 문자열 비교라 개발 compose의 서비스 이름 mailpit은 0을 쓸 수 없다 | P5 개발 compose 설계 때 mailpit TLS를 켜거나 개발 허용 호스트 정책을 정한다 |
| M1-a | 참고 | auth/routes.ts | 응답 뒤 종료되면 진행 중인 메일이 유실된다 | outbox(R46) 때 영속화 |

## 검증하지 못한 것

- 실제 SES·mailpit 전송, compose secrets 마운트 실물(로컬 Docker 없음).
- 첫 실행에서 실패한 3건의 원인 확정. 단독 재실행에서는 통과했으니 CI에서 다시 볼 것.
