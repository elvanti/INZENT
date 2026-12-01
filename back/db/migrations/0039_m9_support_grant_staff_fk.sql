-- 대리 접속 승인(D-030) 대상은 플랫폼 지원 담당자(app.platform_staff)만. 0002 는 staff_user_id 가 app.app_user 를 가리켜
-- 조직 owner·admin 이 아무 가입자에게나 승인 행을 만들 수 있었다(실제 열람은 bz_operator 만이라 무해했지만, 23503 응답 차이로
-- 임의 UUID 가 가입자인지 알 수 있었다). 이제 지원 담당자가 아니면 23503 → API 404.
-- 기존 행은 이력이라 지우지 않는다: NOT VALID 로 새 행·수정분만 검사한다.
ALTER TABLE app.support_access_grant DROP CONSTRAINT support_access_grant_staff_user_id_fkey;
ALTER TABLE app.support_access_grant
  ADD CONSTRAINT support_access_grant_staff_user_id_fkey
  FOREIGN KEY (staff_user_id) REFERENCES app.platform_staff(user_id) NOT VALID;
