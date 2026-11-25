# 코드 리뷰 보고서: FN-057 파일 재입력 (`f4bb376`)

- **판정(최종, 재검토 `6377372`)**: **PASS (조건부)** — M1·M2·L1~L7 해소. 남은 지적은 Low·Info뿐이고 병합 조건은 0027(FN-070) 선행 병합뿐(§4 참조)
- 1차 판정(`f4bb376`): FAIL (Medium 2건)
- **검토 대상**: `git show f4bb376` (22 files, +412 / -36)
  - Backend: `back/api/src/modules/sensitive/index.ts`(`closeFileReentries`·`freshFile`·`resolveReplacedFileReentry`·`resolveConsentEvidenceReentries`·`listSensitiveReentries`), `claim-files/routes.ts`(`addAttachment` `replacesAttachmentId`), `customer-records/routes.ts`(`setPolicyCertificate`), `consents/routes.ts`(`recordConsent`)
  - Spec / Docs: `back/api/openapi.json`, `front/web/src/platform/api/generated.ts`, `docs/api/{claims,consents,policies,sensitive}.md`, 기능정의서 v1.5 FN-057 행
  - Frontend: `features/key-loss/{reentryApi.ts,ReentryNotice.tsx,index.ts}`, `features/claims/{api.ts,flows.ts,ClaimDetail.tsx,claims.module.css}`, `features/customers/{api.ts,RecordPanels.tsx}`
  - Tests: `back/api/test/sensitive-reentry.test.ts`(+4), `front/web/test/features/key-loss/file-reentry.test.tsx`(+2)
- **대조 근거**: 0017(`sensitive_reentry` RLS `owner_scope_upd`), 0018 `key_shred_batch` 파일 표시 규칙, 0025 enroll-skip 표시·`data_key_unrecoverable`(`self_read`), 0007/0019/0020/0024 `claim_attachment` 가드·RLS·서명 무효화, 0013 동의 증빙 트리거, D-053/D-054/D-055

---

## 1. 심각도별 지적 사항

### Medium (수정 필요 — FAIL 사유)

#### [M1] 표시는 파일 단위인데 닫기는 "한 자리" 기준 — 같은 파일을 쓰는 다른 자리가 남아도 표시가 닫힌다
- **위치**:
  - `back/api/src/modules/sensitive/index.ts` `resolveReplacedFileReentry`(조건 `r.entity_id = oldFileId and freshFile(new)`)
  - 호출부 `claim-files/routes.ts` `addAttachment`(바꾸기), `customer-records/routes.ts` `setPolicyCertificate`
  - (DB 근거) `0017` `reentry_one_open(entity_type, entity_id, field)` — 표시는 파일당 1개. `0019` `attach_file_once`는 `(claim_id, file_id)` 단위라 **같은 파일을 다른 청구에 다시 첨부할 수 있다**. `setPolicyCertificate`의 `check()`도 용도·소유자만 보므로 **같은 증권 파일을 여러 계약에 걸 수 있다**.
- **이유**:
  `sensitive_reentry`는 `file_object` 하나에 열린 표시 1개다. 반면 목록(`listSensitiveReentries`)은 그 파일이 걸린 **모든 살아 있는 자리**(계약 증권·청구 첨부)를 보여 준다. 잃은 파일 F가 청구 A·B(둘 다 draft)의 첨부이거나 계약 P1·P2의 증권일 때, A(또는 P1)에서만 새 파일로 바꾸면 F의 표시가 닫히고 B(P2)는 여전히 파기된(`deleted_at` 설정)/열 수 없는 F를 가리키는데 배지·안내가 사라진다. 커밋이 내세운 불변식("떼기·삭제만으로는 닫지 않음", 즉 다시 올린 경우에만 닫음)이 다른 자리에서는 깨진다. 동의 증빙은 `resolveConsentEvidenceReentries`가 "이 파일을 쓰는 살아 있는 동의 종류 전부"를 확인해 이 문제를 이미 피하고 있어, 세 경로가 서로 다른 규칙으로 닫는다.
  정상 UI는 매번 새 파일을 올려 공유가 잘 생기지 않지만, API로는 막혀 있지 않다(첨부 재사용·증권 재사용 둘 다 성공).
