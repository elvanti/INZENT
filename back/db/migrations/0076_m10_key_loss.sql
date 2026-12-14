-- 기기 분실 선언(SPEC 2.1): 기기를 모두 잃어 기존 기기 승인으로 새 기기를 더할 수 없을 때의 복구 경로.
-- 0029(D-060)가 옛 분실·파기(데이터 재암호화·재입력 표시)를 지웠다. 서버 측 봉투 암호화로 바뀐 뒤 업무 데이터는 테넌트 키로
-- 풀리므로 '파기'는 그 세대 기기 폐기(래핑본 삭제·세션 폐기, 기존 트리거)와 세대 shredded 표시뿐이다. 기기 키로만 감싼 옛 값은
-- 기기가 없으면 이미 못 여니 더 지우지 않는다.
--  · 요청(본인, API가 최근 TOTP 확인): 선언 링크 토큰 30분. 이전 미사용 선언 링크는 무효
--  · 선언(메일 링크, 컨텍스트 없음): active → loss_pending, 유예 24시간(0017 전이 트리거가 강제). 그 세대 기기에 묶인 세션 폐기,
--    열린 기기 등록 취소, 메일 취소 링크 토큰(유예 끝까지)
--  · 취소: 로그인한 본인(최근 TOTP) 또는 메일 취소 링크. 아직 loss_pending이면 active로
--  · 마무리(본인, 첫 기기 재등록 직전에 API가 부른다): 유예가 끝난 loss_pending → shredding → 기기 전부 generation_shred 폐기 → shredded.
--    서버 cron 없이 사용자가 새 기기를 만들 때 끝낸다. 그 뒤 0018 device_first_setup이 다음 세대로 시작한다
--  · 유예 중에는 그 세대 기기를 세션에 묶지 못한다(아래 auth_session 트리거). 잃은 기기로 다시 로그인해도 쓰지 못한다
-- auth_session revoke_reason 'key_loss'는 이력 보존용(0031)이라 쓰지 않고 device_revoked를 쓴다.

INSERT INTO audit.action_code (code) VALUES ('key_loss_request');

CREATE TABLE app.key_loss_token (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL,
  generation  int  NOT NULL,
  purpose     text NOT NULL CHECK (purpose IN ('declare','cancel')),
  token_hash  bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, generation) REFERENCES app.key_generation(user_id, generation),
  CHECK (expires_at > created_at)
);
CREATE INDEX key_loss_token_live ON app.key_loss_token(user_id) WHERE used_at IS NULL;
ALTER TABLE app.key_loss_token OWNER TO bz_owner;
ALTER TABLE app.key_loss_token ENABLE ROW LEVEL SECURITY; ALTER TABLE app.key_loss_token FORCE ROW LEVEL SECURITY;
-- 앱 역할 권한 없음: 아래 DEFINER 함수(bz_owner)만 읽고 쓴다
CREATE POLICY internal_key_loss ON app.key_loss_token TO bz_owner USING (true) WITH CHECK (true);

