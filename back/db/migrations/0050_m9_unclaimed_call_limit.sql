-- 미청구 조회 링크 CODEF 1차 호출 상한 3 → 6.
-- 내보험다보여가 본인인증을 요구하면(CF-12831, 처음이거나 1년 지남) 고객 화면이 본인 정보를 붙여 바로 다시 부른다.
-- 그래서 로그인 한 번에 1차 호출 2회를 쓰고, 상한 3이면 비밀번호를 한 번만 틀려도 링크를 다시 받아야 했다.
-- 2way 상한(10)과 나머지 규칙은 0049 그대로다.
CREATE OR REPLACE FUNCTION app.unclaimed_count_call(p_token_hash bytea, p_api text, p_two_way boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; v_key text; v_n int; v_limit int;
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  IF p_api IS NULL OR p_api NOT IN ('medical','insurance','register') OR p_two_way IS NULL THEN
    RAISE EXCEPTION 'unclaimed link: unknown api';
  END IF;
  v_key := p_api || CASE WHEN p_two_way THEN '_2way' ELSE '' END;
  v_n := COALESCE((r.codef_calls ->> v_key)::int, 0);
  v_limit := CASE WHEN p_two_way THEN 10 ELSE 6 END;
  IF v_n >= v_limit THEN RAISE EXCEPTION 'unclaimed link: call limit reached'; END IF;
  UPDATE app.unclaimed_request SET codef_calls = jsonb_set(codef_calls, ARRAY[v_key], to_jsonb(v_n + 1)) WHERE id = r.id;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;
