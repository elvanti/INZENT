# R02b A 묶음 특성화 테스트 검수

- 일자: 2026-11-20 / 검증자: reviewer. 대상: `apps/api/test/characterize/{signing,claim-files,claims,customer-records,customers}.test.ts`, `refactor/R02b-A.md`
- 기준: baseline §6 12–31 중 23(listDevices) 제외 19개, REFACTOR_PLAN §5 R02b, plan-review M4. tester 자기 평가는 참고만 했다.

## 판정: FAIL (차단 1, 권고 4, 참고 3). 고칠 양은 작다(테스트 2~3건 추가)

## 실행 결과

| 명령 | 결과 |
|---|---|
| `npx vitest run` A 5개 파일 | 5 files, 52 passed, exit 0 (3.0s) |
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | **exit 2.** 오류는 `apps/api/test/characterize/auth.test.ts:131`(B 묶음, 작성 중) 하나뿐이다. A 5개 파일에는 타입 오류가 없다. B 묶음이 끝난 뒤 다시 돌려야 한다 |
| `git status` / `git diff HEAD -- apps/api/src apps/api/test/support.ts packages` | 변경 없음. support.ts와 제품 코드는 바뀌지 않았다 |
| reviewer 프로브 `review/scripts/R02b-A_probe.test.ts` (설정: `R02b-A_probe.vitest.config.mts`) | 4 passed. 출력: `review/scripts/R02b-A_probe_output.txt` |

## 발견

| 심각도 | 파일:줄 | 문제 | 제안 |
|---|---|---|---|
| **차단** | signing.test.ts:221–246, R02b-A.md:14–17 | 공개 서명 쓰기의 audit을 "해당 없음"으로 적었는데 사실과 다르다. DB 함수가 `sigreq_open`(0015:49), `sigreq_locked`(:82), `sigreq_submit`(:137)을 남긴다(프로브 P2·P4로 확인). 쓰기 9개에 드는 publicSignSubmit에 audit 단언이 없다. 원자성 단언(재제출)도 0015:111 사전 검사에서 끝나서 tx 중간 롤백을 타지 않는다 | ① 성공 시 `sigreq_submit` 1행 단언 ② 요청하지 않은 역할(`contractor`)을 섞어 제출하면 data_key insert 뒤 0015:121에서 raise된다. 이때 400 link_unusable와 data_key·file_object·signature·audit 수 불변, 링크 opened·청구 awaiting_signature 유지를 단언(프로브 P3가 이 경로이고 현재 코드는 롤백된다) ③ open의 `sigreq_open` 단언(권장) |
| 권고 | 전 파일 원자성 테스트 | 원자성 단언 대부분은 쓰기 전에 끝나는 사전 검사 경로다: deleteClaim 403(permit), removeRelation·deletePolicy 다른 planner(RLS 0행), updatePolicy 409(0행 갱신), bad_order, birth_date_required. tx 중간 롤백을 실제로 타는 것은 claim_locked 2건(claim-files.test.ts:131,139)과 link_open(signing.test.ts:85)뿐이다 | 메모에 "사전 검사형"과 "중간 롤백형"을 구분해 적을 것. 핸들러에 중간 실패 지점이 없는 것(delete 계열)은 지금 수준으로 충분하다 |
| 권고 | signing.test.ts:194 | verify 성공이 `toMatchObject({ ok: true })`라 status와 remainingAttempts가 바뀌어도 통과한다 | `toEqual({ ok: true, status: 'opened', remainingAttempts: 4 })` |
| 권고 | signing.test.ts 전체 | publicSignVerify의 5회 실패 → locked 전이와 `sigreq_locked` audit이 고정돼 있지 않다(보안 경로) | 별도 링크로 5회 실패 테스트 1건 |
| 권고 | 각 파일 describe | 테스트가 앞 테스트의 상태(linkId, token, 순서)에 기대어 순서에 의존한다. 단독(`-t`)으로 실행하면 깨진다 | 지금은 허용한다. P1 이동 때 describe마다 beforeAll로 상태를 만들도록 정리 |
| 참고 | — | 너무 빡빡한 단언은 없다. id와 시각은 `expect.any`다. `maxAttempts 5`, `app.example.com`은 상수와 테스트 설정값이다 | — |
| 참고 | R02b-A.md:47 | `test/`가 prettier 대상이 아니라는 서술은 맞다. lint는 통과한다 | — |
| 참고 | review/scripts/R02b-A_probe* | reviewer 프로브는 커밋 대상이 아니다 | 커밋 때 제외 |