-- 1) 요청
CREATE FUNCTION app.key_loss_request(p_token_hash bytea) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); v_gen int; v_exp timestamptz := now() + interval '30 minutes';
BEGIN
  IF octet_length(p_token_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  SELECT g.generation INTO v_gen FROM app.key_generation g WHERE g.user_id = v_user AND g.status = 'active' FOR UPDATE;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'key loss: no active key generation'; END IF;
  UPDATE app.key_loss_token k SET used_at = now() WHERE k.user_id = v_user AND k.purpose = 'declare' AND k.used_at IS NULL;
  INSERT INTO app.key_loss_token (user_id, generation, purpose, token_hash, expires_at)
  VALUES (v_user, v_gen, 'declare', p_token_hash, v_exp);
  RETURN v_exp;
END $$;

-- 2) 선언
CREATE FUNCTION app.key_loss_declare(p_token_hash bytea, p_cancel_token_hash bytea)
RETURNS TABLE (loss_user_id uuid, cooldown_until timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.key_loss_token%ROWTYPE; v_until timestamptz := now() + interval '24 hours';
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_cancel_token_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  UPDATE app.key_loss_token k SET used_at = now()
   WHERE k.token_hash = p_token_hash AND k.purpose = 'declare' AND k.used_at IS NULL AND k.expires_at > now()
  RETURNING * INTO t;
  IF t.id IS NULL THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  UPDATE app.key_generation g SET status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = v_until
   WHERE g.user_id = t.user_id AND g.generation = t.generation AND g.status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  INSERT INTO app.key_loss_token (user_id, generation, purpose, token_hash, expires_at)
  VALUES (t.user_id, t.generation, 'cancel', p_cancel_token_hash, v_until);
  -- 진행 중이던 기기 등록은 취소(정리 트리거가 pending 기기 폐기). 선언을 취소해도 되살리지 않는다
  UPDATE app.device_enrollment e SET status = 'cancelled', completed_at = now()
   WHERE e.user_id = t.user_id AND e.status IN ('pending','code_verified','rewrapping');
  UPDATE app.auth_session s SET revoked_at = now(), revoke_reason = 'device_revoked'
    FROM app.device_key d
   WHERE d.id = s.device_key_id AND d.user_id = t.user_id AND d.generation = t.generation AND s.revoked_at IS NULL;
  RETURN QUERY SELECT t.user_id, v_until;
END $$;

-- 취소 공통(내부): loss_pending → active, 남은 링크 무효
CREATE FUNCTION app.key_loss_cancel_for(p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE app.key_generation g SET status = 'active', loss_declared_at = NULL, loss_cooldown_until = NULL
   WHERE g.user_id = p_user AND g.status = 'loss_pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'key loss: nothing to cancel'; END IF;
  UPDATE app.key_loss_token k SET used_at = now() WHERE k.user_id = p_user AND k.used_at IS NULL;
END $$;

-- 3a) 취소(로그인한 본인)
CREATE FUNCTION app.key_loss_cancel() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM app.key_loss_cancel_for(app.device_ctx_user());
END $$;

-- 3b) 취소(메일 취소 링크). 토큰이 발급된 세대가 지금 loss_pending일 때만
CREATE FUNCTION app.key_loss_cancel_by_token(p_token_hash bytea) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.key_loss_token%ROWTYPE;
BEGIN
  PERFORM app.auth_assert_no_context();
  UPDATE app.key_loss_token k SET used_at = now()
   WHERE k.token_hash = p_token_hash AND k.purpose = 'cancel' AND k.used_at IS NULL AND k.expires_at > now()
  RETURNING * INTO t;
  IF t.id IS NULL THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.key_generation g WHERE g.user_id = t.user_id AND g.generation = t.generation
                 AND g.status = 'loss_pending') THEN
    RAISE EXCEPTION 'key loss not accepted';
  END IF;
  PERFORM app.key_loss_cancel_for(t.user_id);
  RETURN t.user_id;
END $$;

-- 4) 마무리(본인). 유예가 끝난 loss_pending이 있으면 파기하고 그 세대 번호를, 없으면 NULL
CREATE FUNCTION app.key_loss_finish_self() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); g app.key_generation%ROWTYPE;
BEGIN
  SELECT * INTO g FROM app.key_generation x WHERE x.user_id = v_user AND x.status = 'loss_pending'
     AND x.loss_cooldown_until <= now() FOR UPDATE;
  IF g.id IS NULL THEN RETURN NULL; END IF;
  UPDATE app.key_generation SET status = 'shredding' WHERE id = g.id;   -- 유예 경과는 0017 전이 트리거가 다시 본다
  -- 폐기 트리거가 래핑본 삭제(0003)·세션 폐기·열린 등록 취소(0017)를 한다
  UPDATE app.device_key d SET status = 'revoked', revoked_at = now(), revoke_reason = 'generation_shred'
   WHERE d.user_id = v_user AND d.generation = g.generation AND d.status IN ('pending','active');
  UPDATE app.key_loss_token k SET used_at = now() WHERE k.user_id = v_user AND k.used_at IS NULL;
  UPDATE app.key_generation SET status = 'shredded', shredded_at = now() WHERE id = g.id;
  RETURN g.generation;
END $$;

-- 유예·파기 중인 세대의 기기는 세션에 묶지 못한다(바인딩 경로가 여럿이라 표에 건다). 문구는 0031 bind_device와 같게 해
-- API가 같은 404(device_not_found)로 돌려준다
CREATE FUNCTION app.auth_session_device_generation_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- 없는 기기는 FK(23503)가 거부하게 둔다
  IF NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = NEW.device_key_id) THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key d JOIN app.key_generation g ON g.user_id = d.user_id AND g.generation = d.generation
                 WHERE d.id = NEW.device_key_id AND g.status = 'active') THEN
    RAISE EXCEPTION 'bind device: not an active device of the user (key generation under loss declaration)';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_session_device_generation_check BEFORE INSERT OR UPDATE OF device_key_id ON app.auth_session
  FOR EACH ROW WHEN (NEW.device_key_id IS NOT NULL) EXECUTE FUNCTION app.auth_session_device_generation_check();

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['app.key_loss_request(bytea)', 'app.key_loss_declare(bytea, bytea)', 'app.key_loss_cancel_for(uuid)',
                           'app.key_loss_cancel()', 'app.key_loss_cancel_by_token(bytea)', 'app.key_loss_finish_self()',
                           'app.auth_session_device_generation_check()'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO bz_owner', f);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION app.key_loss_request(bytea), app.key_loss_declare(bytea, bytea), app.key_loss_cancel(),
  app.key_loss_cancel_by_token(bytea), app.key_loss_finish_self() TO bz_app;
