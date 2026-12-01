-- M9 멱등성 자연 키(refactor/idempotency-review.md I-1~I-4, 오픈 전 수정 결정 2026-11-22)
-- 재전송·동시 요청으로 같은 것이 두 번 생기지 않게 DB가 막는 마지막 장치다. API는 이 인덱스 앞에서
-- 기존 행을 찾아 같은 응답을 돌려주고(멱등), 동시 경쟁으로 이 인덱스에 걸린 경우만 23505 를 제약 이름으로 매핑한다.
--  · I-1 첨부: 같은 청구에 같은 파일은 살아 있는 첨부 1개(삭제 후 다시 붙이는 것은 허용)
--  · I-2 재청구: 같은 원본에서 "열린" 재청구 1개. 열림 = 아직 끝나지 않은 상태(아래 목록). 끝난 상태(sent·canceled)
--    가 되면 다시 재청구할 수 있다. 목록은 back/api claims/routes.ts OPEN_RECLAIM_STATUSES 와 같아야 한다(0019 테스트가 대조).
--    · draft·awaiting_signature·signed·document_ready: 보내기 전(draft 로 되돌릴 수 있다) — review/R17-0018_review.md B-1
--    · sending: 발송 중에 새 재청구를 막는다 · failed: 새 재청구 대신 기존 재청구를 다시 보낸다
--      (sending·failed 는 사용자 결정 대기, Master 추천으로 열림에 넣었다)
--    · partially_failed: 전이표(partially_failed→sending) 정합성 때문에 열림(R17-8)
--  · I-3 초대: 같은 조직·같은 이메일의 수락 전 초대 1개. 재요청은 API가 이전 대기 초대를 지우고 새 토큰으로 다시 낸다
--    (토큰은 해시만 저장하므로 이전 링크를 다시 보낼 수 없다 → 회전). 만료된 대기 초대도 같은 방식으로 교체된다
--  · I-4 파일: 같은 DEK·같은 암호문(sha256)의 살아 있는 파일 1개. AES-GCM 무작위 nonce 라 다른 업로드는 암호문이 다르다
-- 고객(I-5)은 자연 키가 없어 클라이언트가 만든 id(PK)로 막는다(API, 스키마 변경 없음).
-- 오픈 전이라 기존 중복 행은 없다고 본다. 중복이 남아 있는 DB 에서는 인덱스 생성이 실패해 마이그레이션이 멈춘다(조용히 지나가지 않는다).

CREATE UNIQUE INDEX attach_file_once ON app.claim_attachment(claim_id, file_id) WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX claim_one_open_reclaim ON app.claim(reclaim_of_id)
  WHERE reclaim_of_id IS NOT NULL AND deleted_at IS NULL
    AND status IN ('draft', 'awaiting_signature', 'signed', 'document_ready', 'sending', 'failed', 'partially_failed');

CREATE UNIQUE INDEX invitation_one_pending ON app.invitation(tenant_id, email) WHERE accepted_at IS NULL;

CREATE UNIQUE INDEX file_once ON app.file_object(data_key_id, sha256_cipher) WHERE deleted_at IS NULL;