- **재현(임시 프로브 테스트, 실행 후 삭제)**: 같은 파일 F를 청구 A·B에 첨부(B 쪽 `201`) → F에 표시 → B 목록 `[{field:'claim_attachment', refId:<B 첨부>}]` → A에서 새 파일로 바꾸기 `201` → F 표시 `open = false`, **B 목록 `[]`**(B는 여전히 F를 첨부 중).
- **개선안**:
  `resolveReplacedFileReentry` 조건에 "바꾼 뒤에도 이 파일을 쓰는 다른 살아 있는 자리가 없을 것"을 더한다.
  ```sql
  and not exists (select 1 from app.claim_attachment x join app.claim c on c.id = x.claim_id
                   where x.file_id = r.entity_id and x.deleted_at is null and c.deleted_at is null)
  and not exists (select 1 from app.policy p where p.certificate_file_id = r.entity_id and p.deleted_at is null)
  ```
  (RLS로 안 보이는 자리가 남는 경우를 피하려면 DEFINER 헬퍼로 판정하는 편이 안전하다.) 공유 케이스(두 청구에 같은 파일 첨부 → 한쪽만 바꾸면 열린 채 유지) 테스트를 추가한다. 또는 반대로 파일 재사용 자체를 API에서 막는 결정을 D-053 쪽에 남긴다.

#### [M2] 첨부·동의 증빙 경로는 새 파일의 본문 업로드 여부를 확인하지 않고 표시를 닫는다
- **위치**:
  - `back/api/src/modules/claim-files/routes.ts` `addAttachment`(바꾸기 분기, `resolveReplacedFileReentry` 호출 전 업로드 확인 없음)
  - `back/api/src/modules/consents/routes.ts` `recordConsent`(`resolveConsentEvidenceReentries` 호출 전 확인 없음)
  - 비교: `customer-records/routes.ts` `setPolicyCertificate`는 `deps.objectStore.exists(key)`로 확인 후 409 `documents_not_uploaded`
  - `sensitive/index.ts` `freshFile`은 `file_object` 행(살아 있음·DEK 조건)만 본다
- **이유**:
  `registerFile`은 메타 + DEK만 만들고 본문은 `PUT /files/:id/content`에서 봉투 헤더(DEK id = 등록 DEK)를 검사해 저장한다. 즉 서버가 "새 키로 실제 다시 올렸다"를 확인할 수 있는 유일한 지점이 업로드다. 지금은 등록만 하고 본문을 올리지 않은 파일(업로드 실패 후 재시도 로직 버그, 다른 클라이언트, 의도적 호출)로도 첨부 바꾸기·동의 기록이 성공하고 재입력 표시가 **영구히 닫힌다**(`reentry_resolved` 감사까지 남음). 그 뒤 청구 PDF 생성·전송 단계에서야 본문 없음이 드러나고, 그때는 어떤 자리를 다시 올려야 하는지 안내가 없다. 세 경로 중 증권만 업로드를 확인해 규칙도 어긋난다.
- **재현(임시 프로브 테스트, 실행 후 삭제)**: `registerFile`만 하고 `PUT /files/:id/content`는 하지 않은 새 파일로 `addAttachment { replacesAttachmentId }` → `201`, 잃은 파일 표시 `open = false`.
- **개선안**:
  증권과 같은 방식으로, 트랜잭션 전에 새 파일의 `storage_key`를 읽어 `objectStore.exists`를 확인한다. 최소한 표시를 닫을 때(바꾸기 `replacesAttachmentId`가 있거나 동의 `evidenceFileId`가 있을 때)는 409 `documents_not_uploaded`로 거절하거나, 업로드가 확인되지 않으면 닫기만 건너뛴다. 본문 미업로드 파일로는 닫히지 않는 테스트를 추가한다(지금 테스트 헬퍼 `file()`은 항상 업로드까지 해서 이 경로를 검증하지 않는다).

---

### Low (개선 권장)

