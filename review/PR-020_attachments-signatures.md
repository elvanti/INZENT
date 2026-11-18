# PR #20 feat/attachments-signatures — 첨부·서명 규칙 엔진(F10·F11) 검수 (2026-11-18, code-reviewer)

결과: **PASS** (차단 없음, 비차단 3건)
대상: packages/shared/src/claim-files/{attachments,signatures}.ts, time/kst.ts, test/claim-files.test.ts, test/time-kst.test.ts, test/poc/claim-files. 기준: schema app.claim_attachment(합계 50장, (claim_id,page_order) 유일 WHERE deleted_at IS NULL), app.signature(UNIQUE(claim_id,party_role)), 템플릿 parties[].signature·same_as.

## 차단
없음.

## 비차단
- N1. `signatures.ts` 동일인 대체가 대체 원본 역할이 `signature:true`인지 검사하지 않는다. 실행 확인: claimant.same_as=[insured], insured.signature=false인데 insured 서명 행이 있으면 claimant 완료로 판정. 정상 데이터에서는 insured 서명 행이 생기지 않으므로 우회 위험은 낮으나 `at.signature` 조건 1줄로 막을 수 있다.
- N2. 같은 사람인지(`sameAs` 입력)는 호출자가 준다. 엔진은 template same_as 허용 여부·순환만 검증하고 실제 claim_party 동일 고객 여부는 보지 않는다. TASK-063/064에서 `sameAsRole`이 DB 값과 일치하는지 확인해야 함. README에 책임 경계 한 줄 권장.
- N3. 첨부 합계 트리거(`enforce_attachment_pages`)가 삭제 행을 세는지 schema에 명시가 없다. 엔진은 활성 행만 센다(실행 확인: 활성 30+삭제 30 상태에서 20장 추가 허용). DB 트리거와 다르면 DB가 거부하므로 안전 방향은 아니지만 구현 시 맞출 것. `planClaimAttachmentAdd`는 rows의 claimId 일치를 확인하지 않음(호출자 책임).

## 스펙 충족·경계 (실행 확인)
- 50장 한도: 49장 + 1장 허용, 49장 + 2장(한 번에 2건) → `over_limit`, `fits=1`, **부분 추가 없음**(성공 시에만 added 반환, 실패 결과에 행 없음). 소수 장수(1.5) 거부. 한도는 min(템플릿 maxPages, 50), 값 없거나 1 미만이면 50.
- 순서: 새 행은 현재 최대 order 뒤로 부여, 삭제 시 1..n 재번호, 삭제 행은 유일 인덱스 대상 밖이라 충돌 없음. ID 중복·재사용 거부, 깨진 행 있으면 추가 거부(막는 쪽).
- 서명: 필수 역할 서명 누락 → missing, preview 해시 불일치 → stale(재서명), 이름 공백·형식 불량 해시·비대면에 링크/commitment 없음 → 미완료, 현재 해시가 비거나 불량이면 미완료, 타 청구 서명·중복 역할·템플릿에 없는 역할은 issues로 ready=false. 순환 same_as는 seen 집합으로 차단(변이로 제거하면 무한 루프로 테스트 시간 초과, 검출은 되나 실패 형태가 hang).
- 시각 해석: `kst.ts`는 #17의 parseConsentTime과 동일 규칙, #21과 파일 내용 동일(diff 확인).

## 검증(실행)
- worktree `scratchpad/pr20`: claim-files + time-kst 29 passed. `vitest run packages/shared` 5 files 143 passed. `tsc --noEmit`(shared) 0, `eslint packages/shared` 0. PoC 빌드·smoke 미검증.
- 변이(원복함): 한도 `>`→`>=` 2건 실패, 한도 +1 2건, stale 무시 1건, same_as 허용 검사 제거 2건, 필수 조건 제거 1건, 순서 부여 변경 1건, commitment 검사 제거 1건 → 모두 검출. 순환 방지 제거는 hang으로 검출.

## shared 경계
R2 위반 없음(`../codes.js`, `../templates/engine.js` 상대 import만). 표현 코드 없음. 공개 API 추가(claim-files export, kst는 index 미export 내부용). index.ts 1줄 추가, 충돌은 판정 제외. `time/kst.ts`와 `time-kst.test.ts`가 #21에도 동일하게 추가됨(동일 내용이라 병합 시 문제는 없을 것이나 사실만 기록).
