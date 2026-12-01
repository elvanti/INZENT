-- M9 device setup: 첫 기기 등록·키 설정 확인·세션 기기 연결 (scope-draft §5 (a) 온보딩, D-024, TASK-031 서버 부분)
-- 범위: 키가 하나도 없는 사용자의 '첫 기기'만. 두 번째 기기부터의 등록·승인(N29 미결: 기존 기기가 재래핑)은 여기서 열지 않는다.
-- DB가 강제하는 것:
--  · 첫 기기는 키 세대가 아직 없는 본인만 등록할 수 있다(세대 1 + active 기기 1). 이미 있으면 거부 — 이후 기기는 승인 경로 전용
--  · 공개키는 현재 허용 알고리즘(hpke-p256)의 비압축 점(65바이트, 0x04 시작)만, 지문(sha256)은 DB가 계산
--  · 키 설정 확인(key_setup_done_at, '분실 시 복구 불가' 고지)은 active 기기가 있을 때만
--  · 세션의 기기(access 토큰 dev 클레임 원천)는 본인 세션 + 본인 active 기기만

-- 규칙 트리거·함수(DEFINER, bz_owner)가 쓰는 내부 경로
CREATE POLICY internal_setup ON app.key_generation FOR INSERT TO bz_owner WITH CHECK (true);
CREATE POLICY internal_setup ON app.device_key FOR INSERT TO bz_owner WITH CHECK (true);

CREATE FUNCTION app.device_first_setup(p_public_key bytea, p_alg text, p_platform text, p_label text, p_storage_persisted boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); v_id uuid := gen_random_uuid();
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'device setup requires user context only'; END IF;
  IF p_alg IS DISTINCT FROM 'hpke-p256-sha256-aes256gcm' OR octet_length(p_public_key) <> 65 OR get_byte(p_public_key, 0) <> 4 THEN
    RAISE EXCEPTION 'device setup: unsupported public key';
  END IF;
  IF EXISTS (SELECT 1 FROM app.key_generation g WHERE g.user_id = v_user) THEN
    RAISE EXCEPTION 'device setup: keys already set up (add devices through approval)';
  END IF;
  INSERT INTO app.key_generation (user_id, generation) VALUES (v_user, 1);
  INSERT INTO app.device_key (id, user_id, generation, alg, public_key, public_key_sha256, platform, label, status, approved_at, storage_persisted)
  VALUES (v_id, v_user, 1, p_alg, p_public_key, sha256(p_public_key), p_platform, left(p_label, 50), 'active', now(), p_storage_persisted);
  RETURN v_id;
END $$;

CREATE FUNCTION app.key_setup_ack() RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); v_at timestamptz;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'key setup ack requires user context'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.user_id = v_user AND d.status = 'active') THEN
    RAISE EXCEPTION 'key setup ack: no active device';
  END IF;
  UPDATE app.app_user SET key_setup_done_at = COALESCE(key_setup_done_at, now()) WHERE id = v_user RETURNING key_setup_done_at INTO v_at;
  RETURN v_at;
END $$;

CREATE FUNCTION app.auth_session_bind_device(p_session uuid, p_device uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'bind device requires user context'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = p_device AND d.user_id = v_user AND d.status = 'active') THEN
    RAISE EXCEPTION 'bind device: not an active device of the user';
  END IF;
  UPDATE app.auth_session SET device_key_id = p_device
   WHERE id = p_session AND user_id = v_user AND revoked_at IS NULL AND expires_at > now();
  IF NOT FOUND THEN RAISE EXCEPTION 'bind device: session not found'; END IF;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.device_first_setup(bytea, text, text, text, boolean), app.key_setup_ack(),
  app.auth_session_bind_device(uuid, uuid) TO bz_app;

-- ───────── 소유자 = bz_owner (0002~0011과 같은 블록) ─────────
DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