#### [L1] 철회만 남은 동의 증빙 표시는 관계없는 다음 `recordConsent`에서 재입력 없이 닫힌다(그 전까지는 보이지도 않음)
- **위치**: `sensitive/index.ts` `resolveConsentEvidenceReentries`, `listSensitiveReentries`의 `consent_evidence` 분기(`c.revoked_at is null`)
- **이유**: 바깥 조건 `r.entity_id in (select evidence_file_id from consent_record where customer_id = X ...)`은 철회된 기록도 포함하고, 안쪽 `not exists (... o.revoked_at is null ...)`은 철회된 기록을 빼므로 그 파일을 쓰는 동의가 모두 철회됐으면 **어떤 종류든 새 증빙과 함께 동의를 기록하는 순간** 닫힌다(감사 `method: planner_input`). 목록도 철회 기록을 빼므로 그 전까지는 화면에 보이지 않는다. 철회된 동의의 증빙은 청구에 쓰이지 않으니 실해는 작지만, "다시 받았을 때만 닫는다"는 문서(`docs/api/consents.md`) 설명과 다르고 감사가 사실과 다르다.
- **개선안**: 바깥 조건에 `exists (... o.revoked_at is null)`를 요구하거나, 철회로 자리가 사라진 표시는 별도 `resolved_via`(예: 보관 대상 아님)로 닫는 규칙을 문서화한다.

#### [L2] 대리(assistant) 쓰기에서는 `data_key_unrecoverable` 검사가 조용히 통과한다
- **위치**: `sensitive/index.ts` `freshFile`의 `not exists (select 1 from app.data_key_unrecoverable u ...)`, (DB) `0025` `self_read`(`owner_user_id = app.current_user_id()`)
- **이유**: 표시를 닫을 수 있는 사람은 `owner_writable`(소유자 + 배정 assistant)인데, `data_key_unrecoverable`은 소유자 본인만 읽힌다. assistant 요청에서는 행이 보이지 않아 `not exists`가 항상 참이 된다. 실행 순서(표시 → 새 파일 DEK 생성 → 소유자가 새 기기 등록에서 그 DEK를 건너뜀 → assistant가 그 파일로 바꾸기)가 필요해 가능성은 낮고, 이 경우 새 파일에도 별도 표시가 생겨 완전히 묻히지는 않는다. 구현자가 이미 인지한 한계다.
- **개선안**: `app.data_key_unrecoverable` 조회를 DEFINER 함수(예: `app.dek_recoverable(k uuid)`)로 감싸 RLS와 상관없이 판정하거나, 한계를 D-055 영향·한계 항목에 적는다. assistant 경로 테스트(닫힘·안 닫힘 모두)를 추가한다.

#### [L3] 쓰기 권한이 없는 사용자의 바꾸기 요청은 403이 아니라 404
- **위치**: `claim-files/routes.ts` `addAttachment` 바꾸기 분기(`update ... returning` 0행 → 404 `not_found`)
- **이유**: 청구를 읽을 수는 있지만 `owner_writable`이 아닌 사용자(예: 같은 조직의 다른 설계사·관리자)는 `via_claim_upd` USING 때문에 0행이 되어 "첨부를 찾을 수 없습니다"를 받는다. 바꾸기 없이 추가하면 같은 사용자가 42501 → 403을 받으므로 같은 엔드포인트 안에서 응답이 갈린다(정보 노출은 줄어드는 방향이라 보안 문제는 아니다).
- **개선안**: 0행이면 `select 1 from app.claim_attachment where id = ... and claim_id = ... and deleted_at is null`(SELECT 정책은 읽기 범위)로 다시 확인해 보이면 403, 아니면 404로 나눈다. `setPolicyCertificate`의 `check()` 재확인 패턴과 맞춘다.

#### [L4] 바꾸기 요청의 `fileId`가 같은 청구의 다른 살아 있는 첨부에 이미 있으면 바꾸지 않고 201로 성공한다
- **위치**: `claim-files/routes.ts` `addAttachment` 멱등 분기(`same`)가 바꾸기 분기보다 먼저 실행됨
- **이유**: `replacesAttachmentId = a`, `fileId` = 첨부 b의 파일이면 `same`이 b를 찾아(속성이 같으면) 현재 목록을 그대로 돌려준다. a는 그대로이고 표시도 열린 채인데 클라이언트는 성공으로 받는다. 재전송 멱등(I-1)을 지키려는 분기라 정상 재시도(이미 a를 지우고 같은 파일로 바꾼 뒤의 재전송)와 구분이 필요하다.
- **개선안**: `same`이 있고 `replacesAttachmentId`가 있으면, a가 이미 삭제됐는지(재전송)를 확인해 아니면 409 `already_attached`로 거절한다.

