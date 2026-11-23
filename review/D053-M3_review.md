# D-053 T1-4 M3 반박(적대적) 검토 — N1 skip-unrecoverable(0025, D-055)

- 검토자: code-reviewer(별도 워커, 코드 수정 없음) / 2026-11-24
- 대상: 커밋 434cd8f(기준 3eed1d0), 브랜치 worktree-agent-a08a16001a83d8d3b
  - `back/db/migrations/0025_m9_device_enroll_skip_unrecoverable.sql`
  - `back/api/src/modules/devices/enrollment.ts`(5-1 `POST /v1/devices/enrollments/{id}/rewrap/skip`)
  - `front/web/src/platform/keystore/enroll/rewrap.ts`, `front/web/src/features/devices/{flows.ts,model/errors.ts,api.ts,components/EnrollApproveView.tsx}`
- 기준: `review/D053-T1-4_crypto-review.md` M3·안건 2·3, `plan/decisions.md` D-055, 변경 메모 `code/D053-M3.md`, D-024·D-053 G1~G5
- 이전 단계 통과 여부와 무관하게 스펙·done_when·코드·실행 결과로만 판정했다.

## 판정: **PASS(조건부)**

차단(Critical/High) 0. 기밀성 경로(열람 `own_device_wrap`, 새 DEK 커밋 검사, 재래핑 대상 검사)는 표식과 섞이지 않는다.
T1-4 H1·T1-1 H1·T1-2 H1 회귀는 없다. 건너뛰기는 승인 기기의 개인키 소지 증명이 있어야만 할 수 있다.
"다른 기기가 열 수 있으면 거부하되 승인 기기의 알림은 커밋한다"는 설계는 A·C 교착을 푼다. 커밋된 알림 하나만으로는 정상 DEK 건너뛰기 조건을 만족시킬 수 없다.
조건은 아래 Low 2건(L1·L2)을 후속 TASK로 등록하는 것이다. 머지는 막지 않는다.

## 실행 검증

| 항목 | 결과 |
|---|---|
| `npx vitest run back/db back/api front/web --testTimeout=60000 --hookTimeout=180000 --maxWorkers=2`(worktree) | **103파일 통과·4 skip, 1009건 통과·14 skip.** EXIT 1의 원인은 `front/web/test/security.test.tsx` worker 기동 타임아웃 1건(부하로 인한 인프라 오류, 실패 단언 0)이다. 그 파일을 단독으로 다시 돌려 통과를 확인했다(탐침과 함께 2파일·7건 통과) |
| 적대 탐침 | 임시 `back/db/test/zz-m3-probe.test.ts`(PGlite, 0025 테스트와 같은 시드) 1건으로 P1~P5 확인. 끝난 뒤 삭제했다 |
| characterize(G3) | `git diff 3eed1d0 434cd8f -- back/api/test/characterize` 변경 0. 0000~0024 마이그레이션 변경 0 |
| 프로세스 | 이 검토가 띄운 것은 vitest 단발 실행뿐이다(서버·브라우저 없음). 종료를 확인했다 |
| 확인하지 못한 것 | 실 PG 동시성(로컬 PostgreSQL 금지). 건너뛰기와 재래핑 제출의 경합(I3)은 코드로만 판단했다 |

탐침 결과:

| # | 시나리오 | 결과 |
|---|---|---|
| P1 | 같은 등록·같은 DEK로 `other_device`가 나는 건너뛰기를 3번 호출 | 감사 `device_rewrap_skip` 행 **3개**(호출마다 1개) |
| P2 | 건너뛰기로 재입력 표시가 생긴 청구의 상태 | 청구 CLA가 **`awaiting_signature` 그대로**인데 `claim.values_enc` 재입력 표시가 열림 |
| P3 | 건너뛰기(`enroll_skipped`) 뒤 같은 (DEK, 새 기기)에 래핑본 제출 | **INSERT 성공**: 래핑본과 `enroll_skipped` 표식이 공존 |
| P4 | 건너뛰기 뒤 새 등록 요청으로 그 등록을 취소 | 등록 `cancelled`, 새 기기 `revoked`. 표식 2개·열린 재입력 표시 4개가 **남음**(설계상 (DEK, 기기) 사실) |
| P5 | 건너뛴 DEK를 가리키는 재입력 표시를 무관한 고객(CA2)에 대해 직접 INSERT(슈퍼유저 연결) | **통과(accepted)**: 검사가 DEK 단위라 무관한 엔티티도 들어감. 앱 역할에는 INSERT 권한이 없음 |

## 공격 관점별 결론

### 1) 악용(행위자별)
| 행위자 | 건너뛰기로 할 수 있는 것 | 판정 |
|---|---|---|
| 비밀번호+TOTP(기기 키 없음, `/use`로 dev만 획득) | 없다. 라우트가 `approverGate`→`assertApprover`→`assertApproverProof`(c = HMAC(enrollment, dev, code_verified_at))를 통과해야 DB 함수를 부른다. 등록이 rewrapping이 되려면 confirm에서 이미 c가 필요하다(T1-1 H1) | 안전 |
| 악의적 assistant·서명 링크 고객 | 함수 EXECUTE는 bz_app뿐이고 `device_ctx_user`·`x.user_id = v_user`·`k.owner_user_id = v_user`로 본인 것만 다룬다. 이들은 원인(쓰레기 래핑본)을 만들 수는 있어도 건너뛰기를 유도하지 못한다. 해소는 소유자 기기가 한다 | 안전(M3의 목적 달성) |
| 악의적 승인 기기(XSS·잠금 안 된 기기) | 정상 DEK를 "열 수 없다"고 주장해 새 기기의 열람만 막을 수 있다. 다른 active 기기에 표식 없는 래핑본이 있으면 거부된다. 단일 기기 사용자면 통과한다. 데이터는 지워지지 않고(값 불변, 래핑본 삭제 없음) 승인 기기는 계속 연다. 그 기기를 가진 공격자는 S2(기기 추가)로 이미 전권을 가지므로 새 능력이 아니다 | 수용(D-055 한계에 기록됨) |
| 남의 등록·세대·DEK 지정 | 남의 등록 → `enrollment not found`(404), 다른 세대·남의 DEK·없는 DEK → 모두 같은 409 `bad_data_key`(존재 오라클 없음), 등록의 승인 기기가 아닌 기기 → 409 `enroll_state` | 안전 |
| 유예·분실 선언 중 | 세대 `active`만 통과(세대 행 FOR UPDATE, 활성화와 같은 잠금 순서 세대→등록). loss_pending이면 거부(DB 테스트) | 안전 |
| 상한 3대 | 함수는 device_key 상태를 바꾸지 않는다. 0017 `device_key_active_cap`은 그대로다 | 영향 없음 |
| 활성화 원자성 | 활성화는 여전히 세대 잠금 아래에서 누락을 센다. 건너뛰기도 같은 잠금을 잡으므로 둘은 직렬화된다 | 유지 |
| T1-4 H1(폐기 PoP)·T1-2 H1(재시작 탈취) | 이 변경은 폐기·재시작 경로를 건드리지 않는다. 재시작 뒤에는 옛 세대 DEK가 shredded라 표식이 활성 집계에 들어가지 않는다 | 회귀 없음 |

