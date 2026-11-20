# R02b A 묶음: 특성화 테스트 결과와 결함 후보

> 작성: tester 세션(debugger 역할), 2026-11-20. 기준: main `8308899` 이후 작업 트리. 제품 코드는 바꾸지 않았다.
> 테스트: `apps/api/test/characterize/{signing,claim-files,claims,customer-records,customers}.test.ts` (5개 파일, 55개 테스트)

## 1. operationId별 커버

baseline §6 번호를 함께 적는다. "원자성"은 실패한 뒤 DB 행(과 audit)이 그대로인지를 단언한 것이다. 두 종류로 나눈다.

- **중간 롤백형**: 쓰기가 일부 일어난 뒤(또는 쓰기 중에) tx 안에서 실패하는 경로다. 원자성을 실제로 검증한다.
- **사전 검사형**: 쓰기 전에 끝나는 경로다(permit, RLS 0행, 0행 갱신, 입력 검사). 리팩터 때 검사 순서가 바뀌는 것을 잡는다.

delete 계열은 핸들러에 중간 실패 지점이 없어서 사전 검사형만 있다(reviewer 판단과 같다).

- **2026-11-20 검수 반영**: 공개 서명 audit(DB 함수가 기록)을 단언했다. publicSignSubmit 중간 롤백, verify 전체 일치, locked 전이를 추가했다.
- **순서 의존 제거**: signing·claim-files·customer-records는 테스트마다 자기 청구·링크·고객을 만든다. `-t`로 단독 실행해도 통과한다(signing 5건 단독 실행으로 확인).
- 테스트 수: 52 → 55.

| # | operationId | 성공 | 대표 오류(상태·error.code) | audit | 원자성·부수효과 |
|---|---|---|---|---|---|
| 12 | issueSigningLink | 201 형태, 청구 awaiting_signature | 409 link_open, 400 insured_birth_date_required, 404 not_found, 403 forbidden(assistant) | sigreq_create 1행 | **중간 롤백형**: link_open(insert의 23505) 시 링크 1개·audit 불변. 사전 검사형: 생년월일 없음 시 draft 유지·링크 0, 403 시 링크 0 |
| 13 | revokeSigningLink | 204, status revoked | 404 not_found(이미 회수·없음), 403 forbidden(assistant) | 기록 없음(고정) | 사전 검사형: 403일 때 링크 상태 불변 |
| 14 | publicSignOpen | 200 형태, pending→opened | 400 validation_failed, 400 link_unusable(없는 토큰) | **sigreq_open 1행**(DB 함수 0015:49, 두 번째 열람은 기록 안 함) | 없는 토큰일 때 audit 불변 |
| 15 | publicSignVerify | 200 `{ok,status,remainingAttempts}` 전체 일치, attempts가 행에 남음. **5회 실패 → locked**(남은 0, 이후 맞는 값도 ok=false, keys 거부) | 400 validation_failed, 400 link_unusable | **sigreq_locked 1행**(0015:82, locked 전이 때만) | — |
| 16 | publicSignKeys | 200 형태 | 400 link_unusable(확인 전, locked 후) | 해당 없음(읽기) | — |
| 17 | publicSignSubmit | 200 signed, 링크 submitted, 저장소 키 = 파일 행 storage_key, data_key·wrap·file·signature 각 +1 | 400 link_unusable(요청 안 한 역할, 없는 토큰, 재제출), 400 bad_envelope | **sigreq_submit 1행**(0015:137) | **중간 롤백형**: insured+contractor 제출 → data_key·wrap·첫 서명 insert 뒤 0015:121에서 raise → data_key·wrap·file·signature·audit 수 불변, 링크 opened·청구 awaiting_signature 유지(저장소 객체 2개는 고아로 남음). 사전 검사형: 재제출, bad_envelope(put 0). **A-5**: 없는 토큰도 put 1회 후 400(현재 동작, 수정 후 이 테스트를 바꾼다) |
| 18 | listSigningLinks | 200 LinkOut 형태 | 401 unauthorized | 해당 없음 | — |
| 19 | deleteClaim | 204, deleted_at 기록 | 404 not_found(재삭제), 403 forbidden(assistant) | delete(claim) 1행, 실패하면 늘지 않음 | 사전 검사형(permit): 403 시 deleted_at null, audit 0 |
| 20 | removeRelation | 204, 양방향 2행 삭제 | 404 not_found(다른 planner·없는 관계) | 기록 없음(고정) | 사전 검사형(RLS 0행): 다른 planner일 때 2행 그대로 |
| 21 | updatePolicy | 200, version+1 | 409 version_conflict, 404 not_found(다른 planner) | 기록 없음(고정) | 사전 검사형(0행 갱신): 409 시 행 값·version 불변 |
| 22 | deletePolicy | 204 | 404 not_found(다른 planner·재삭제) | delete(policy) 1행, 실패하면 늘지 않음 | 사전 검사형(RLS 0행): 다른 planner일 때 행 살아 있음, audit 0 |
| 24 | reorderAttachments | 200, 1..n 재배열 | 400 bad_order, 409 claim_locked(signed) | 기록 없음(고정) | **중간 롤백형**: claim_locked(DB 트리거) 시 순서 불변. 사전 검사형: bad_order |
| 25 | removeAttachment | 200, 남은 첨부 당김, 소프트 삭제 | 404 not_found, 409 claim_locked(signed) | 기록 없음(고정) | **중간 롤백형**: claim_locked(DB 트리거) 시 삭제·순서 불변 |
| 26 | listAttachments | 200 형태, signed에서도 읽힘 | 404 not_found | 해당 없음 | — |
| 27 | listCustomers | 200, 이름순, RLS, 초성 검색 | 400 validation_failed, 401 unauthorized | 해당 없음 | — |
| 28 | listClaims | 200 { items, total } | 400 validation_failed, 401 unauthorized | 해당 없음 | — |
| 29 | listRelations | 200 형태 | 404 not_found(다른 planner 고객) | 해당 없음 | — |
| 30 | listPolicies | 200 형태(상태·만기·월 보험료) | 404 not_found | 해당 없음 | — |
| 31 | listSignatures | 200 빈 목록·서명 행 형태 | 401 unauthorized | 해당 없음 | — |