#### [L5] 닫기 감사에 "어느 자리를 어떤 파일로 바꿨는지"가 없다
- **위치**: `sensitive/index.ts` `closeFileReentries`의 `audit(... meta: { method: 'planner_input' })`
- **이유**: 파일 표시는 자리(계약·첨부·동의 기록)와 새 파일로 닫히는데, 감사에는 이전 파일 id만 있다. 첨부 바꾸기는 이전 첨부 삭제를 따로 감사하지도 않아(`removeAttachment`와 같음), 사후에 "무엇으로 해결됐는지"를 추적할 수 없다. 증권은 `certificate_detached` 감사가 있어 일부 복원된다.
- **개선안**: meta에 `newFileId`, `slot`(`policy_certificate`·`claim_attachment`·`consent_evidence`)과 자리 id를 넣는다(개인정보 아님).

#### [L6] 화면: 바꾸기 실패(404·409) 때 캐시를 무효화하지 않아 낡은 배지가 남는다
- **위치**: `front/web/src/features/claims/api.ts` `addAttachment.invalidatesTags`(`_e ? []`)
- **이유**: 다른 탭·기기에서 먼저 바꿨거나 지운 첨부를 다시 바꾸려 하면 404가 나는데, 첨부 목록·`Reentry` 태그가 새로 고쳐지지 않아 같은 배지·입력이 계속 보이고 사용자는 같은 오류를 반복한다.
- **개선안**: 404/409(`attachment_conflict`·`not_found`)일 때는 `{ type: 'Attachment', id }`·`{ type: 'Reentry', id }`를 무효화한다.

#### [L7] 테스트 공백 — 권한·격리·경계 경로가 비어 있다
- **위치**: `back/api/test/sensitive-reentry.test.ts` 신규 4건, `front/web/test/features/key-loss/file-reentry.test.tsx` 신규 2건
- **이유**: 정상 경로(증권 바꾸기·떼기·첨부 바꾸기·동의 두 종류)와 "잃은 DEK 재사용" 반례는 좋다. 그러나 다음이 없다: (1) 다른 설계사 `Q`/다른 조직이 파일 표시를 목록에서 보지 못함(`refId` 노출 범위), (2) assistant가 바꾸기로 닫음, (3) 비-draft 청구 바꾸기 409 `claim_locked`(+ 표시 유지), (4) 표시보다 먼저 만든 다른(살아 있는) DEK의 파일로는 닫히지 않음(`k.created_at > r.created_at`), (5) 철회 동의(L1), (6) 공유 파일(M1), (7) 본문 미업로드(M2), (8) 바꾸기 후 D-054 서명 무효화. 화면 테스트는 동의 증빙 배지(`증빙 다시 받기 필요`)를 다루지 않는다.
- **개선안**: 위 (1)~(4)·(8)은 이번에 추가, 나머지는 M1·M2·L1 수정과 함께 추가한다.

---

### Info (참고 사항)