## done_when 대조 (19개)

- 성공 1건과 대표 오류 1건(상태·error.code): 19개 모두 있다. 코드와 대조했다.
- 쓰기 9개의 audit 단언: 8개 충족(있음 3, 없음을 고정 5). **publicSignSubmit 미충족.**
- 쓰기 9개의 원자성 단언: 9개 모두 있다. 다만 submit은 사전 검사형뿐이다(위 차단 항목).

## 결함 후보 판정

| ID | 코드 확인 | 판정 | 근거 |
|---|---|---|---|
| A-1 listSignatures 200 빈 목록 | 맞다. claim-files/routes.ts:212–220에 청구 존재 확인이 없다 | **오픈 후(낮음)** | RLS가 걸려 있어 남의 데이터가 새지 않는다. 일관성 문제다 |
| A-2 listSigningLinks 200 빈 목록 | 맞다. signing/routes.ts:136–144 | **오픈 후(낮음)** | A-1과 같다 |
| A-3 revoke audit 없음 | 맞다. routes.ts:168–181에 audit 호출이 없다. `audit.action_code`에 회수 코드가 없어(0004:12–19) 마이그레이션이 필요하다. signature_request에 revoked_at·revoked_by가 없어서 누가 언제 회수했는지 추적할 수 없다 | **오픈 후(높음)** | 회수는 접근을 줄이는 조치이고 개인정보를 열람하지 않는다. 다만 분쟁(설계사가 "보냈다/끊었다")에 대비하려면 첫 패치에 넣을 것. 사용자가 회수 기록을 오픈 필수로 보면 차단으로 올린다(사용자 결정) |
| A-4 회수 후 awaiting_signature 유지 | 맞다. revoke가 청구를 건드리지 않는다. 같은 상태에서 새 링크 발급은 된다(routes.ts:80) | **오픈 후 / 사용자 결정** | 다시 보낼 수 있으므로 기능은 막히지 않는다. 목록 탭 표시만 어긋난다 |
| A-5 고아 객체 | 맞다. 그리고 메모보다 심하다. 저장소 put(routes.ts:338)이 토큰 확인(DB, :339)보다 앞이라 **DB에 없는 아무 43자 토큰**으로도 익명 쓰기가 된다. 프로브 P1에서 없는 토큰, 가짜 wrap, 서명 5개로 400 link_unusable와 put 5회를 확인했다. 봉투 헤더 검사는 공격자가 맞출 수 있다. 상한 추정: 이미지 B64 20만 자(약 150KB) × 5, 요청당 최대 약 750KB(본문 1MB), IP당 15분 120회이므로 IP당 약 90MB/15분(추정). 저장소 코드 전체에서 정리 잡을 찾지 못했다 | **오픈 차단** | 인증 없는 저장소 증가(비용·DoS)다. 최소 수정: put 전에 링크가 opened·verified인지 DB에서 확인한다(`sigreq_recipient_keys` 재사용 또는 확인 함수 1개). 그러면 공격 범위가 확인된 링크 보유자로 줄어든다. 정리 잡은 오픈 후 |
| A-6 audit 없는 쓰기 | 맞다. 현재 기준은 보안 이벤트와 삭제(`delete`)만 감사하는 것이다(생성·수정은 어디서도 감사하지 않는다) | reorderAttachments·updatePolicy: **결함 아님**(기준과 일치). removeRelation(하드 삭제)·removeAttachment(소프트 삭제): **오픈 후(중간)**. "삭제는 감사"라는 기준에 어긋난다 | 감사 기준을 결정 문서에 한 줄로 확정(architect) |

