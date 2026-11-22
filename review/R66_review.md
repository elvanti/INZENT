# R66 `consent:correct` 운영 CLI 검수 (보안 관점)

- 일자: 2026-11-23 / 검증자: reviewer.
- 대상(미커밋): `back/db/migrations/0022_m9_consent_correct.sql`, `back/jobs/src/tasks/consent-correct.ts`, `back/jobs/src/cli.ts`, `back/jobs/README.md`, `back/jobs/test/consent-correct.test.ts`. back/api(R45)는 대상이 아니다.
- 기준: plan/tasks.md R66 행, review/R03a 지적 1, D-029, README 방식 A, review/R44_review.md S1·review/R43_review.md R43-1.

## 판정: **PASS (차단 0, 권고 6)**. 그중 C1은 오픈 전 반영을 권한다

이 명령은 동의를 새로 만들지 못한다. `granted` 값은 바꾸지 않고, 대상은 이미 있는 미래 시각 기록뿐이다. 다만 **정정 후 시각에 하한이 없고 날짜를 느슨하게 해석**한다. 그래서 동의 증거의 시각을 아무 과거로나 옮길 수 있다(C1).

## 실행

| 명령 | 결과 |
|---|---|
| `npx vitest run back/jobs back/db` | 445 passed, 6 skipped, exit 0 |
| `pnpm lint` / `pnpm typecheck` / `pnpm erd:check` | exit 0 / exit 0 / "ERD가 커밋본과 같다" |
| CLI 프로브 `review/scripts/R66_cli_probe.test.ts`(`main()` + PGlite, cli.test와 같은 하네스) | 아래 표 |

| 프로브 입력 | 종료 코드·stderr |
|---|---|
| `--reason` 없음 | 2, `UsageError: --reason 필요` |
| 없는 기록 | 2, `UsageError: 해당 테넌트에 그 동의 기록이 없다` |
| `--tenant abc` | **1**, `error: invalid input syntax for type uuid: "abc"`(입력 오류인데 종료 코드가 1이다, C4) |
| `--granted-at 1` | **입력 단계에서 거부되지 않는다.** `new Date('1')`이 2001-01-01로 해석돼 대상 조회까지 간다(C1) |
| 알 수 없는 옵션 | 2 |

## 중점별 판정

1. **정정 범위**
   - 현재 값이 `granted_at > now()`인 기록만 고친다. 새 값은 `$3 <= now()`로 서버 시각 기준이다. `FOR UPDATE`로 동시 정정을 막고, 두 번째 실행은 "미래가 아니다"로 거부된다(멱등).
   - 다른 테넌트: WHERE의 `tenant_id = $2`와 RLS `tenant_isolation`(inJobTenant의 `app.tenant_id`)이 겹으로 막는다(테스트 있음).
   - **악용:** 받지 않은 동의를 유효로 만들 수는 없다. `granted`·증거·문서는 그대로다. 그러나 정정 뒤 시각에 하한이 없다. 문서 시행일 전이나 고객·기록 생성 전으로도 옮길 수 있다. 예를 들어 실제 처리 시점보다 앞선 동의처럼 보이게 만들 수 있다(C1).
   - **CHECK:** 새 값 ≤ now < 이전 값이므로 granted_at은 줄어들기만 한다. 그래서 `expires_at > granted_at`과 `revoked_at >= granted_at`은 위반될 수 없다(별도 처리 불필요). 다만 expires_at이 잘못된 시각을 기준으로 계산돼 있었다면 유효 기간이 길어진다. dry-run 출력에 expires_at이 없다(C5).
2. **감사**
   - UPDATE와 `audit.append`가 같은 `inJobTenant` 트랜잭션 안에 있다. meta 키 검사가 UPDATE 뒤에 실패해도 롤백된다.
   - meta 허용 키 검사(`checkAuditMetaKeys`), reason 1~500자, operator 필수: 맞다. 테스트가 meta를 정확히 단언한다.
   - 개인정보는 runbook의 경고뿐이다(C3).
   - `--operator`는 자기 신고 값이라 위조할 수 있다. **runbook은 이 한계를 다루지 않는다**(C3).
3. **역할**
   - `role: 'migrator'` 검사(session_user = current_user, bz_owner 구성원, CREATEROLE 금지)가 걸린다.
   - 그러나 runbook에 "어디서 실행하는가"가 없다. R44-S1은 "마이그레이터 URL은 일회성 작업에만"이다. 상주 jobs 컨테이너에서 `docker exec`로 돌리는 것이 자연스러워 보이게 쓰여 있다.
   - R43-1(상주 jobs가 MIGRATOR를 받으면 거부)도 아직 미구현이다. jobs config에 거부가 없다(C2).
4. **CLI 테스트:** 필요하다. 매핑 자체는 프로브에서 맞게 동작했지만 고정하는 테스트가 없다. 입력 오류의 종료 코드 1도 있다(C4).
5. **0022**
   - `audit.action_code` 데이터 INSERT 한 줄이고, 형식·번호(0021 다음)가 맞다.
   - 스키마 변화가 없으므로 **ERD가 그대로인 것이 맞다**.
   - 액션 코드를 따로 복제한 목록(shared·tooling)은 없다(grep 0).

## 권고

