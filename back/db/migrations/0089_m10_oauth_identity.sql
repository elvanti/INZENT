-- 소셜 로그인 연동(네이버·카카오·구글, 2026-12-21 사용자 결정).
--  · user_identity: 계정 하나에 업체마다 하나. 같은 업체 계정(provider + subject)은 한 사람에게만 붙는다.
--  · 로그인 전 조회는 DEFINER 함수 app.auth_identity_lookup 하나로만 한다(컨텍스트 없음, 비밀번호 로그인 조회와 같은 방식).
--  · 붙이기·떼기·목록은 본인 문맥(app.user_id)에서 RLS 로만 한다. 가입 직후 붙이기도 새 계정의 본인 문맥에서 한다.
--  · 비밀번호는 그대로 필수다(소셜 가입은 입력을 미리 채울 뿐). 그래서 연동을 떼도 로그인 수단이 남는다.
--  · 업체 access 토큰·refresh 토큰은 저장하지 않는다(프로필을 한 번 읽고 버린다).
-- 0000–0088 은 고치지 않는다.

CREATE TABLE app.user_identity (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES app.app_user(id),
  provider   text NOT NULL CHECK (provider IN ('naver', 'kakao', 'google')),
  subject    text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 255),
  -- 연동할 때 업체가 알려 준 이메일(화면 표시용). 계정 이메일과 다를 수 있다
  email      citext CHECK (char_length(email::text) <= 254),
  linked_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, subject),
  UNIQUE (user_id, provider)
);
ALTER TABLE app.user_identity OWNER TO bz_owner;
ALTER TABLE app.user_identity ENABLE ROW LEVEL SECURITY; ALTER TABLE app.user_identity FORCE ROW LEVEL SECURITY;
CREATE POLICY self_only ON app.user_identity FOR ALL TO bz_app
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
-- 로그인 조회(DEFINER, bz_owner)
CREATE POLICY internal_auth ON app.user_identity TO bz_owner USING (true) WITH CHECK (true);
GRANT SELECT (id, user_id, provider, email, linked_at), INSERT (user_id, provider, subject, email), DELETE
  ON app.user_identity TO bz_app;

-- 소셜 로그인 조회: 연동된 계정(활성)과 그 계정의 TOTP 여부·표식. 연동이 없으면 user_id 가 비고,
-- 업체가 알려 준 이메일이 이미 가입된 계정이면 email_taken(가입으로 넘기지 않고 "로그인 뒤 연동"을 안내한다).
-- 이메일은 업체가 확인한 그 사람 자신의 것이라 가입 여부를 알려도 남의 정보를 드러내지 않는다
CREATE FUNCTION app.auth_identity_lookup(p_provider text, p_subject text, p_email citext)
RETURNS TABLE (user_id uuid, totp_enabled boolean, account_stamp text, email_taken boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid; v_stamp text;
BEGIN
  PERFORM app.auth_assert_no_context();
  SELECT u.id, u.updated_at::text INTO v_user, v_stamp
    FROM app.user_identity i JOIN app.app_user u ON u.id = i.user_id
   WHERE i.provider = p_provider AND i.subject = p_subject AND u.status = 'active' AND u.deleted_at IS NULL;
  RETURN QUERY SELECT v_user,
    CASE WHEN v_user IS NULL THEN false ELSE app.auth_totp_enabled(v_user) END,
    v_stamp,
    p_email IS NOT NULL AND EXISTS (SELECT 1 FROM app.app_user u WHERE lower(u.email::text) = lower(p_email::text) AND u.deleted_at IS NULL);
END $$;
ALTER FUNCTION app.auth_identity_lookup(text, text, citext) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.auth_identity_lookup(text, text, citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_identity_lookup(text, text, citext) TO bz_app;

-- 감사: 연동 붙이기·떼기
INSERT INTO audit.action_code (code) VALUES ('oauth_link'), ('oauth_unlink');