- **I1 자리 없는 파일 표시는 보이지도 닫히지도 않는다**: 0018/0025는 용도 `id_card` 파일에도 표시를 만들지만 이 용도를 쓰는 자리(쓰기 API)가 없다. 삭제된 계약의 증권, 모두 철회된 동의의 증빙(L1), 지워진 첨부도 같다. `docs/api/sensitive.md`에 "자리가 없는 파일 표시는 목록에 나오지 않는다"를 적어 두는 편이 좋다.
- **I2 고객 담당자 이관 시 표시 소유자 불일치**: 증권 파일·표시의 `owner_user_id`는 예전 담당자다. 고객이 다른 설계사로 넘어가면 새 담당자에게 표시가 보이지 않을 수 있고(`owner_visible`) 바꿔도 `owner_scope_upd`에 막혀 조용히 닫히지 않는다(오류도 없음). 이관 기능이 생길 때 함께 다룬다.
- **I3 내용 검증의 한계(설계상)**: 서버는 업로드 봉투 헤더의 DEK id만 확인하며, 그 암호문이 실제 증권·동의서인지, 잃은 평문을 다시 담았는지는 알 수 없다. 표시 닫기는 "새 키로 무언가를 다시 올렸다"까지만 보장한다 — 기존 D-055 한계와 같은 성격이라 문서에 한 줄로 남기면 충분하다.
- **I4 CSS**: `claims.module.css`에 `.fileLabel` 규칙이 두 번 선언됐다(하나로 합칠 것). 첨부 행은 표시가 있을 때만 `memberRow`(줄바꿈 허용)로 바꾸고 `fileLabel`에 `min-width: 0; max-width: 100%`를 줘 360px에서 입력이 넘치지 않게 한 방향은 맞다. 증권 행은 `panelHead`(줄바꿈 없음) 안의 `pager`(줄바꿈)에 배지·보기·떼기·입력이 모두 들어가므로 좁은 화면에서 왼쪽 상품명 칸이 크게 눌릴 수 있다(이번 리뷰에서 실제 360px 렌더링은 확인하지 않았다).
- **I5 동의 바꾸기 단위**: 한 종이 동의서(파일 하나)로 여러 종류를 받았으면, 종류 전부를 새 증빙으로 다시 받아야 닫힌다. 화면은 종류별 배지로 이를 보여 주므로 일관되지만, 일부만 다시 받았을 때 상단 안내(`ReentryNotice`)는 계속 남는다는 점을 문구에 담으면 덜 혼란스럽다.
- **I6 좋았던 점**: 닫기를 쓰기 트랜잭션 안에서 RLS(`owner_scope_upd`)로 처리해 별도 닫기 API가 없는 점, 잃은 DEK 재사용·표시 이전 DEK·복구 불가 DEK를 모두 막는 `freshFile` 조건, 바꾸기가 같은 순서·같은 잠금(청구 행 → advisory) 안에서 이뤄져 0007 draft 가드·50장 합계·0024 서명 무효화를 그대로 통과하는 점, 떼기·삭제만으로는 닫지 않는 점은 설계 의도와 맞다.

---

## 2. 반박 점검 항목별 상세 검토 결과

### 1) 권한·테넌트 격리
- 닫기 `UPDATE app.sensitive_reentry`는 `tenant_isolation` + `owner_scope_upd`(`owner_writable(owner_user_id) and resolved_at is null`)를 그대로 따른다. 표시 소유자 = 잃은 DEK 소유자 = 파일 소유자이고, 첨부·증권·동의 증빙은 DB가 "파일 소유자 = 청구/고객 담당자"를 강제하므로(0007 `claim_attachment_guard`, `setPolicyCertificate` `check()`, 0013 트리거) 다른 담당자 표시를 닫을 수 없다. 다른 조직 표시는 RLS로 닫히지 않는다.
- 목록 `listSensitiveReentries`의 파일 분기는 `sensitive_reentry`(`owner_scope_read`)·`policy`·`consent_record`·`claim_attachment` 각각의 RLS 아래에서 조인되므로 보이지 않는 자리의 `refId`가 새지 않는다. `refId`는 자리 행 id이고 파일 id·키 id는 노출하지 않는다.
- assistant: 닫기 자체는 가능(`owner_writable`), 단 `data_key_unrecoverable` 검사가 무력화됨 → **L2**. 쓰기 권한 없는 사용자 바꾸기 404 → **L3**.

### 2) 새 키로 실제 다시 입력하지 않고 닫을 수 있는가
- 잃은 DEK 재사용(`k.id <> r.lost_data_key_id`), 표시 이전에 만든 DEK(`k.created_at > r.created_at`), 파기된 DEK(`k.status = 'active'`), 복구 불가 표식 DEK, 같은 파일 다시 걸기(`cur.old !== fileId` / 첨부 `same` 분기)는 모두 닫히지 않는다.
- 남는 구멍: 다른 자리의 공유 파일(**M1**), 본문 미업로드 파일(**M2**), 철회만 남은 동의(**L1**), assistant의 복구 불가 검사 무력화(**L2**).
- 경합: 첨부는 청구 행 잠금(`FOR NO KEY UPDATE`) → advisory 잠금 순서로 직렬화되어 같은 첨부 동시 바꾸기는 한쪽이 404. 증권은 `version` 조건 UPDATE로 직렬화. 표시 UPDATE는 행 잠금이라 중복 닫기·중복 감사가 생기지 않는다.