| ID | 심각도 | 위치 | 문제 | 제안 |
|---|---|---|---|---|
| C1 | 권고(높음, 오픈 전) | consent-correct.ts 입력·검증 | ① `new Date()`가 느슨하다. `'1'`→2001년, `'2026-11-01'`(시간대 없음) 같은 입력을 받는다 ② 새 값에 하한이 없다. 문서 시행일 전·기록 생성 시점 이후 같은 불가능한 시각도 통과한다. 동의 증거의 시각을 사실상 자유롭게 정한다 | ① API와 같이 `z.iso.datetime({ offset: true })` 수준의 엄격한 형식(시간대 필수) ② `consent_document.effective_at <= after <= least(now(), created_at)`를 검사한다. created_at: 기록보다 뒤에 받은 동의일 수 없다. 서명·증거 파일이 있으면 그 생성 시각과의 관계도 확인한다. 테스트 각 1건 |
| C2 | 권고(중) | README runbook, jobs config | runbook에 실행 위치가 없다. R44-S1(일회성 작업에만)과 R43-1(상주 jobs의 MIGRATOR 거부, 미구현)이 이 명령으로 다시 열린다 | runbook에 "마이그레이터 비밀을 주입한 일회성 컨테이너(`compose run --rm`)에서만, 상주 jobs에서는 금지"를 적는다. R43-1을 함께 구현한다 |
| C3 | 권고(중) | README runbook, meta | `--operator`는 자기 신고 값이다. 실제 행위자 증거는 마이그레이터 비밀을 누가 쥐었는지와 인프라 접근 기록뿐인데, 이것이 문서에 없다. reason의 개인정보는 경고만 한다 | runbook에 한계를 명시한다(감사의 operator는 신고 값이므로 배포·접근 기록과 대조한다). 가능하면 운영 티켓 번호를 필수로 받는다. reason에 주민번호·전화번호 패턴이 있으면 거부한다 |
| C4 | 권고 | cli.ts·cli.test | `--tenant`·`--record`를 UUID로 검증하지 않아 PG 오류(exit 1)가 난다. 필수 인자·UsageError 매핑을 고정하는 테스트가 없다 | UUID 형식 검사 → UsageError(2). cli.test에 3건 추가: 인자 누락→2, 대상 거부→2, 정상→0과 stdout JSON |
| C5 | 참고 | 결과 JSON | dry-run 결과에 expires_at·revoked_at·created_at·consent 종류가 없어 운영자가 영향을 판단하기 어렵다 | 결과에 포함한다(개인정보 아님) |
| C6 | 참고 | README "사전 확인" | 예시 SQL에 `customer_id`가 있다. 결과를 티켓에 붙이면 고객 식별자가 퍼진다 | 사전 확인 출력은 id·granted_at 정도로 줄인다 |

## 검증하지 못한 것

- 실 PostgreSQL에서의 실행(로컬 PG 없음). PGlite 테스트·프로브로만 확인했다.

프로브(`review/scripts/R66_cli_probe.test.ts`, `R66_cli_probe.vitest.config.mts`)는 커밋 대상이 아니고 삭제해도 된다.

---

## 재확인 (2026-11-23, 커밋 d6bc9d0)

### 판정: **PASS**. C1~C4 반영 확인. 새 참고 2건

| 항목 | 판정 | 근거 |
|---|---|---|
| 실행 `npx vitest run back/jobs` | 통과 | 7 files, 76 passed, 1 skipped, exit 0 |
| C1 타임존 | 맞다 | 정규식이 날짜·시각·타임존(Z 또는 ±hh:mm)을 모두 요구한다. `'1'`과 타임존 없는 값은 exit 2(cli.test) |
| C1 하한 | 맞다 | `effective_at <= after AND (retired_at IS NULL OR after < retired_at)`. shared `validate.ts:83` outside_document_period(`granted < effectiveAt \|\| (retiredAt && granted >= retiredAt)`)의 정확한 부정이다. 경계 포함 여부도 같다 |
| C1 상한 | 맞다 | `after <= least(now(), r.created_at)`. 잠금은 `for update of r` |
| C2 | 맞다 | `role === 'bz_jobs'`이고 cfg에 MIGRATOR가 있으면 운영은 ConfigError로 거부(exit 1, stdout 0), 그 밖에는 warn이다. `_FILE`로 넣은 값도 loadConfig를 거쳐 같은 cfg에 들어간다. 테스트 3경우(개발 경고, 운영 거부, 없을 때 정상) |
| C3 | 반영, 오탐 있음 | 주민번호·전화·이메일 패턴을 거부한다. 일반 날짜(`2026-11-01 09:00`, `2026.11.01`), ISO 시각, `09:00 → 08:30`은 통과한다. **오탐:** `OPS-20261123-0042`(티켓 번호), `20261101 0900`, 13자리 숫자(ms 타임스탬프)는 거부된다(직접 확인) |
| C4 | 맞다 | tenant·record UUID 검사가 exit 2다. CLI 테스트는 인자 누락, 잘못된 UUID, 잘못된·타임존 없는 날짜, R43-1 |

### 참고

| ID | 내용 | 제안 |
|---|---|---|
| C7 | C3 정규식이 숫자가 섞인 티켓·배치 번호를 개인정보로 오판한다. 전화 정규식 `0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}`가 `0261123-0042`에 걸린다. 운영자는 표기만 바꾸면 피할 수 있다. 보안 결함은 아니다 | 전화는 `(?<!\d)01[016789]`·`(?<!\d)0[2-6]\d?` 같은 접두와 숫자 경계로, 주민번호는 `(?<!\d)\d{6}-?[1-8]\d{6}(?!\d)`로 좁힌다. 티켓 번호는 별도 인자(`--ticket`)로 받는 것을 검토한다 |
| C8 | `2026-02-30T00:00:00Z`는 JS가 3월 2일로 넘겨 받는다. `T24:00`도 같다. 마이크로초는 ms로 잘린다 | 파싱 뒤 `toISOString()` 날짜 부분이 입력과 같은지 확인한다. dry-run 출력에 after가 보이므로 낮음 |
