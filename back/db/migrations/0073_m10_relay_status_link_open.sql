-- 미청구 중계 결과는 링크가 아직 쓸 수 있을 때만 넘긴다(2026-12-13, CodeRabbit elvanti/INZENT#25).
-- 0060 의 상태 읽기는 토큰과 요청 번호만 봤다. 그래서 설계사가 링크를 회수했거나 링크가 만료된 뒤에도
-- 고객 브라우저가 처음 결과를 물으면 서버 메모리에 있던 진료·보험 조회 결과를 받을 수 있었다.
-- 이제 접수(unclaimed_lock_verified)와 같은 기준 — 확인을 마친 열린 링크, 만료 전 — 일 때만 상태를 돌려주고,
-- 아니면 NULL(그 링크의 번호가 아닌 것처럼)이다. 끝 적기(unclaimed_relay_finish)는 그대로 둔다.
-- 0000–0072는 수정하지 않는다.

CREATE OR REPLACE FUNCTION app.unclaimed_relay_status(p_token_hash bytea, p_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v text;
BEGIN
  IF NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN RAISE EXCEPTION 'unclaimed link: public context only'; END IF;
  SELECT app.unclaimed_relay_effective(x.status, x.created_at) INTO v
    FROM app.unclaimed_relay x JOIN app.unclaimed_request q ON q.id = x.request_id
   WHERE x.id = p_id AND q.token_hash = p_token_hash
     AND q.status = 'opened' AND q.verified_at IS NOT NULL AND q.expires_at > now();
  RETURN v;
END $$;
ALTER FUNCTION app.unclaimed_relay_status(bytea, uuid) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.unclaimed_relay_status(bytea, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.unclaimed_relay_status(bytea, uuid) TO bz_app;