### 3) 첨부 바꾸기의 원자성·D-054
- 지우기(UPDATE `deleted_at`) → 넣기(INSERT 같은 `page_order`) → 표시 닫기가 한 트랜잭션이다. INSERT가 50장 초과·소유자 불일치로 실패하면 지우기도 되돌려진다. `attach_order` 유일 인덱스는 지운 행을 빼므로 같은 순서 재사용이 충돌하지 않는다.
- 지우기 UPDATE도 `claim_attachment_guard`(BEFORE UPDATE)를 타 `assert_claim_draft`가 먼저 막으므로 비-draft 청구는 409 `claim_locked`. 0024 트리거가 지우기·넣기 모두에서 서명 무효화·링크 회수를 일으키고, 화면은 `Signature`·`SigningLink` 태그를 무효화한다(D-054와 맞음).

### 4) 동의 증빙 닫기 논리
- "그 파일을 쓰는 살아 있는 동의 o마다, 같은 고객·같은 동의 종류로 표시 뒤 새 키 증빙을 가진 살아 있는 동의 n이 있을 것"을 정확히 표현한다(`n.customer_id = o.customer_id`로 고객 간 공유 파일도 맞게 처리). 거부(`granted = false`) 기록도 n이 될 수 있으나 그 경우 동의 상태가 '거부'가 되어 청구가 막히므로 우회가 아니다. 철회 기록 처리만 **L1**.

### 5) API·문서 정합성
- `openapi.json`(`refId`, `replacesAttachmentId`), `generated.ts`, `docs/api/*.md`, 기능정의서 FN-057 행이 구현과 맞는다. operation 수 변화 없음(새 엔드포인트 없음). 기능정의서 "남음"에서 파일 재입력이 빠진 것은 맞으나 I1(자리 없는 표시) 한계를 적어 두기를 권장.

### 6) 화면·캐시
- `listSensitiveReentries`가 `{Reentry, entityId}`와 `{Reentry, LIST}`를 함께 제공하고, 증권 바꾸기·계약 삭제·동의 철회는 LIST, 첨부 추가·삭제와 동의 기록은 대상 id를 무효화한다 — 고객 id를 모르는 증권 경로에서 LIST를 쓴 판단은 적절하다. 실패 시 무효화 누락만 **L6**.
- `useReentryRefs`는 조회 실패 시 빈 집합이라 안내 기능이 막혀도 기존 화면이 깨지지 않는다. 다시 올리기 입력은 `editable`/`canWrite`일 때만 보인다.

---

## 3. 검증 실행 내역 (실측 결과)

| 검증 항목 | 실행 조건 | 결과 | 비고 |
|---|---|---|---|
| `pnpm lint` | worktree | **PASS** (`exit 0`) | `eslint .` |
| `pnpm format:check` | worktree | **PASS** (`exit 0`) | 모든 파일 Prettier 준수 |
| `pnpm typecheck` | worktree | **PASS** (`exit 0`) | back/api·back/jobs·front/web·packages 전부 |
| API 테스트 `sensitive-reentry`·`claim-files`·`customer-certificate`·`consents`·`idempotency/claim-attachments`·`openapi` | `vitest run --no-file-parallelism` | **PASS** (`6/6 files, 34/34 tests`, 127s) | 신규 파일 재입력 4건 포함 |
| 화면 테스트 `features/key-loss/*`(5)·`claims.test.tsx`·`customers.test.tsx`·`claims-sensitive.test.tsx` | `vitest run --no-file-parallelism` | **PASS** (`8/8 files, 72/72 tests`) | `file-reentry.test.tsx` 2건 포함 |
| M1·M2 재현 프로브(`back/api/test/zz-probe-reentry.test.ts`, 임시) | 단독 실행 후 **삭제** | 재현됨 | M1: B 목록 표시 사라짐·표시 닫힘 / M2: 미업로드 파일로 닫힘. 작업 트리에 남은 변경 없음(이 보고서만) |
| 360px 실제 렌더링 | 미실시 | - | CSS 정적 검토만(I4) |


---

## 4. 재검토 (`6377372`)

