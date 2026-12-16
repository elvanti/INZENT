-- 상담 일정 알림(웹 푸시, 2026-12-16 사용자 결정: Firebase 대신 브라우저 표준 웹 푸시).
--  · push_subscription: 알림 받을 브라우저(구독). 한 사람이 기기마다 여럿. 본인만 넣고 보고 지운다.
--    endpoint 는 브라우저 푸시 서비스 주소다. 서버가 그 주소로 요청을 보내므로 API 가 알려진 푸시 서비스 주소만 받는다.
--  · consultation.remind_minutes: 상담 몇 분 전에 알릴지(10·30·60·1440). 없으면 알리지 않는다.
--  · consultation_reminder: 보낸 알림(상담 + 알릴 시각). 상담 시각·알림 시점을 바꾸면 알릴 시각이 달라져 새로 보낸다.
--    같은 줄을 두 API 프로세스가 동시에 잡아도 INSERT 충돌로 하나만 보낸다.
--  · 발송은 API 프로세스가 1분마다 app.push_reminder_claim 을 부른다(DEFINER: 모든 조직의 때가 된 상담을 본다).
--    알림 문구에는 고객 이름을 넣지 않는다(잠금 화면에 보인다, 2026-12-16 사용자 결정). 함수도 이름을 돌려주지 않는다.
--  · 상담 시각은 시간대 없는 현지 시각(0075)이라 한국 시각(Asia/Seoul)으로 본다.
-- 0000–0079 는 고치지 않는다.

