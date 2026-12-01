-- 동의 기록 정정 감사 코드(R66): jobs consent:correct 가 granted_at 을 고칠 때 남기는 감사 action.
INSERT INTO audit.action_code (code, description)
VALUES ('consent_correct', 'consent_record.granted_at 운영자 정정(R66)');
