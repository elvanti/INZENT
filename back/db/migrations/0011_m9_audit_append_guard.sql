-- M9 audit append guard (TASK-017): audit.append(0004)에 호출 범위 검사를 더한다. 해시 v2 계산(D-032)은 그대로다.
-- 문제: append는 DEFINER라 앱 역할(bz_app 등)이 아무 테넌트 체인에나, 아무 사용자를 행위자로 기록할 수 있었다
--   (한 테넌트 요청이 다른 테넌트 감사 체인을 오염시키거나 다른 사람의 행위를 위조).
-- 규칙(앱 역할로 로그인한 연결 = session_user가 슈퍼유저가 아님):
--   · p_tenant는 NULL(플랫폼 체인: 로그인 전 이벤트) 또는 현재 테넌트 컨텍스트와 같아야 한다
--   · 사용자 컨텍스트가 있으면 actor_type='user'의 p_actor_id는 그 사용자여야 한다(NULL 허용)
-- 마이그레이션·관리 작업(역할을 바꾸지 않은 슈퍼유저 세션)은 그대로 둔다. 운영 앱 풀은 앱 역할로 직접 로그인한다(assertAppRole).

CREATE OR REPLACE FUNCTION audit.append(
  p_tenant uuid, p_actor_type text, p_actor_id uuid, p_action text,
  p_entity_type text, p_entity_id uuid, p_field text, p_purpose text,
  p_request_id uuid, p_ip inet, p_ua text, p_credential_id bytea, p_meta jsonb
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_chain uuid := COALESCE(p_tenant, '00000000-0000-0000-0000-000000000000');
  v_head  audit.chain_head; v_at timestamptz := clock_timestamp(); v_hash bytea; v_id bigint;
BEGIN
  -- 0011 가드: 앱 역할로 접속한 연결은 자기 컨텍스트 밖의 체인·행위자로 쓸 수 없다(해시 계산은 0004와 같음)
  --   (SET ROLE로 앱 역할을 쓴 슈퍼유저 세션도 앱 역할로 본다: DEFINER는 role 설정값을 바꾸지 않는다)
  IF NOT COALESCE((SELECT rolsuper FROM pg_roles WHERE rolname = session_user), false)
     OR current_setting('role') <> 'none' THEN
    IF p_tenant IS NOT NULL AND p_tenant IS DISTINCT FROM app.current_tenant() THEN
      RAISE EXCEPTION 'audit.append: tenant % is not the current tenant', p_tenant USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF p_actor_id IS NOT NULL AND app.current_user_id() IS NOT NULL AND p_actor_type = 'user'
       AND p_actor_id IS DISTINCT FROM app.current_user_id() THEN
      RAISE EXCEPTION 'audit.append: actor is not the current user' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  INSERT INTO audit.chain_head VALUES (v_chain, 0, decode(repeat('00', 32), 'hex')) ON CONFLICT DO NOTHING;   -- S1
  SELECT * INTO v_head FROM audit.chain_head WHERE chain_id = v_chain FOR UPDATE;
  v_hash := sha256(v_head.last_hash || convert_to(jsonb_build_array(
              2, v_chain, v_head.last_seq + 1, p_tenant, p_actor_type, p_actor_id, p_action,
              p_entity_type, p_entity_id, p_field, p_purpose, p_request_id, host(p_ip), p_ua,
              encode(p_credential_id, 'hex'), COALESCE(p_meta, '{}'::jsonb),
              to_char(v_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'))::text, 'UTF8'));
  INSERT INTO audit.audit_log (chain_id, chain_seq, tenant_id, actor_type, actor_id, action, entity_type,
         entity_id, field, purpose, request_id, ip, user_agent, credential_id, meta, at, hash_version, prev_hash, row_hash)
  VALUES (v_chain, v_head.last_seq + 1, p_tenant, p_actor_type, p_actor_id, p_action, p_entity_type,
         p_entity_id, p_field, p_purpose, p_request_id, p_ip, p_ua, p_credential_id, COALESCE(p_meta, '{}'),
         v_at, 2, v_head.last_hash, v_hash) RETURNING id INTO v_id;
  UPDATE audit.chain_head SET last_seq = last_seq + 1, last_hash = v_hash WHERE chain_id = v_chain;
  RETURN v_id;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA audit FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit.append(uuid, text, uuid, text, text, uuid, text, text, uuid, inet, text, bytea, jsonb)
  TO bz_app, bz_crypto, bz_jobs, bz_operator;