### 4-1) 지적별 해소 여부
| 지적 | 반영 | 판정 |
|---|---|---|
| M1 공유 자리 | `closeFileReentries`에 `and not app.file_slot_live(r.entity_id)` 추가(0028 DEFINER). 바꾼 이전 자리는 같은 트랜잭션에서 먼저 지우거나 떼므로 함수에 잡히지 않는다(같은 트랜잭션의 변경이 보인다). 진행 중 청구(draft~document_ready)와 살아 있는 계약(고객도 살아 있음)만 센다. 보낸 청구는 0018 표시 규칙과 같이 세지 않는다. 공유 첨부와 공유 증권 테스트 모두 있음 | **해소** |
| M2 본문 미업로드 | `addAttachment`(바꾸기일 때)와 `recordConsent`(증빙 있을 때)가 트랜잭션 전에 `storage_key`를 읽고 `objectStore.exists`를 확인해 없으면 409 `documents_not_uploaded`. 보이지 않는 파일은 키가 없어 검사를 건너뛰지만, 그 경우 뒤의 DB 트리거나 가드가 거절한다. `storage_key`는 바뀌지 않으므로 TOCTOU 문제가 없다. 첨부·동의 모두 테스트 있음 | **해소** |
| L1 철회 동의 | 대상을 "새 기록 `nr`와 같은 고객·같은 종류의 살아 있는 다른 기록이 쓰던 증빙"으로 좁혔다. 철회만 남은 파일은 닫히지 않는다(테스트 있음, 문서에 한계로 적음) | **해소** |
| L2 assistant의 복구 불가 검사 | `app.dek_unrecoverable(k.id)`(DEFINER)로 바꿨다 | **해소**(테스트 공백 R-L1) |
| L3 403/404 | UPDATE가 0행이면 읽기 RLS로 다시 조회해 보이면 403, 아니면 404. 다른 조직은 404, 같은 조직이지만 쓸 수 없는 사용자는 403(테스트 있음) | **해소** |
| L4 무응답 성공 | `same` 분기에서 바꿀 첨부가 아직 살아 있으면 409 `already_attached`. 재전송은 이전 첨부가 이미 지워져 있어 현재 목록을 돌려준다 | **해소** |
| L5 감사 meta | `slot`·`slot_id`·`new_file_id`를 넣고 `AUDIT_META_KEYS`에 추가했다. 모두 행 id라 개인정보가 아니다 | **해소** |
| L6 실패 시 캐시 | 404·409면 `Attachment`·`Reentry` 태그를 무효화한다 | **해소** |
| L7 테스트 | 격리, assistant, 비-draft 409, 표시 이전 키, D-054 서명 무효, M1, M2, L1, 감사 meta, 화면 동의 배지가 추가됐다 | **대체로 해소**(R-L1) |
| I4 CSS | `.fileLabel` 중복 규칙을 하나로 합쳤다 | 해소 |

### 4-2) DEFINER 함수 점검 (`0028_m9_file_reentry_checks.sql`)
- **search_path**: `SET search_path = pg_catalog, pg_temp`이고 본문의 객체는 모두 `app.` 스키마로 한정해 부른다. `app.current_tenant()`도 한정 호출이라 하이재킹 경로가 없다.
- **권한**: 소유자는 `bz_owner`(NOBYPASSRLS)이고 `PUBLIC` EXECUTE는 회수, `bz_app`에만 부여했다. `invariants.test.ts`가 통과했다.
- **테넌트 도출**: 인자로 받지 않고 세션 GUC `app.current_tenant()`에서 얻는다. 본문에서 `x.tenant_id`·`p.tenant_id`·`k.tenant_id`로 직접 거르고, 소유자 `bz_owner`에게도 permissive `tenant_isolation`(대상 역할 없음)이 적용되므로 이중으로 막힌다. 다른 테넌트 id를 넣으면 항상 `false`다.
- **오라클 가능성**: 불리언만 돌려준다. 이 함수를 부를 수 있는 것은 서버 코드(`bz_app`)뿐이고 API 사용자는 SQL을 직접 실행할 수 없다. API를 통해 관찰할 수 있는 것은 "내 표시가 닫혔는가"뿐인데, 파일·자리 소유자는 DB가 같게 강제하므로(첨부 가드·증권 `check()`) 호출자가 원래 볼 수 있는 자리 이상을 알 수 없다. 남는 정보는 같은 테넌트 안에서 추측 불가능한 uuid의 사용 여부뿐이라 실해가 없다(Info).
- **실패 방향(Info)**: 테넌트 GUC가 비어 있으면 두 함수 모두 `false`가 되어 판정만 놓고 보면 닫는 쪽(fail-open)이다. 그러나 같은 문장의 `sensitive_reentry` UPDATE도 `tenant_isolation`에 막혀 0행이므로 실해는 없다. 방어적으로 `app.current_tenant() IS NULL`이면 `file_slot_live`가 `true`, `dek_unrecoverable`이 `true`를 돌려주게(fail-closed) 하는 것을 다음 마이그레이션 때 고려할 만하다.