## 2. 결함 후보 (테스트는 현재 동작에 맞췄다. 판단은 Master·사용자 몫)

| ID | 대상 | 현재 동작 | 왜 의심스러운가 | 고정한 테스트 |
|---|---|---|---|---|
| A-1 | listSignatures | 없는 청구 id도 200 `{ items: [] }`를 준다 | 같은 모듈 listAttachments는 404 not_found를 준다. 응답이 일관되지 않다 | claim-files.test.ts 「없는 청구도 404가 아니라 200 빈 목록」 |
| A-2 | listSigningLinks | 없는 청구 id도 200 `{ items: [] }`를 준다 | A-1과 같다 | signing.test.ts 같은 이름 |
| A-3 | revokeSigningLink | audit을 남기지 않는다 | 발급(sigreq_create)은 audit을 남긴다. 회수는 고객 접근을 끊는 보안 조치라 감사 대상일 가능성이 높다 | signing.test.ts 「revokeSigningLink 성공 … audit 기록 없음」 |
| A-4 | revokeSigningLink | 회수한 뒤에도 청구가 awaiting_signature로 남는다 | 열린 링크가 없는데 "서명 대기" 상태다. 새 링크 발급이나 draft 전이를 설계사가 따로 해야 한다. 의도인지 확인이 필요하다 | 같은 테스트 마지막 단언 |
| A-5 | publicSignSubmit | 객체 저장소에 먼저 쓰고 DB 제출이 실패하면 고아 객체가 남는다. **DB에 없는 토큰으로도 put이 된다**(reviewer P1, 이 테스트로 고정). **오픈 차단 결함으로 판정됐고 coder가 수정할 예정이다** | 코드 주석(signing/routes.ts:337)상 의도된 동작이고 "정리 잡 대상"이다. 다만 공개 엔드포인트라 형식이 맞는 요청을 반복하면 저장소가 계속 커진다(한도는 IP당 15분 120회). 정리 잡이 있는지는 확인하지 못했다(미검증) | signing.test.ts 「publicSignSubmit 오류(현재 동작: 고아 객체 남음)」 |
| A-6 | removeRelation, removeAttachment, reorderAttachments, updatePolicy | audit을 남기지 않는다 | deletePolicy·deleteClaim은 `delete` audit을 남긴다. removeRelation은 **하드 삭제**인데도 기록이 없다. 어떤 쓰기를 감사할지 기준이 필요하다 | 각 성공 테스트의 `auditCount()` 불변 단언 |

## 3. 참고

- **객체 저장소 관찰 방법**: 하네스(`support.ts`)는 FakeObjectStore 인스턴스를 노출하지 않는다. 그래서 `vi.spyOn(FakeObjectStore.prototype, 'put')`으로 관찰했다. support.ts는 고치지 않았다.
- **헬퍼 중복**: 각 파일의 signup·member 헬퍼는 기존 테스트에서 복사했다. 파일 영역이 정해져 있어 공용 헬퍼를 따로 만들지 않았다.
- **prettier 적용 범위**: `.prettierignore`의 `test/` 패턴 때문에 apps/api/test 아래 파일은 prettier 검사 대상이 아니다(기존 테스트와 같다). typecheck는 apps/api tsconfig `include: ["src","test"]`로 검사된다.
