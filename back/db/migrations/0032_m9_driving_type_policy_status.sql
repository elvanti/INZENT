-- M9 고객 운전 구분·계약 구분(2026-11-26 사용자 지시, INZENT UI/UX 수정 지시서 1-①③).
--  · app.customer.driving_type: 운전 여부를 영업용(commercial)·자가용(private)·비운전(none) 셋으로. null = 모름.
--    기존 is_driver 는 남겨 두고(가져오기·개요가 읽는다) API 가 driving_type 으로부터 맞춰 쓴다.
--    기존 값은 true → private(영업용인지 모름), false → none 으로 옮긴다.
--  · app.policy.contract_status: 기존 보험(existing)·계약 예정 보험(planned). 기존 행은 existing.
-- 0000–0031은 수정하지 않는다.

ALTER TABLE app.customer
  ADD COLUMN driving_type text CHECK (driving_type IN ('commercial', 'private', 'none'));
UPDATE app.customer SET driving_type = CASE WHEN is_driver THEN 'private' ELSE 'none' END WHERE is_driver IS NOT NULL;

ALTER TABLE app.policy
  ADD COLUMN contract_status text NOT NULL DEFAULT 'existing' CHECK (contract_status IN ('existing', 'planned'));

GRANT SELECT (driving_type), INSERT (driving_type), UPDATE (driving_type) ON app.customer TO bz_app;
GRANT INSERT (contract_status), UPDATE (contract_status) ON app.policy TO bz_app;
