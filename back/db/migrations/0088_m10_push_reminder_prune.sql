-- 보낸 상담 알림 기록 정리(2026-12-16 사용자 결정: 하루 한 번).
--  · consultation_reminder 는 "이 알림을 이미 보냈다"를 막는 데만 쓴다. 미리 알림은 최대 하루 전이라
--    알릴 시각이 하루 넘게 지난 줄은 상담도 이미 지나 다시 볼 일이 없다. 하루 여유를 더 두고 2일 지난 줄을 지운다.
--  · API 발송 반복이 하루 한 번 부른다(0080 과 같은 DEFINER + app.push_job 방식). 정리 뒤 남는 줄은 2~3일치뿐이라 색인을 따로 두지 않는다.
-- 0000–0087 은 고치지 않는다.

CREATE FUNCTION app.push_reminder_prune(p_now timestamptz) RETURNS int
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_j text := current_setting('app.push_job', true);
  n int;
BEGIN
  PERFORM set_config('app.push_job', 'on', true);
  DELETE FROM app.consultation_reminder WHERE fire_at < (p_now AT TIME ZONE 'Asia/Seoul') - interval '2 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.push_job', coalesce(v_j, ''), true);
  RETURN n;
END $$;
ALTER FUNCTION app.push_reminder_prune(timestamptz) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.push_reminder_prune(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.push_reminder_prune(timestamptz) TO bz_app;
