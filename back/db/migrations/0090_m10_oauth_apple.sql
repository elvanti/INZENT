-- 소셜 로그인에 Apple 을 더한다(2026-12-26 사용자 결정: Figma 로그인 시안의 'Apple로 로그인').
-- 0089 의 provider CHECK 만 넓힌다. 연동·조회 규칙(본인 문맥, DEFINER 조회, 업체 토큰 미저장)은 그대로다.
-- 0000–0089 는 고치지 않는다.

ALTER TABLE app.user_identity DROP CONSTRAINT user_identity_provider_check;
ALTER TABLE app.user_identity ADD CONSTRAINT user_identity_provider_check
  CHECK (provider IN ('naver', 'kakao', 'google', 'apple'));
