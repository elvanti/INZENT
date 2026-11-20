# R02b B 묶음 특성화 테스트 검수

- 일자: 2026-11-20 / 검증자: reviewer. 대상: `apps/api/test/characterize/{auth,devices,sensitive,files,consents,members,tenants}.test.ts`(53건), `refactor/R02b-B.md`
- 기준: baseline §6 B 묶음 20개(1–11, 23, 32–39), REFACTOR_PLAN §5 R02b, plan-review M4. A 묶음 검수(`review/R02b-A_review.md`)와 같은 기준이다. debugger 자기 평가는 참고만 했다.

## 판정: PASS (차단 0, 권고 4, 참고 3)

## 실행 결과

| 명령 | 결과 |
|---|---|
| `npx vitest run apps/api/test/characterize` | 12 files, 105 passed, exit 0 (4.9s) |
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | exit 0 (api·jobs·web Done). **A 때의 auth.test.ts:131 오류는 해소됐다.** `headers`를 `Record<string, string>[]`로 명시했다 |
| `git status` (apps/api/src, support.ts, packages) | 변경 없음 |
| reviewer 프로브 `review/scripts/R02b-B_probe.test.ts` | 1 passed, 출력 `review/scripts/R02b-B_probe_output.txt` |

## ① "실패 기록을 커밋한 뒤 401" 고정이 리팩터에서 실제로 깨지는가: 깨진다

코드 구조: `deps.db.user(sub, async (tx) => { … return good })` 안에서 실패 기록을 남기고 값을 반환한다. tx가 커밋된 뒤 tx 밖에서 `throw INVALID_CODE()`를 던진다.
- loginMfa: auth/routes.ts:256–268
- totpConfirm: :447–457
- totpStepUp: :476–501
- 실패 기록은 두 가지다. `checkTotp`의 `app.totp_reject()`(:151)와 `audit(...)`다.

| 테스트 | tx 안 throw로 바뀌면 | 깨지는 단언 |
|---|---|---|
| loginMfa 틀린 코드 (auth.test.ts:79) | login_failed와 failed_count가 롤백된다 | :87 audit 1행, :88 failed_count+1 |
| loginMfa 틀린 백업 코드 (:92) | login_failed가 롤백된다 | :98 |
| totpConfirm 틀린 코드 (:151) | totp_reject가 롤백된다 | :158 `failedCount === 1` |
| totpStepUp 틀린 코드 (:183) | step_up_failed와 failed_count가 롤백된다 | :189, :190 |
| totpStepUp 5회 잠금 (:194) | failed_count가 쌓이지 않아 잠기지 않는다 | :199 `429 totp_locked`, :200 |

- 다섯 테스트 모두 리팩터 전 값과 리팩터 후 값의 차이를 직접 단언한다. tx 경계가 바뀌면 반드시 실패한다.
- totpConfirm에 실패 audit이 없다는 메모 §1.1의 서술은 코드와 일치한다(:456은 성공일 때만 totp_enroll).
- 제품 코드를 고칠 수 없어서 변이(mutation) 실행은 하지 않았다. 판정 근거는 코드 대조다.

## 발견

| 심각도 | 파일:줄 | 문제 | 제안 |
|---|---|---|---|
| 권고 | sensitive.test.ts:169–189 | claimDocumentReady(쓰기)에 audit 단언이 없다. 현재 audit이 없으므로 리팩터가 빠뜨릴 회귀는 없다. 그래서 A의 submit 건(실제 audit이 고정되지 않음)과 달리 차단은 아니다 | `auditCount` 불변 단언 1줄 |
| 권고 | sensitive.test.ts:170 | claimDocumentReady 원자성 단언(409 documents_not_uploaded)은 쓰기 전 검사 경로다. 중간 롤백 경로는 테스트하지 않았다: 대상 update(index.ts:478) 뒤 claim update가 illegal_transition으로 실패하는 경우(예: draft 청구) | draft 청구로 409 illegal_transition과 대상 pending 유지를 단언 1건 |
| 권고 | tenants.test.ts:94–97 | planner listAudit 결과가 **빈 목록**이다(프로브 P1에서 0건). 누출(owner 행이 보임)은 `every`가 잡지만, "본인 행은 보인다"는 고정하지 못한다. 항상 빈 목록을 주는 회귀도 통과한다 | planner가 audit을 남기는 행위(예: step-up 실패)를 먼저 한 뒤 `length > 0`과 `every`를 함께 단언 |
| 권고 | sensitive.test.ts:146–153 | 성공 테스트 안에 bad_target 오류 경로가 섞여 있다. 실패하면 성공 경로가 깨진 것인지 구분하기 어렵다 | 별도 `it`으로 분리(P1 이동 때) |
| 참고 | 전 파일 | 너무 빡빡한 단언은 없다. 시각과 id는 `expect.any`이거나 형식만 확인한다. `mfa_at = 앱 시계`는 의도된 고정이다 | — |
| 참고 | 전 파일 | A와 마찬가지로 describe 안의 테스트가 순서에 의존한다(sensitive의 claimId 상태와 `uploaded`, members의 배정 상태) | P1 이동 때 정리 |
| 참고 | review/scripts/R02b-B_probe* | reviewer 프로브는 커밋 대상이 아니다 | 커밋 때 제외 |

## done_when 대조 (20개)