### 2) 표식 혼동
- 표식은 별도 표에만 있다. `data_key_wrap`·`own_device_wrap`·`data_key_check_wrapped`·`data_key_wrap_check`는 이 표를 읽지 않는다. 열람 API가 쓰레기를 내려줄 일이 없다.
- 0018 파기 배치는 `k.status='active'` DEK를 대상으로 값을 비운다. 표식과 무관하게 동작한다. 건너뛰기로 이미 열린 재입력 표시는 파기 배치의 INSERT가 `ON CONFLICT DO NOTHING`으로 건너뛴다(값은 비워지고 표시 1개 유지). 이상 없음.
- 0024(서명 무효화)는 청구·자식 행 UPDATE 트리거다. 건너뛰기는 청구를 바꾸지 않으므로 섞이지 않는다. 다만 L2를 보라.
- 0017 교체 3함수는 원본과 비교해 표식 조건만 추가됐다(diff로 확인). 잠금 순서·검사 순서는 같다.

### 3) "409이되 approver_unopenable은 커밋" 설계
- 커밋된 표식은 (DEK, 승인 기기)에 대한 주장이다. 다음 시도에서 그 기기는 '다른 기기' 집합에서 빠진다. 건너뛰기 조건을 만족하려면 다음 승인 기기(C)도 소지 증명을 내고 스스로 열 수 없다고 주장해야 한다. 그래서 공격자는 기기 두 대(A·C)의 개인키를 모두 가져야 정상 DEK를 건너뛸 수 있다. 커밋된 표식 하나만으로는 안 된다.
- A·C 교착 해소: A(쓰레기)→409(A 표식 커밋)→재요청·C 승인→C도 쓰레기면 C 표식 + A 표식으로 통과. C가 정상이면 C가 그냥 재래핑한다. API 테스트 4번째 케이스와 DB 테스트 2·3번째 케이스가 이 흐름을 실제로 검증한다. 논리가 맞다.
- 잔여: 표식은 영구이고 해제 경로가 없다(L3·I1).

### 4) `sensitive_reentry_check` 교체
- 허용 조건이 "세대 shredding" **또는** "그 DEK에 `enroll_skipped` 표식"으로 넓어졌다. 그러나 0018이 `bz_jobs`의 INSERT를 회수했으므로 재입력 표시를 넣을 수 있는 주체는 bz_owner DEFINER(파기 배치·이 함수)와 슈퍼유저뿐이다. 앱 역할에 새 쓰기 경로가 열리지 않는다. bz_app은 `resolved_at`·`resolved_via` UPDATE만 가능하고, 트리거 대상 열은 GRANT 밖이다.
- 0018 파기 경로는 첫 조건 그대로 유지된다. 표식 없는 살아 있는 DEK에는 여전히 넣을 수 없다(DB 테스트 5번째 케이스).
- 다만 검사가 DEK 단위라서 표식 이후에는 같은 테넌트·소유자의 무관한 엔티티를 그 DEK로 가리키는 행도 통과한다(P5, I2). 지금 그런 INSERT를 하는 주체가 없으니 비차단이다.

### 5) DEFINER 위생·RLS·감사
- `device_enroll_skip_unrecoverable`: SECURITY DEFINER, `search_path=pg_catalog, pg_temp`, 소유자 bz_owner, PUBLIC EXECUTE 없음. bz_app만 실행할 수 있고 bz_crypto·bz_jobs·bz_operator는 42501이다(DB 테스트로 단언). 본문 객체는 모두 스키마를 붙여 썼다.
- `CREATE OR REPLACE`한 4함수는 기존 소유자·ACL을 유지한다. 끝의 소유자 블록이 다시 bz_owner로 맞춘다.
- 새 표: ENABLE+FORCE. bz_app은 `self_read`(owner_user_id = 현재 사용자) SELECT만 가능하다. INSERT·DELETE는 42501이다(테스트). 쓰기 정책 `internal_skip`은 bz_owner 전용이다.
- 감사: `audit.append(NULL, 'user', v_user, ...)`(플랫폼 체인, 본인 행위자)는 0011 가드(테넌트 NULL 허용, 행위자 = 현재 사용자)를 통과한다. meta는 `outcome·enrollment_id·data_key_id·approver_device_key_id·reentries`로 id·수치만 담는다. 평문은 0이다(테스트가 정규식으로도 확인). 단 DB 기록이라 request_id·IP가 없다(I5).

