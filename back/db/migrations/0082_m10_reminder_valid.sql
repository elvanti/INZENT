-- 앞선 전송을 기다리는 동안 바뀐 상담과 구독은 건너뛴다. 외부 요청 동안 DB 잠금을 잡지 않는다.
CREATE FUNCTION app.push_reminder_valid(p_id uuid, p_at timestamp, p_stage text, p_minutes int,
                                        p_endpoint text, p_key text, p_auth text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_tenant uuid;
  old_tenant text := current_setting('app.tenant_id', true);
  old_job text := current_setting('app.push_job', true);
  valid boolean := false;
BEGIN
  -- 0080처럼 함수 안에서만 전환한다. 마이그레이터는 함수 정의에 사용자 설정을 고정할 수 없다.
  PERFORM set_config('app.push_job', 'on', true);
  SELECT c.tenant_id INTO v_tenant FROM app.consultation c WHERE c.id = p_id;
  IF FOUND THEN
    PERFORM set_config('app.tenant_id', v_tenant::text, true);
    valid := EXISTS (
      SELECT 1 FROM app.consultation c
      JOIN app.consultation_reminder r ON r.consultation_id = c.id
        AND r.fire_at = c.at - make_interval(mins => c.remind_minutes)
      JOIN app.push_subscription s ON s.tenant_id = c.tenant_id AND s.user_id = c.planner_user_id
      JOIN app.membership m ON m.tenant_id = s.tenant_id AND m.user_id = s.user_id AND m.status = 'active'
      JOIN app.app_user u ON u.id = s.user_id AND u.status = 'active'
      WHERE c.id = p_id AND c.tenant_id = v_tenant AND c.status = 'scheduled' AND c.deleted_at IS NULL
        AND c.at = p_at AND c.stage = p_stage AND c.remind_minutes = p_minutes
        AND s.endpoint = p_endpoint AND s.p256dh = p_key AND s.auth = p_auth
    );
  END IF;
  PERFORM set_config('app.tenant_id', coalesce(old_tenant, ''), true);
  PERFORM set_config('app.push_job', coalesce(old_job, ''), true);
  RETURN valid;
END $$;
ALTER FUNCTION app.push_reminder_valid(uuid, timestamp, text, int, text, text, text) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.push_reminder_valid(uuid, timestamp, text, int, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.push_reminder_valid(uuid, timestamp, text, int, text, text, text) TO bz_app;