## 검증하지 못한 것
- B 묶음이 끝난 뒤의 `pnpm typecheck` 전체 통과.
- 실제 S3 어댑터에서의 A-5 동작(FakeObjectStore로만 확인).

## 재검수 (2026-11-20, tester 재작업분)

범위: 지난 FAIL 사유와 권고 4건만 확인했다. 대상은 `signing`, `claim-files`, `customer-records` 테스트 파일과 `refactor/R02b-A.md`다.

### 판정: PASS (차단 0, 남은 권고 0, 참고 1)

| 명령 | 결과 |
|---|---|
| `npx vitest run apps/api/test/characterize` | 12 files, 108 passed, exit 0 |
| `pnpm lint` / `pnpm typecheck` | exit 0 / exit 0 |
| 단독 실행 `-t`(뒤쪽 테스트 6개: 없는 관계, 이미 지운 내역, removeAttachment 중간 롤백, 낡은 version, 재제출, locked 전이) | 모두 1 passed. 순서 의존이 없다 |
| 제품 코드·support.ts | 변경 없음 |

| 지난 항목 | 해소 여부 | 근거 |
|---|---|---|
| 차단: submit audit 미단언 | 해소 | signing.test.ts:278–279. sigreq_submit 1행, data_key·wrap·file·signature·audit 증가분을 정확한 값으로 단언한다 |
| 차단: submit 중간 롤백 미검증 | 해소 | :282–296. insured+contractor 제출 시 400 link_unusable이고 5종 행 수, 링크 opened, 청구 awaiting_signature, audit이 불변이다. 프로브 P3와 같은 경로다(0015:121). 고아 객체 2개도 현재 동작으로 고정했다 |
| (부수) sigreq_open | 해소 | :190–201. 두 번째 열람은 기록하지 않는다는 것까지 고정했다 |
| (부수) A-5 | 고정 | :310–321. 없는 토큰으로도 put 1회. 수정 뒤 바꿀 테스트임을 주석으로 남겼다 |
| 권고: 원자성 유형 구분 | 해소 | R02b-A.md:8–13과 표, 테스트 이름에 (중간 롤백형)/(사전 검사형)을 붙였다. 분류가 코드와 맞는다(reorder·remove claim_locked, link_open, submit 역할 혼합이 중간 롤백형) |
| 권고: verify 느슨함 | 해소 | :225 `toEqual({ ok: true, status: 'opened', remainingAttempts: 4 })` |
| 권고: locked 전이 | 해소 | :228–238. 1~4회차 남은 시도, 5회차 locked, attempts 5, sigreq_locked 1행, 잠긴 뒤 맞는 값도 거부, keys 거부, audit 추가 없음 |
| 권고: 순서 의존 | 해소 | 테스트마다 `issued()`/`verified()`/새 청구로 자기 상태를 만든다. 단독 실행으로 확인했다 |

참고: signing.test.ts:106의 이름("앞선 expired/locked 갱신 롤백")은 실제보다 넓게 말한다. 이 경우 열린 링크가 만료·한도에 닿지 않아 두 update가 0행이고, 실제로 롤백되는 것은 insert(23505)뿐이다. 단언(링크 1개 pending·attempts 0, audit 불변)은 맞으므로 이름만 고치면 된다. 판정에는 영향이 없다.

프로브: `review/scripts/R02b-A_probe*`, `R02b-B_probe*`(.test.ts, .vitest.config.mts, _output.txt)는 판정이 끝나 더 쓰지 않는다. 지워도 된다. 두 검수 문서가 출력 파일 경로를 언급하지만 핵심 수치는 본문에 옮겨 두었다.
