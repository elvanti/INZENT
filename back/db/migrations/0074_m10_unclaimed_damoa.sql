-- 고객 링크 CODEF 중계에 보험다모아 자동차보험 조회를 더한다(2026-12-14 사용자 결정: 갱신 보험료 비교, AGENTS.md §5 CODEF 중계 범위 확대).
--  · car = 소유자동차 정보(본인인증 SMS·간편인증), carInfo = 자동차보험정보(기존 담보), carFee = 보험료계산.
--  · 호출 상한은 다른 조회와 같다(1차 6번, 추가 인증 10번). 차량마다 carInfo·carFee 를 한 번씩 부른다.
--  · 중계 규칙은 그대로다: 입력·응답은 DB·로그·감사에 싣지 않고, 이 표에는 상태만 둔다.
-- 0000–0073은 수정하지 않는다.

ALTER TABLE app.unclaimed_relay DROP CONSTRAINT unclaimed_relay_api_check;
ALTER TABLE app.unclaimed_relay ADD CONSTRAINT unclaimed_relay_api_check
  CHECK (api IN ('medical','insurance','register','car','carInfo','carFee'));

CREATE OR REPLACE FUNCTION app.unclaimed_count_call(p_token_hash bytea, p_api text, p_two_way boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; v_key text; v_n int; v_limit int;
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  IF NOT app.unclaimed_consent_complete(r.customer_id) THEN RAISE EXCEPTION 'unclaimed link: consent required'; END IF;
  IF p_api IS NULL OR p_api NOT IN ('medical','insurance','register','car','carInfo','carFee') OR p_two_way IS NULL THEN
    RAISE EXCEPTION 'unclaimed link: unknown api';
  END IF;
  v_key := p_api || CASE WHEN p_two_way THEN '_2way' ELSE '' END;
  v_n := COALESCE((r.codef_calls ->> v_key)::int, 0);
  v_limit := CASE WHEN p_two_way THEN 10 ELSE 6 END;
  IF v_n >= v_limit THEN RAISE EXCEPTION 'unclaimed link: call limit reached'; END IF;
  UPDATE app.unclaimed_request SET codef_calls = jsonb_set(codef_calls, ARRAY[v_key], to_jsonb(v_n + 1)) WHERE id = r.id;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;
ALTER FUNCTION app.unclaimed_count_call(bytea, text, boolean) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.unclaimed_count_call(bytea, text, boolean) FROM PUBLIC;