- 성공 1건과 대표 오류 1건(상태·error.code): 20개 모두 있다. 코드와 대조했다.
- 쓰기의 audit 단언: loginMfa, totpConfirm, totpStepUp, registerFirstDevice, ackKeySetup, registerClaimDocuments, revokeAssistantAssignment, 그리고 audit을 쓰는 조회(getFileKey, getSignatureStroke, downloadFileContent)에 있다. logout은 "없음"을 고정했다. **claimDocumentReady만 없다(권고 1).**
- 원자성: 중간 롤백형이 B-1(3경로)과 B-2이고, ①의 커밋 후 throw형이 4건이다. 나머지는 쓰기 전 검사형이다.

## B-1 registerClaimDocuments 고아 DEK

**재현: 맞다.** sensitive/index.ts:400에서 `db.tenant`로 insertDataKey를 커밋한 뒤, :402에서 `db.crypto`를 따로 연다. 두 번째 tx에서 나는 실패 세 가지 모두 DEK가 남는다.
- 404: 대상 0건(:407)
- 400 bad_target(:412)
- 409 rule_violation(문서 행 트리거, mapDbError)

403 device_required는 :397에서 tx 전에 거부되어 DEK가 없다. 테스트(sensitive.test.ts:121–153)가 이 네 경우를 정확히 고정한다.

**심각도: 오픈 후(중간).**
- 행을 만들려면 인증된 planner, 기기, 최근 MFA가 모두 필요하다. A-5와 달리 익명으로는 증폭할 수 없다.
- 남는 것은 래핑된 DEK뿐이고 평문은 없다.
- 영향은 두 가지다. 기기 추가·회수 때의 재래핑 대상과 키 파기 범위에 쓸모없는 행이 늘고, 데이터 모델이 "모든 DEK는 무언가를 암호화한다"는 가정을 잃는다. 기밀성과 가용성에는 영향이 없다.

**수정안 의견: 오픈 후 첫 패치는 제안 1, 근본 해결은 제안 2를 R9 결정과 함께. 제안 3 단독은 반대.**
- 제안 1(검증을 DEK 삽입 앞으로): crypto tx에서 읽기만 해서 확인한다. 대상은 청구 존재, targetSeq 존재, 상태(signed 이후)다.
  - 404와 400 bad_target 경로는 완전히 닫힌다.
  - 409 rule_violation은 트리거 규칙을 앱에서 한 번 더 검사해야 한다(규칙 중복). 검증과 삽입 사이의 경쟁 구간도 남는다. 다만 경쟁으로 생기는 고아는 드물다.
  - tx 수와 순서(H2 표)를 바꾸지 않아 리팩터 불변 조건을 건드리지 않는다.
- 제안 2(DEK 삽입을 crypto tx로 이동): 유일하게 원자적인 해법이다.
  - bz_crypto에 data_key·data_key_wrap INSERT 권한을 줘야 하고, 풀 경계(R9)가 바뀐다. 보안 경계 변경이라 architect 결정과 반박 검토(AGENTS.md §8)가 필요하다.
  - P3에서 sensitive 모듈을 손볼 때 같이 하는 편이 비용이 낮다.
- 제안 3(정리 잡): 원인을 그대로 둔 채 삭제 경로를 새로 만든다. 키 파기 정책과 엮여 위험이 더 크다. A-5(저장소 고아)의 정리 잡을 만들 때 함께 검토할 수는 있다.

## B-2~B-5 판정

| ID | 코드 확인 | 판정 | 근거 |
|---|---|---|---|
| B-2 download 404에도 audit | 맞다. files/routes.ts:166–180에서 audit을 커밋한 뒤 :181에서 get을 하고, 본문이 없으면 :182에서 404 | **오픈 후(낮음)** | 감사가 실제보다 많이 남는 쪽(시도 기록)이라 감사가 빠지는 것보다 안전하다. 실제 상황은 본문 업로드가 안 된 파일과 저장소 장애다. 수정은 get이 성공한 뒤 audit(tx를 하나 더 둠)하거나, meta에 `outcome`을 기록한다. 뒤쪽이 tx 구조를 덜 바꾼다 |
| B-3 logout audit 없음 | 맞다. routes.ts:333–342 | **결함 아님(참고)** | 세션 종료는 `auth_session.revoked_at`과 `revoke_reason='logout'`으로 추적된다(테스트 :118이 고정). 감사 코드 목록(0004)에도 logout이 없어 설계 의도와 일치한다 |
| B-4 totpConfirm 실패 audit 없음 | 맞다. routes.ts:456 | **오픈 후(낮음)** | 대입하려면 이미 비밀번호로 받은 access 토큰이 있어야 하고, failed_count 5회 잠금이 막는다. 일관성 차원에서 `totp_enroll_failed` 같은 코드를 둘지는 감사 기준 결정 때 함께 정한다 |
| B-5 claimDocumentReady audit 없음 | 맞다. index.ts:461–497. 청구 상태 전이를 감사하는 DB 트리거도 없다(마이그레이션에서 audit.append 호출은 sigreq_*뿐). `/claims/:id/status`도 audit하지 않는다 | **결함 아님(기준과 일치)** | 현재 감사 기준은 보안 이벤트와 삭제이고, 상태 전이는 어디서도 감사하지 않는다. 바깥으로 나가는 행위(fax_send)는 별도 코드가 있다. A-6과 함께 감사 기준 결정 항목이다 |

## 검증하지 못한 것
- ①을 제품 코드 변이로 실제 실행해 확인하지 않았다(코드 수정 금지). 판정 근거는 코드 대조다.
- B-1 수정안 2에 필요한 bz_crypto 권한 범위(마이그레이션 grant)는 조사하지 않았다.
