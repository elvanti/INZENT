-- M9 고객 주민번호 13자리 저장 기본 켜기(2026-11-28 사용자 결정: "주민번호 13자리 저장 켜고" —
-- 보험사 청구서에는 주민번호 뒷자리까지 전부 적어야 청구가 된다). N1(법률 대기)을 사용자가 풀었다.
--  · ref.feature_flag customer_rrn_storage 의 기본값만 true 로. 조직별로 끈 곳(app.tenant_feature_flag enabled=false)은 그대로 꺼진다.
--  · 저장은 여전히 이 기기에서 암호화한 봉투(rrn_enc)뿐이고 가드 트리거(0005 guard_customer_rrn)는 그대로다.
UPDATE ref.feature_flag SET default_enabled = true WHERE key = 'customer_rrn_storage';
