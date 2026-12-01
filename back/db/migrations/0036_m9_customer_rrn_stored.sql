-- M9 고객 주민번호 13자리 저장 여부(2026-11-28): 보험사 원본 청구서에는 주민번호 전체가 필요해,
-- 저장 안 된 고객을 화면에서 바로 알려 재입력을 받는다. 암호문(rrn_enc)은 bz_app 이 읽을 수 없으므로
-- 내용 없이 있음/없음만 담은 계산 열을 둔다(평문·암호문 노출 없음).
ALTER TABLE app.customer ADD COLUMN rrn_stored boolean GENERATED ALWAYS AS (rrn_enc IS NOT NULL) STORED;
GRANT SELECT (rrn_stored) ON app.customer TO bz_app;
