-- M10 미청구 조회 CODEF 중계의 요청 상태(2026-12-11 사용자 결정 B: DB에는 상태만, 결과는 서버 메모리에서 한 번 전달).
--  · 브라우저가 조회마다 요청 번호(uuid)를 만들어 보낸다. 같은 번호가 다시 오면(버튼 두 번·네트워크 재시도) CODEF를 다시 부르지 않고
--    이 표의 상태를 돌려준다. 호출 횟수(unclaimed_count_call)도 처음 한 번만 센다.
--  · 요청은 접수만 하고 바로 돌아가고(Cloudflare 응답 100초 제한), 결과는 브라우저가 상태를 물어 받아 간다.
--  · 이 표에는 상태만 둔다. 입력값·응답·결과는 싣지 않는다(AGENTS.md §5 CODEF 예외 그대로).
--  · 330초(서버 CODEF 대기 한도 300초 + 여유)가 지나도 running 이면 실패로 본다(서버 재시작 등으로 끝을 못 적은 경우).
-- 0000–0059는 수정하지 않는다.

CREATE TABLE app.unclaimed_relay (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES app.tenant(id),
  request_id  uuid NOT NULL REFERENCES app.unclaimed_request(id),
  api         text NOT NULL CHECK (api IN ('medical','insurance','register')),
  two_way     boolean NOT NULL,
  status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','failed')),
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  CHECK ((status = 'running') = (finished_at IS NULL))
);
CREATE INDEX unclaimed_relay_request ON app.unclaimed_relay(request_id);
ALTER TABLE app.unclaimed_relay OWNER TO bz_owner;

ALTER TABLE app.unclaimed_relay ENABLE ROW LEVEL SECURITY; ALTER TABLE app.unclaimed_relay FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.unclaimed_relay
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
-- 앱은 이 표를 직접 읽거나 쓰지 않는다(GRANT 없음). 아래 DEFINER 함수만
CREATE POLICY owner_all ON app.unclaimed_relay TO bz_owner USING (true) WITH CHECK (true);

-- 끝을 못 적은 running 은 실패로 보이게 한다
CREATE FUNCTION app.unclaimed_relay_effective(p_status text, p_created timestamptz) RETURNS text
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN p_status = 'running' AND p_created < clock_timestamp() - interval '330 seconds' THEN 'failed' ELSE p_status END
$$;

-- 접수. 처음 보는 번호면 호출 횟수를 세고(확인·동의·상한 검사 포함) running 을 남긴 뒤 started = true.
-- 이미 있는 번호면 세지 않고 지금 상태와 started = false. 다른 링크·다른 조회의 번호면 거부
CREATE FUNCTION app.unclaimed_relay_start(p_token_hash bytea, p_id uuid, p_api text, p_two_way boolean)
RETURNS TABLE (status text, started boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; x app.unclaimed_relay%ROWTYPE;
BEGIN
  IF p_id IS NULL THEN RAISE EXCEPTION 'unclaimed relay: id required'; END IF;
  r := app.unclaimed_lock_verified(p_token_hash);   -- 링크 행 잠금: 같은 번호의 동시 접수가 한 줄로 선다
  SELECT * INTO x FROM app.unclaimed_relay WHERE id = p_id;
  IF x.id IS NOT NULL THEN
    IF x.request_id <> r.id OR x.api <> p_api OR x.two_way <> p_two_way THEN RAISE EXCEPTION 'unclaimed relay: id mismatch'; END IF;
    PERFORM app.sigreq_public_ctx(NULL);
    RETURN QUERY SELECT app.unclaimed_relay_effective(x.status, x.created_at), false;
    RETURN;
  END IF;
  PERFORM app.unclaimed_count_call(p_token_hash, p_api, p_two_way);
  INSERT INTO app.unclaimed_relay (id, tenant_id, request_id, api, two_way) VALUES (p_id, r.tenant_id, r.id, p_api, p_two_way);
  PERFORM app.sigreq_public_ctx(NULL);
  RETURN QUERY SELECT 'running'::text, true;
END $$;

-- 끝 적기(서버가 CODEF 응답을 받은 뒤). 링크가 그 사이 만료돼도 적는다. running 일 때만 바뀐다
CREATE FUNCTION app.unclaimed_relay_finish(p_token_hash bytea, p_id uuid, p_ok boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN RAISE EXCEPTION 'unclaimed link: public context only'; END IF;
  UPDATE app.unclaimed_relay x SET status = CASE WHEN p_ok THEN 'done' ELSE 'failed' END, finished_at = clock_timestamp()
   WHERE x.id = p_id AND x.status = 'running'
     AND x.request_id = (SELECT q.id FROM app.unclaimed_request q WHERE q.token_hash = p_token_hash);
END $$;

-- 상태 읽기. 그 링크의 번호가 아니면 NULL
CREATE FUNCTION app.unclaimed_relay_status(p_token_hash bytea, p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v text;
BEGIN
  IF NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN RAISE EXCEPTION 'unclaimed link: public context only'; END IF;
  SELECT app.unclaimed_relay_effective(x.status, x.created_at) INTO v
    FROM app.unclaimed_relay x JOIN app.unclaimed_request q ON q.id = x.request_id
   WHERE x.id = p_id AND q.token_hash = p_token_hash;
  RETURN v;
END $$;

REVOKE EXECUTE ON FUNCTION app.unclaimed_relay_effective(text, timestamptz),
  app.unclaimed_relay_start(bytea, uuid, text, boolean), app.unclaimed_relay_finish(bytea, uuid, boolean),
  app.unclaimed_relay_status(bytea, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.unclaimed_relay_start(bytea, uuid, text, boolean), app.unclaimed_relay_finish(bytea, uuid, boolean),
  app.unclaimed_relay_status(bytea, uuid) TO bz_app;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