### 6) API 게이트·멱등·오류 정보
- 게이트 순서는 재래핑 제출과 같다. dev 없음 403 `device_required`, 오래된 MFA 403 `mfa_required`, 증명 없음·틀림·다른 등록 증명 재사용 403 `approver_proof_required`(API 테스트로 단언).
- 증명 문맥: 승인 c(scope = enrollment_id, field type 255, HMAC 라벨 approver)는 폐기 c(대상 기기, 254, revoke 라벨)와 분리돼 있다. 같은 등록 안에서 rewrap·skip·activate에 같은 c를 쓰는 것은 M2 설계대로다.
- 멱등: `skipped` 재시도는 `reentries 0`이고 감사가 추가되지 않는다. 그러나 `other_device`는 호출할 때마다 감사 행이 1개씩 늘어난다(P1, L3).
- 오류 정보: `other_device_can_open`은 본인 기기 중 하나에 래핑본이 있다는 사실만 알린다. 그것은 본인의 기기 목록으로 이미 알 수 있다. 다른 사용자 정보는 새지 않는다.

### 7) front
- G5: `skipUnrecoverable`은 `track:false`로만 부른다. 증명은 헤더로, DEK id는 공개값이다. 응답에는 비밀이 없다. 화면 테스트 `expectStoreClean`이 코드·증명·challenge·래핑본이 store에 없음을 단언한다.
- S3 판정 순서 변경: `!resumed && expectedTotal > unrecoverable.length && submitted === 0`이면 suspicious이고 incomplete보다 먼저 본다. 아래 경우를 따져 봤다.
  - 전부 선점: unrecoverable 0이면 suspicious다(기존과 같다).
  - 열 수 있는 것만 선점하고 쓰레기만 남김: suspicious다(새 테스트).
  - 전부 쓰레기인 정상 사례: incomplete다(새 테스트).
  - 그래서 건너뛰기로 S3를 덮지 못한다. 다만 부분 선점(일부만 선점하고 나머지는 내가 제출)은 이 변경 전에도 탐지되지 않았다(I4). M2 서버 증명이 1차 방어이므로 회귀는 아니다.
- `rewrap_incomplete` → paused "이어서 진행": 재개는 `resumed:true`라 suspicious 판정을 하지 않는다. 그러나 활성화 직전 누락은 그 사이 생긴 새 DEK이고, 선점에는 증명이 필요하다(M2). 안전성이 낮아지지 않는다.
- 확인 문구("이 항목은 복구할 수 없습니다 … 다른 기기가 있다면 계속하지 말고 그 기기에서 승인")와 버튼이 사람 확인 뒤에만 건너뛰기를 부른다(테스트: 확인 전 `/skip`·`/activate` 호출 0).

### 8) characterize(G3)
`back/api/test/characterize/**` 변경 0이다. 숫자 갱신 2건(`auth-security-org-sign.test.ts` 90→91, `docs-api.test.mjs` 95→96)은 엔드포인트 수 드리프트 검사이고 각 파일 주석 규칙에 따른 것이다. characterize 단언이 아니다.

## 지적

### Critical / High
없음.

### Medium
없음.