### 4-3) 재검토에서 새로 나온 지적
- **[R-L1] DEFINER 판정 자체를 검증하는 테스트가 없다 (Low)**: `dek_unrecoverable`이 실제로 닫기를 막는지(플래너·assistant 각각), 그리고 0028 두 함수가 다른 테넌트 id에 `false`를 돌려주는지를 확인하는 DB 테스트가 없다. assistant 닫기 테스트는 정상 경로만 본다. `back/db/test`에 0028 단위 테스트를 추가하는 것을 권장한다(병합을 막지는 않음).
- **[R-I1] 동의 재수집 경로 제한 (Info)**: 닫기는 증빙 파일을 붙인 `recordConsent`에서만 일어난다. 대면 서명처럼 증빙 없이 다시 받으면 표시가 남는다. 화면은 종이 동의서 업로드만 제공하므로 지금은 문제가 없다.
- **[R-I2] 동작 변경 (Info)**: `recordConsent`는 이제 표시가 없어도 본문 미업로드 증빙을 409로 거절한다(문서에 반영됨). 화면 흐름은 업로드 뒤에 기록하므로 영향이 없다.

### 4-4) 기존 결함 평가 — assistant가 `GET /recipient-keys`에서 `generation: null`을 받음
- **사실 확인**: `back/api/src/modules/devices/routes.ts` `recipientKeys`는 `app.key_generation`을 `bz_app`으로 직접 조회한다. 0003 `self_read`(`user_id = app.current_user_id()`) 때문에 assistant가 배정 플래너의 세대를 읽지 못해 `null`이 나온다. 화면 `uploadEncryptedFile`은 `!rk.generation`이면 `noKeyMessage`를 던지므로, **assistant는 화면에서 대리 암호화 업로드(첨부·증권·동의 증빙)와 새 DEK 생성을 전혀 할 수 없다.** FN-057의 다시 올리기 입력도 assistant에게는 보이지만 누르면 안내 오류로 끝난다.
- **심각도**: **Medium(별도 결함)**. 보안 문제는 아니다(fail-closed, 데이터 노출 없음). 대신 문서화된 assistant 대리 입력 기능의 가용성 결함이다. `f4bb376` 이전부터 있던 문제이고 이번 변경이 만들거나 악화시키지 않았다. 서버 쪽 assistant 닫기 경로는 API 테스트로 검증됐다.
- **이번 병합 차단 여부**: **차단하지 않는다.** 별도 TASK로 처리한다. 개선 방향은 `app.recipient_keys()`가 세대를 함께 돌려주거나, `owner_writable` 범위에서만 답하는 DEFINER `app.recipient_generation(owner)`를 두는 것이다. 화면 assistant 업로드 회귀 테스트도 함께 추가한다.

### 4-5) 재검토 검증 실행 내역
| 항목 | 조건 | 결과 |
|---|---|---|
| `pnpm lint` · `pnpm format:check` · `pnpm typecheck` | 0027 임시 복사 상태 | **PASS** (`exit 0`) |
| vitest: API `sensitive-reentry`·`claim-files`·`customer-certificate`·`consents`·`idempotency/claim-attachments`·`openapi`·`audit`, DB `invariants`·`migrate`, 화면 `features/key-loss/*`(5)·`claims`·`customers` | `--no-file-parallelism` | **PASS** (`16/16 files, 119/119 tests`) |
| 0027 임시 파일 | 실행 뒤 삭제, 스테이징 안 함 | `git status`에는 이 보고서 수정만 남음 |

### 4-6) 최종 판정
**PASS (조건부)**. 조건: 0028이 0027 다음 번호라 FN-070의 0027이 먼저 병합돼야 한다. 남은 Low(R-L1)와 Info는 후속으로 처리해도 된다. assistant `recipient-keys` 세대 결함(Medium)은 FN-057과 별개의 기존 결함으로 따로 TASK를 만든다.
