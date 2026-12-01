-- M9 고객 계좌 저장 기본 켜기(2026-11-28 사용자 결정: "계좌를 고객정보에도 저장 가능하게 해").
--  · ref.feature_flag customer_account_storage 기본값만 true. 조직별로 끈 곳은 그대로 꺼짐.
--  · 계좌번호·예금주는 이 기기에서 암호화한 봉투(app.customer_bank_account.account_enc, 0005)뿐, 은행 이름(bank_code)만 평문.
UPDATE ref.feature_flag SET default_enabled = true WHERE key = 'customer_account_storage';
