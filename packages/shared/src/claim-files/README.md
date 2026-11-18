# claim-files — 첨부·서명 규칙 (F10·F11)

`plan/schema.md`의 `app.claim_attachment`·`app.signature` 행 모양과 템플릿 엔진의 `attachments.maxPages`·`resolveParties()`를 따르는 순수 함수.

| 함수 | 하는 일 |
|---|---|
| `claimAttachmentLimit(maxPages?)` | min(템플릿 한도, 50) |
| `summarizeClaimAttachments(rows, maxPages?)` | 삭제 안 된 첨부의 합계·남은 장수·순서, 행 이상 |
| `planClaimAttachmentAdd(rows, items, opts)` | 여러 첨부를 **전부 붙이거나 전부 거부**(한도 초과 시 들어갈 수 있는 장수 `fits`) |
| `reorderClaimAttachments` / `removeClaimAttachment` / `setClaimAttachmentImageMode` | 순서(남은 첨부 전부의 순열만), soft delete 후 1..n 재번호, 원본/스캔 |
| `validateClaimSignature(sig)` | 방법별 필수(비대면 = 서명 링크 + commitment, 대면 = 링크 없음), 해시 형식, 이름·이미지·시각 |
| `checkClaimSignatures({ claimId, parties, signatures, currentPreviewSha256, sameAs })` | 필수 서명 누락, "○○와 동일" 대체, **서명 뒤 문서가 바뀌면 재서명(stale)**, 중복·다른 청구·양식에 없는 역할 |

## 규칙
- `parties`는 템플릿 엔진 `resolveParties(template, values)` 결과를 그대로 넘긴다(필수 여부가 값에 따라 바뀜).
- 동일 토글은 템플릿의 `same_as` 목록에 있는 역할로만 가능. 연쇄(청구인 = 수익자 = 피보험자)는 각 단계가 허용되면 따라가고, 순환·허용 안 된 단계는 `bad_same_as`.
- 장수·순서 번호가 깨진 행이 하나라도 있으면 합계를 믿을 수 없으므로 추가를 막는다(`bad_rows`), 요약의 남은 장수는 0. 새 첨부 ID는 기존 행과 겹치면 안 된다.
- 서명 대상이 하나도 없으면 완료가 아니다(`no_signers`). 이상이 하나라도 있으면 완료가 아니다.
- 이미지 변환·썸네일·암호화 업로드(TASK-065), 서명 패드 UI, 저장은 범위 밖.