### Low
**L1(조건). 건너뛰기의 재입력 대상 규칙이 0018과 다르다. 진행 중인 비-draft 청구에 해결하기 어려운 재입력 표시가 생긴다.**
- 위치: `0025:197-224`
- 내용: 0018은 진행 중 청구를 먼저 서명 무효화하고 draft로 되돌린 뒤 값을 비우고 표시한다. 첨부 재입력도 draft 청구에 붙은 경우만 표시한다. 0025는 청구 상태를 그대로 두고 `awaiting_signature·signed·document_ready` 청구의 `values_enc·account_enc`·당사자 필드와, 그 상태 청구의 첨부에도 재입력 표시를 만든다. 메모(`code/D053-M3.md` "0018 파기 배치와 같은 대상 규칙")와도 다르다.
  - 그 결과 서명 대기·서명 완료 청구에 "다시 입력" 표시가 열린다. 그런데 해결(값 재입력)하면 D-054에 따라 서명이 무효화된다. 0024 후속 L2(민감 값 단독 변경은 열린 서명 링크를 회수하지 않음)와 겹치면, 서명 링크가 살아 있는 청구에서 값만 바뀌는 상황이 생길 수 있다.
  - 또 쓰레기 DEK로 암호화된 청구 값은 서명·문서 생성에 쓸 수 없는데도 청구가 그 상태에 머문다.
- 재현: DB 테스트 `back/db/test/m9-enroll-skip.test.ts` 3번째 케이스가 그대로 재현한다(시드 `SEED_M5`의 CLA는 `awaiting_signature`인데 `claim.values_enc` 재입력 표시가 생긴다). 탐침 P2에서 CLA가 `awaiting_signature`인 채로 재입력 표시가 열렸다.
- 개선안: (a) 재입력 표시를 draft 청구로 한정하고 비-draft 청구는 표시 없이 두거나, 또는 (b) 0018처럼 서명 무효화 → draft 복귀를 함께 한다(파괴성이 있으므로 정상 DEK 오주장 시 피해가 커진다. (a)를 권한다). 어느 쪽이든 메모·D-055 문구를 실제 규칙에 맞춘다. 재입력 UI TASK 착수 전에 정한다.

**L2(조건). `approver_unopenable` 표식은 영구적이다. 범위는 (DEK, 기기)이고 세대·시각·해제 경로가 없다. 일시적·오인 주장 1회가 그 기기를 이후 모든 등록에서 "다른 기기가 열 수 있음" 안전망 밖으로 뺀다.**
- 위치: `0025:162-167`(알림 INSERT와 other_device 판정의 `NOT EXISTS ... u.device_key_id = d.id`)
- 시나리오: C가 정상 래핑본을 가진 DEK k에 대해, C에서 승인하다 브라우저 일시 오류(CryptoCoreError로 분류되는 실패)나 사용자 오조작으로 건너뛰기를 누른다. A에 래핑본이 있으면 409이고 C 표식이 커밋된다. 몇 달 뒤 A에서 승인할 때 A가 k를 열지 못하면(또는 A가 오인하면) C가 실제로 열 수 있는데도 건너뛰기가 통과한다. 결과는 새 기기의 열람 상실과 잘못된 재입력 표시다. 데이터는 C에 남는다.
- 재현: DB 테스트 2→3번째 케이스와 같은 순서다. DA1 표식을 남긴 뒤 DA1의 래핑본이 정상이어도 DA2 승인 건너뛰기가 `skipped`가 된다. DB는 래핑본이 정상인지 알 수 없다.
- 개선안: 판정 시 다른 기기의 `approver_unopenable` 표식을 "같은 세대 + 최근 N일" 또는 "그 표식 이후 그 기기 래핑본이 바뀌지 않았음"으로 좁힌다. D-055 되돌림 조건의 "표식 해제 경로"(정상 재래핑 또는 그 기기가 정상 unwrap을 증명하면 표식 삭제)를 후속 TASK로 등록한다. front 확인 문구에 "이 기기에서 이 키를 앞으로도 열 수 없다고 기록됩니다"를 덧붙인다.

**L3. `other_device` 결과는 감사 측면에서 멱등이 아니다.**
- 위치: `0025:165-171`(`audit.append`가 표식 INSERT의 ON CONFLICT 결과와 무관하게 매번 실행된다)
- 영향: 증명을 가진 본인이 같은 요청을 반복하면 플랫폼 체인에 행이 계속 쌓인다. 503 재시도(front `withRecovery`)에서도 중복이 생긴다. 무결성 문제는 아니다.
- 재현: 탐침 P1에서 같은 요청 3회에 감사 3행이 생겼다.
- 개선안: 알림 INSERT의 `ROW_COUNT`가 0이면 감사를 생략하거나, 다른 기기 판정 결과가 이전과 같을 때 기록하지 않는다.

