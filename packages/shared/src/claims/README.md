# 청구 흐름 엔진 (`packages/shared/src/claims`)

청구 상태 전이와 청구내역(F15), 재청구(A03), 청구내역 엑셀(A05), 고객상세 청구 이력(A07), 일괄 전송 사전 점검(A08)의 순수 로직.
DB(TASK-061)·API(TASK-062)·화면(TASK-067)이 환경 대기라 규칙만 먼저 만든다. 순수 TypeScript이고 외부 호출이 없다. '지금'은 항상 인자로 받는다.

근거: `plan/schema.md` §3-5(app.claim·claim_target·claim_status_history), §5-1·§5-2(전이 규칙), `plan/scope-draft.md` F15·A03·A05·A07·A08.
템플릿 값 검증·렌더는 `templates/`(TASK-060), 문서 생성·전송·서명은 이 엔진 밖이다.

## 파일

| 파일         | 내용                                                                                                                                                                                                            |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`   | `ClaimRecord`(app.claim 의 목록·상태 칸 + 대상 보험사), `ClaimTarget`, `ClaimStatusHistory`, 상태·업권·사고유형 라벨. 상태 값은 `codes.ts` 의 `CLAIM_STATUSES`·`TARGET_STATUSES` 그대로                         |
| `status.ts`  | `CLAIM_TRANSITIONS`(§5-1 표 17줄, `ref.claim_status_transition` 시드 원본), `transitionClaim`(새 레코드 + 이력 한 줄), `nextClaimStatuses`, 대상 전이(§5-2), `aggregateClaimStatus`(대상 → 청구 상태)           |
| `history.ts` | 탭(전체·작성 중·비대면 대기·실패·청구 완료), `filterClaims`, `summarizeClaims`(탭 건수·지급액 합계), `customerClaimHistory`(A07), `updateClaimNotes`(메모·지급액·지급일), `parseClaimAmount`, `softDeleteClaim` |
| `reclaim.ts` | `prepareReclaim`(복제한 새 draft, `reclaim_of_id`), `reclaimChain`(원본부터 재청구 순서)                                                                                                                        |
| `export.ts`  | `claimExportRows`(기본 마스킹), `claimRowsToCsv`(UTF-8 BOM·CRLF·수식 주입 방지), `maskClaimName`                                                                                                                |
| `access.ts`  | 열람·수정·전송·삭제 판단                                                                                                                                                                                        |
| `bulk.ts`    | `planBulkSend`: 고른 청구를 새로 보낼 것·다시 보낼 것·못 보내는 이유로 가르고 대상 수를 센다                                                                                                                    |

## 규칙

- 전이 표는 schema §5-1 과 한 줄씩 같다. `signed → document_ready` 는 문서 생성 경로(DB 의 `bz_crypto`)만 할 수 있다(`actorKind: 'crypto'`).
- `sent`·`canceled` 는 종단이다. `sent` 에서는 메모·지급액만 고친다. 재청구는 새 청구다.
- 전송 시작(`sending`) 첫 시각을 `submittedAt`, 완료 시각을 `completedAt` 에 남긴다. 재시도해도 `submittedAt` 은 바꾸지 않는다.
- 대상 집계: 대기·예약·전송 중이 남아 있으면 `sending`, 취소 뺀 대상이 모두 전달 → `sent`, 모두 실패 → `failed`, 섞이면 `partially_failed`, 모두 취소 → `canceled`.
- 탭은 schema §5-1 표와 같다. `sending`·`canceled` 는 '전체' 탭에서만 보인다.
- 삭제는 `deletedAt`(soft). 전송 중에는 삭제할 수 없다. 삭제한 건은 목록·합계·엑셀에서 빠지고 재청구 사슬에는 남는다.

## 기준 ([제안])

- 지급액·지급일은 청구 완료·일부 실패에서만 적는다. 메모는 상태와 상관없이 4,000자까지.
- 재청구는 청구 완료·일부 실패 건에서만 한다(실패 건은 재시도). 담당 설계사는 원본을 따르고, 만든 사람(`createdByUserId`)은 실제로 누른 사람이다.
- 권한: 열람(담당·owner·admin·배정 assistant), 수정·재청구(담당·배정 assistant), 문서 생성·전송(담당 설계사만 — assistant 는 복호화 불가, S02), 삭제(담당·owner·admin).
- 엑셀은 기본 마스킹(이름 가운데 `*`, 메모 열 없음). 해제는 화면에서 한 번 더 확인한 뒤에만.
- 일괄 전송 한 번에 20건(step-up 5분 안에 처리할 양).
