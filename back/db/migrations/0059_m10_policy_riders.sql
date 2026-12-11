-- M10 증권 붙여 넣기로 만든 보험 카드(2026-12-11 사용자 요청: 고객 상세 [가입내역]에서 증권 글을 붙여 넣어 분석하면
-- 가입 중인 보험 카드가 생긴다).
--  · app.policy.insurer_name: 증권 글에서 읽은 보험사 이름(보험사 목록에서 고르지 않은 증권의 표시용). 고른 보험사는 insurer_id.
--  · app.policy.riders: 특약 목록 [{ name, category, amountKrw }]. 원문 증권 글은 저장하지 않는다(화면 메모리에만).
--    category 는 표준 보장 이름(못 맞추면 null), amountKrw 는 원 단위 보장금액(못 읽으면 null).
-- 0000–0058은 수정하지 않는다.

ALTER TABLE app.policy
  ADD COLUMN insurer_name text CHECK (insurer_name IS NULL OR char_length(insurer_name) BETWEEN 1 AND 100),
  ADD COLUMN riders jsonb CHECK (
    riders IS NULL
    OR (jsonb_typeof(riders) = 'array' AND jsonb_array_length(riders) <= 300 AND octet_length(riders::text) <= 65536)
  );

GRANT INSERT (insurer_name, riders), UPDATE (insurer_name, riders) ON app.policy TO bz_app;