### Info
- **I1.** progress·missing·activate는 표식을 `device_key_id = 새 기기`로만 거르고 `kind`·`enrollment_id`는 보지 않는다(주석은 "enroll_skipped 표식"). 지금은 도달할 수 없다. 새 기기 id는 서버가 `gen_random_uuid()`로 만들고, pending 기기는 승인 기기가 될 수 없으며, 끝난 등록의 pending 기기는 폐기된다. 방어 심층화로 `u.kind = 'enroll_skipped' AND u.enrollment_id = e.id`를 권한다.
- **I2.** `sensitive_reentry_check`의 새 허용 조건은 DEK 단위다(P5). INSERT 주체가 bz_owner 함수뿐이라 지금은 위험하지 않다. 엔티티 단위 대조(`enc_dek_id(해당 열) = lost_data_key_id`)는 비용 대비 효과가 낮아 기록만 남긴다.
- **I3.** 건너뛰기 뒤에도 같은 (DEK, 새 기기)에 래핑본을 낼 수 있다(P3). 그러면 래핑본·표식·재입력 표시가 함께 남는다. 건너뛰기와 재래핑 제출이 같은 DEK로 경합해도 같은 결과다. 소유자 본인 행위이고 열람에는 해가 없다(재입력 표시가 과잉일 뿐이다).
- **I4.** S3 front 판정의 기존 공백: 처음 진행에서 일부만 선점되면 `submitted > 0`이라 탐지되지 않는다(변경 전과 같다). `!resumed && progress.done > submitted + progress.skipped` 같은 보조 신호를 권한다. M2 서버 증명이 1차 방어다.
- **I5.** 감사가 DB에서만 기록되므로 request_id·IP·UA가 비어 있다. 다른 enroll 단계 감사와 대조할 때 상관키가 enrollment_id뿐이다.
- **I6.** `approverWrap: null`의 원인이 암호 실패가 아니라 서버 가시성(`roles.get(tenantId)` 없음 → 조회 생략, `enrollment.ts:689-690`)일 수 있다. 그런데 front는 이를 "복구 불가"로 제시한다. membership 행은 삭제되지 않으므로(status만 바뀜) 지금은 사실상 도달할 수 없다. 이후 RLS·소속 규칙이 바뀌면 모든 기기에 공통으로 생기는 원인이 되어 L2와 함께 안전망을 무력화할 수 있다. 응답에 사유(`approverWrapReason`)를 두거나, skip 라우트에서 소속 없는 테넌트의 DEK를 거부하는 방안을 후속으로 검토하길 권한다.
- **I7.** 오래된 주석: `front/web/src/platform/keystore/enroll/crypto.ts:172` "처리 정책은 후속" → D-055로 처리됨(주석만, 비차단).
- **I8.** front `skipAndContinue`는 DEK마다 순서대로 보낸다. 중간에 `other_device_can_open`이 나면 앞서 건너뛴 DEK의 표식·재입력 표시는 남고 등록은 멈춘다. 앞선 DEK는 다른 기기도 열 수 없다고 판정된 것이라 결과는 타당하다. 사용자 안내에 "일부 항목은 이미 재입력 대상으로 표시됐다"가 없다.

## 결론
- 차단 0. PASS(조건부). 조건은 L1(재입력 대상 규칙을 draft 청구로 맞추거나 0018과 같은 처리로 통일, 문서 정정)과 L2(표식 범위 축소 또는 해제 경로)를 후속 TASK로 등록하는 것이다. 둘 다 오픈 전 처리를 권한다.
- L3·Info는 다음 마이그레이션 때 함께 처리하면 된다.
