# R03d·R03e 구현 메모 (2026-11-20, coder)

## R03d — A-5 공개 서명 제출의 익명 쓰기 (오픈 차단)

변경 파일
- `apps/api/src/modules/signing/routes.ts` (publicSignSubmit): 봉투 헤더 검사 뒤, `objectStore.put` 앞에
  `callDb(select 1 from app.sigreq_recipient_keys(token_hash))` 사전 검사를 넣었다.
- `apps/api/test/characterize/signing.test.ts`: A-5 고정 테스트를 "put 0회"로 바꾸고, 잠긴 링크(verified 뒤 5회 오답)와 만료 링크 테스트를 추가했다. 재제출 테스트의 기대도 put 1회에서 0회로 바꿨다(submitted 링크는 사전 검사에서 거부된다).

결정
- 사전 검사 함수는 `sigreq_recipient_keys`를 재사용했다(검수 권고). 이 함수는 `sigreq_lock`으로 행을 찾고(없으면 P0001), 만료를 판정하며, `status = opened AND verified_at IS NOT NULL`이 아니면 P0001을 던진다. callDb가 P0001을 400 `link_unusable`로 바꾸므로 오류 코드는 그대로다. 마이그레이션은 바꾸지 않았다.
  - 부작용: 함수가 만료를 처리하면 상태를 expired로 바꾸지만 같은 함수 안에서 raise하므로 롤백된다. `publicSignKeys`와 같은 동작이다.
  - 수신 키가 0개여도 사전 검사는 통과한다(`planner_keys_missing`은 keys 엔드포인트에서만 낸다). 이 경우는 기존 tx가 거부한다.
- 검사 순서: 형식(zod) → rate limit → 봉투 헤더(400 bad_envelope, DB 없음) → 링크 사전 검사 → put → sigreq_submit tx. 봉투 검사를 앞에 둔 것은 "없는 토큰 + 틀린 봉투" 조합의 오류 코드(bad_envelope)를 바꾸지 않기 위해서다.
- tx 수: publicSignSubmit의 anon tx가 1개에서 2개가 된다(사전 검사 tx 추가). baseline.md:219의 tx 표 갱신이 필요하다. 대안은 한 anon tx 안에서 검사 → put → submit을 하는 것이다. 이 방식은 경쟁 구간이 없지만 저장소 I/O 동안 행 잠금과 연결을 잡고 있게 된다. 디스패치 문구("사전 검사와 tx 사이 경쟁")에 따라 앞의 방식을 골랐다.

확인한 사항
- 경쟁: 사전 검사 뒤 tx 전에 잠김·제출·만료가 일어나도 `sigreq_submit`이 `sigreq_lock`(FOR UPDATE)으로 행을 다시 잠그고 opened·verified를 다시 검사한다(0015:110-111). 그래서 400 link_unusable로 거부되고 DB 행은 남지 않는다. 이 경우에만 고아 객체가 남는다. 남는 경로는 확인된 링크를 가진 사람의 경쟁과 역할 혼합(0015:121) 두 가지다.
- 원자성: tx 내용과 역할 혼합 롤백(0015:121)은 바꾸지 않았다. 해당 테스트(put 2회, 5종 행 불변)는 그대로 통과한다.
- rate limit: `publicLimit`이 핸들러 첫 줄에 있으므로 사전 검사도 IP당 120회/15분 안에 든다. 요청 1건은 1회로 센다(추가 소모 없음).

## R03e — B-1 registerClaimDocuments DEK 고아 (1차, 제안 1)

변경 파일
- `apps/api/src/modules/sensitive/index.ts` (registerClaimDocuments): 기존 tenant tx 안에서 `insertDataKey`보다 먼저 청구 대상 seq를 조회한다. 결과가 0건이면 404 `not_found`, 문서의 targetSeq가 없으면 400 `bad_target`을 던진다. 새 tx는 없다. tx 2개(tenant → crypto)의 수·풀·순서도 그대로다. crypto tx 안의 기존 검사는 경쟁 대비로 남겼다.
- `apps/api/test/characterize/sensitive.test.ts`: 404 경로와 400 bad_target 경로(성공 테스트 안)의 단언을 "DEK 0행"(`dekExists === false`)으로 바꿨다. 409 테스트는 현재 동작(DEK 남음)으로 두고 주석을 달았다.

결정
- 사전 조회에 `c.owner_user_id = 요청자`를 넣었다. tenant(bz_app) 풀은 owner·admin에게 다른 planner의 청구도 보여 주지만, crypto 풀은 소유자 청구만 보여 준다(0007:525·554). 조건이 없으면 owner·admin이 남의 청구에 요청할 때 사전 검사를 통과하고, crypto에서 404가 나면서 DEK가 남는다. 응답 코드는 같은 404다.

어디까지 막았나
- 404(없는 청구·남의 청구·삭제된 청구)와 400 bad_target: 막았다. 사전 검사와 crypto tx 사이에 청구가 삭제되거나 대상이 바뀌는 경쟁 구간에서는 아직 DEK가 남을 수 있다.
- 409 rule_violation(문서 행 트리거의 청구 상태 규칙, 예: draft): 막지 못했다. 트리거 규칙을 앱에서 다시 검사하면 규칙이 두 군데에 생기므로 넣지 않았다. 근본 해결은 제안 2(DEK 삽입을 crypto tx로 옮기기, R9 결정 필요)다.

## 검증 (실제 실행)
- 수정 전 코드(HEAD 파일을 임시로 되돌림) + 새 테스트: characterize signing·sensitive 34건 중 8건 실패. A-5 4건은 "put not called인데 1회 호출", B-1 2건은 "expected true to be false"였다. 나머지 2건은 claimDocumentReady로, 성공 테스트가 중간에 실패해 `uploaded`가 비어서 연쇄로 실패한 것이다.
- 수정 후: characterize signing·sensitive와 기존 `test/signing.test.ts`·`test/documents.test.ts` 4파일, 42건 통과.
- `pnpm lint` 0, `pnpm typecheck` 0, `pnpm format:check` 0(sensitive/index.ts에 prettier 적용), `pnpm test` 0(101 files passed·2 skipped, 1349 tests passed·6 skipped).
- openapi.test.ts 5건 통과, `apps/api/openapi.json` diff 없음.

## 남은 이슈
- `refactor/baseline.md` tx 표: publicSignSubmit을 anon 1개에서 2개로 고쳐야 한다(영역 밖이라 고치지 않았다).
- 고아 객체 정리 잡과 B-1 제안 2는 오픈 후 과제다.