CREATE TABLE app.push_subscription (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES app.tenant(id),
  user_id     uuid NOT NULL,
  endpoint    text NOT NULL CHECK (endpoint ~ '^https://' AND char_length(endpoint) <= 1000),
  p256dh      text NOT NULL CHECK (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth        text NOT NULL CHECK (auth ~ '^[A-Za-z0-9_-]{16,32}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, endpoint),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app.membership(tenant_id, user_id)
);
CREATE INDEX push_subscription_user ON app.push_subscription(tenant_id, user_id);
ALTER TABLE app.push_subscription OWNER TO bz_owner;
ALTER TABLE app.push_subscription ENABLE ROW LEVEL SECURITY; ALTER TABLE app.push_subscription FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.push_subscription
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY self_only ON app.push_subscription AS RESTRICTIVE FOR ALL TO bz_app
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
-- 발송 함수(push_reminder_claim·push_subscription_gone) 전용: 그 함수가 트랜잭션 로컬로 켠 동안만 조직을 넘어 본다
CREATE POLICY push_job ON app.push_subscription FOR ALL TO bz_owner
  USING (current_setting('app.push_job', true) = 'on') WITH CHECK (false);
GRANT SELECT, DELETE, INSERT (tenant_id, user_id, endpoint, p256dh, auth) ON app.push_subscription TO bz_app;

ALTER TABLE app.consultation ADD COLUMN remind_minutes smallint CHECK (remind_minutes IN (10, 30, 60, 1440));
GRANT SELECT (remind_minutes), INSERT (remind_minutes), UPDATE (remind_minutes) ON app.consultation TO bz_app;
CREATE POLICY push_job ON app.consultation FOR SELECT TO bz_owner
  USING (current_setting('app.push_job', true) = 'on');
-- 발송 함수가 훑는 범위(예정·알림 있음·지우지 않음)만
CREATE INDEX consultation_remind_at ON app.consultation(at)
  WHERE remind_minutes IS NOT NULL AND status = 'scheduled' AND deleted_at IS NULL;

CREATE TABLE app.consultation_reminder (
  tenant_id       uuid NOT NULL REFERENCES app.tenant(id),
  consultation_id uuid NOT NULL,
  fire_at         timestamp NOT NULL,
  sent_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consultation_id, fire_at),
  FOREIGN KEY (tenant_id, consultation_id) REFERENCES app.consultation(tenant_id, id)
);
ALTER TABLE app.consultation_reminder OWNER TO bz_owner;
ALTER TABLE app.consultation_reminder ENABLE ROW LEVEL SECURITY; ALTER TABLE app.consultation_reminder FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.consultation_reminder
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY push_job ON app.consultation_reminder FOR ALL TO bz_owner
  USING (current_setting('app.push_job', true) = 'on') WITH CHECK (current_setting('app.push_job', true) = 'on');
-- bz_app 권한 없음: 발송 함수만 쓴다

-- 때가 된 상담 알림을 잡는다(최대 p_limit 건). 잡은 줄은 consultation_reminder 에 남아 다시 잡히지 않는다.
-- 상담이 이미 지났거나, 담당 설계사가 활성 구성원이 아니거나, 받을 기기가 없으면 잡기만 하고 돌려주지 않는다.
-- 돌려주는 값: 담당 설계사의 구독(endpoint·키)과 상담 시각·단계·알림 시점. 고객 이름·연락처·메모는 돌려주지 않는다.
CREATE FUNCTION app.push_reminder_claim(p_now timestamptz, p_limit int)
RETURNS TABLE (consultation_id uuid, at timestamp, stage text, remind_minutes smallint, subscriptions jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_t text := current_setting('app.tenant_id', true);
  v_j text := current_setting('app.push_job', true);
  v_now timestamp := p_now AT TIME ZONE 'Asia/Seoul';
  r record;
  v_subs jsonb;
BEGIN
  PERFORM set_config('app.push_job', 'on', true);
  FOR r IN
    SELECT c.id, c.tenant_id, c.planner_user_id, c.at, c.stage, c.remind_minutes,
           c.at - make_interval(mins => c.remind_minutes) AS fire_at
      FROM app.consultation c
     WHERE c.remind_minutes IS NOT NULL AND c.status = 'scheduled' AND c.deleted_at IS NULL
       AND c.at > v_now AND c.at <= v_now + interval '1 day'
       AND c.at - make_interval(mins => c.remind_minutes) <= v_now
       AND NOT EXISTS (SELECT 1 FROM app.consultation_reminder s
                        WHERE s.consultation_id = c.id AND s.fire_at = c.at - make_interval(mins => c.remind_minutes))
     ORDER BY c.at
     LIMIT greatest(least(p_limit, 500), 1)
  LOOP
    INSERT INTO app.consultation_reminder (tenant_id, consultation_id, fire_at)
      VALUES (r.tenant_id, r.id, r.fire_at) ON CONFLICT DO NOTHING;
    CONTINUE WHEN NOT FOUND; -- 다른 프로세스가 먼저 잡았다
    PERFORM set_config('app.tenant_id', r.tenant_id::text, true);
    SELECT jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth) ORDER BY s.created_at)
      INTO v_subs
      FROM app.push_subscription s
      JOIN app.membership m ON m.tenant_id = s.tenant_id AND m.user_id = s.user_id AND m.status = 'active'
      JOIN app.app_user u ON u.id = s.user_id AND u.status = 'active'
     WHERE s.tenant_id = r.tenant_id AND s.user_id = r.planner_user_id;
    IF v_subs IS NOT NULL THEN
      consultation_id := r.id; at := r.at; stage := r.stage; remind_minutes := r.remind_minutes; subscriptions := v_subs;
      RETURN NEXT;
    END IF;
  END LOOP;
  PERFORM set_config('app.tenant_id', coalesce(v_t, ''), true);
  PERFORM set_config('app.push_job', coalesce(v_j, ''), true);
END $$;
ALTER FUNCTION app.push_reminder_claim(timestamptz, int) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.push_reminder_claim(timestamptz, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.push_reminder_claim(timestamptz, int) TO bz_app;

-- 푸시 서비스가 "없는 구독"(404·410)이라고 답한 주소를 지운다(누가 등록했든, 그 브라우저 구독은 이미 끝났다)
CREATE FUNCTION app.push_subscription_gone(p_endpoint text) RETURNS int
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_j text := current_setting('app.push_job', true);
  n int;
BEGIN
  PERFORM set_config('app.push_job', 'on', true);
  DELETE FROM app.push_subscription WHERE endpoint = p_endpoint;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.push_job', coalesce(v_j, ''), true);
  RETURN n;
END $$;
ALTER FUNCTION app.push_subscription_gone(text) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.push_subscription_gone(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.push_subscription_gone(text) TO bz_app;
