-- 설계사 프로필·모바일 명함·보험사별 사번(2026-12-15 사용자 결정, 참조 시안 "마이페이지").
--  · planner_profile: 조직(테넌트)마다 한 사람 한 줄. 타이틀·명함 휴대폰·팩스·사무실 주소·한 줄 소개·전문 분야·약력·사진.
--    본인만 읽고 쓴다. 이름·이메일은 계정(app_user) 것을 쓴다.
--  · 사진은 공개 사진이다(2026-12-15 사용자 결정): 명함 링크를 받은 사람 누구나 보므로 브라우저 암호화를 하지 않고
--    작은 이미지(브라우저가 줄인 JPEG·PNG·WebP, 300KB 이하)를 DB에 그대로 둔다. 다른 파일의 암호화 규칙은 그대로다.
--  · 명함 링크: card_slug(무작위 22자)가 있으면 공개, 없으면 비공개. 본인이 켜고 끄고 새로 만든다.
--    로그인 없는 명함 조회는 DEFINER 함수 app.planner_card 하나로만 한다(그 사람의 명함 칸만, 활성 구성원일 때만).
--  · planner_insurer_code: 보험사별 사번. 사번만 둔다(보험사 시스템 비밀번호는 저장하지 않음, 2026-12-15 사용자 결정).
-- 0000–0078 은 고치지 않는다.

CREATE TABLE app.planner_profile (
  tenant_id      uuid NOT NULL REFERENCES app.tenant(id),
  user_id        uuid NOT NULL REFERENCES app.app_user(id),
  title          text CHECK (char_length(title) BETWEEN 1 AND 40),
  phone          text CHECK (phone ~ '^[0-9]{8,12}$'),
  fax            text CHECK (fax ~ '^[0-9]{8,12}$'),
  office_address text CHECK (char_length(office_address) BETWEEN 1 AND 200),
  intro          text CHECK (char_length(intro) BETWEEN 1 AND 60),
  specialties    text[] NOT NULL DEFAULT '{}'
                 CHECK (cardinality(specialties) <= 10 AND array_position(specialties, NULL) IS NULL),
  careers        jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(careers) = 'array' AND jsonb_array_length(careers) <= 20),
  photo          bytea CHECK (octet_length(photo) <= 300000),
  photo_mime     text CHECK (photo_mime IN ('image/jpeg', 'image/png', 'image/webp')),
  card_slug      text UNIQUE CHECK (card_slug ~ '^[A-Za-z0-9_-]{22}$'),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id),
  CHECK ((photo IS NULL) = (photo_mime IS NULL))
);
ALTER TABLE app.planner_profile OWNER TO bz_owner;
ALTER TABLE app.planner_profile ENABLE ROW LEVEL SECURITY; ALTER TABLE app.planner_profile FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.planner_profile
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY self_only ON app.planner_profile AS RESTRICTIVE FOR ALL TO bz_app
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
-- 명함 조회(app.planner_card 전용): 그 함수가 트랜잭션 로컬로 건 slug 와 같은 행 하나만(0057 code_lookup 과 같은 방식)
CREATE POLICY card_lookup ON app.planner_profile FOR SELECT TO bz_owner
  USING (card_slug = NULLIF(current_setting('app.card_slug', true), ''));
GRANT SELECT, INSERT (tenant_id, user_id, title, phone, fax, office_address, intro, specialties, careers, photo, photo_mime, card_slug),
  UPDATE (title, phone, fax, office_address, intro, specialties, careers, photo, photo_mime, card_slug, updated_at)
  ON app.planner_profile TO bz_app;

CREATE TABLE app.planner_insurer_code (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenant(id),
  user_id     uuid NOT NULL REFERENCES app.app_user(id),
  insurer_id  smallint NOT NULL REFERENCES ref.insurer(id),
  code        text NOT NULL CHECK (char_length(btrim(code)) BETWEEN 1 AND 40),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, insurer_id)
);
ALTER TABLE app.planner_insurer_code OWNER TO bz_owner;
ALTER TABLE app.planner_insurer_code ENABLE ROW LEVEL SECURITY; ALTER TABLE app.planner_insurer_code FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.planner_insurer_code
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY self_only ON app.planner_insurer_code AS RESTRICTIVE FOR ALL TO bz_app
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
GRANT SELECT, DELETE, INSERT (tenant_id, user_id, insurer_id, code), UPDATE (code) ON app.planner_insurer_code TO bz_app;

-- 공개 명함: slug 로 그 사람 명함 칸 하나. 활성 구성원이 아니면(퇴사·정지) 빈 결과. 끝나면 부른 쪽 설정을 되돌린다
CREATE FUNCTION app.planner_card(p_slug text)
RETURNS TABLE (name text, email text, org_name text, team_name text, title text, phone text, fax text, office_address text,
               intro text, specialties text[], careers jsonb, photo bytea, photo_mime text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_t text := current_setting('app.tenant_id', true);
  v_s text := current_setting('app.card_slug', true);
  v_p app.planner_profile;
BEGIN
  IF p_slug IS NULL OR p_slug !~ '^[A-Za-z0-9_-]{22}$' THEN RETURN; END IF;
  PERFORM set_config('app.card_slug', p_slug, true);
  SELECT * INTO v_p FROM app.planner_profile pp WHERE pp.card_slug = p_slug;
  PERFORM set_config('app.card_slug', coalesce(v_s, ''), true);
  IF v_p.user_id IS NOT NULL THEN
    PERFORM set_config('app.tenant_id', v_p.tenant_id::text, true);
    RETURN QUERY
      SELECT u.name::text, u.email::text, t.name::text, tm.name::text, v_p.title, v_p.phone, v_p.fax, v_p.office_address,
             v_p.intro, v_p.specialties, v_p.careers, v_p.photo, v_p.photo_mime
        FROM app.membership m
        JOIN app.app_user u ON u.id = m.user_id AND u.status = 'active'
        JOIN app.tenant t ON t.id = m.tenant_id
        LEFT JOIN app.team tm ON tm.id = m.team_id AND tm.tenant_id = m.tenant_id
       WHERE m.tenant_id = v_p.tenant_id AND m.user_id = v_p.user_id AND m.status = 'active';
    PERFORM set_config('app.tenant_id', coalesce(v_t, ''), true);
  END IF;
END $$;
ALTER FUNCTION app.planner_card(text) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.planner_card(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.planner_card(text) TO bz_app;
