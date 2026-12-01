-- M2a audit: 감사 로그 해시 체인(append v2·불변·앵커) + 트랜잭션 아웃박스(E2) + 권한 이름 기반 인가(E3)
-- 근거: schema.md v0.8 §3-9(D-032 v2, S1), extensibility §2-1 E2·E3·§9, D-030(admin = 비민감 관리, key.loss_declare 없음). TASK-013.

-- ───────── 감사 로그 ─────────
CREATE TABLE audit.chain_head (
  chain_id  uuid PRIMARY KEY,                    -- tenant_id. 플랫폼 이벤트 = 00000000-0000-0000-0000-000000000000
  last_seq  bigint NOT NULL,
  last_hash bytea  NOT NULL CHECK (octet_length(last_hash) = 32)
);

CREATE TABLE audit.action_code (code text PRIMARY KEY, description text);
INSERT INTO audit.action_code (code) VALUES
  ('login'), ('login_failed'), ('mfa'), ('key_setup'), ('key_unwrap'), ('key_unwrap_failed'), ('recovery_used'),
  ('decrypt'), ('view_full'), ('download'), ('pdf_generate'), ('fax_send'), ('fax_cancel'), ('export'),
  ('role_change'), ('member_invite'), ('delete'), ('purge'), ('support_access'), ('escrow_rewrap'), ('flag_change'),
  ('sigreq_create'), ('sigreq_open'), ('sigreq_submit'), ('sigreq_locked'),
  ('password_reset_request'), ('password_reset'), ('totp_enroll'), ('totp_disable'), ('mfa_recovery_used'),
  -- v0.5(D-024)
  ('step_up'), ('step_up_failed'), ('refresh_reuse_detected'), ('device_register'), ('device_enroll_request'),
  ('device_approve'), ('device_rewrap_done'), ('device_revoke'), ('key_loss_declare'), ('key_loss_cancel'),
  ('key_shred'), ('sensitive_fetch'), ('doc_upload'), ('reentry_resolved');
-- v0.5 의미 변경: key_unwrap·key_unwrap_failed·recovery_used·escrow_rewrap은 신규 기록 금지(이력 보존용 코드)
UPDATE audit.action_code SET description = 'retired(D-024): 신규 기록 금지'
 WHERE code IN ('key_unwrap','key_unwrap_failed','recovery_used','escrow_rewrap');

CREATE TABLE audit.audit_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chain_id      uuid   NOT NULL,
  chain_seq     bigint NOT NULL,
  tenant_id     uuid,
  actor_type    text   NOT NULL CHECK (actor_type IN ('user','operator','system','customer_link')),
  actor_id      uuid,
  action        text   NOT NULL REFERENCES audit.action_code(code),
  entity_type   text, entity_id uuid, field text,
  purpose       text,
  request_id    uuid, ip inet, user_agent text,
  credential_id bytea,                           -- 요청 기기 device_key_id(uuid 바이트) 또는 로그인 패스키 id
  meta          jsonb  NOT NULL DEFAULT '{}',    -- 개인정보 금지(허용 키 목록 검사는 앱 계층)
  at            timestamptz NOT NULL,
  hash_version  smallint NOT NULL DEFAULT 2 CHECK (hash_version IN (2)),   -- D-032
  prev_hash     bytea  NOT NULL,
  row_hash      bytea  NOT NULL,
  UNIQUE (chain_id, chain_seq)
);
CREATE INDEX audit_tenant_at ON audit.audit_log(tenant_id, at DESC);
CREATE INDEX audit_entity    ON audit.audit_log(entity_type, entity_id);

-- 기록 경로는 이 함수 하나. 체인별 직렬화(chain_head FOR UPDATE), 해시 v2(D-032):
--   row_hash = sha256(prev_hash ‖ utf8(jsonb_build_array(2, chain, seq, tenant, …, meta, at)::text))
--   NULL은 null로 자리 유지, 문자열은 JSON 이스케이프 → 칸 이동·구분자 주입이 해시에 드러난다.
-- search_path 고정(pg_catalog 내장 sha256 사용, pgcrypto 스키마 위치와 무관).
CREATE FUNCTION audit.append(
  p_tenant uuid, p_actor_type text, p_actor_id uuid, p_action text,
  p_entity_type text, p_entity_id uuid, p_field text, p_purpose text,
  p_request_id uuid, p_ip inet, p_ua text, p_credential_id bytea, p_meta jsonb
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_chain uuid := COALESCE(p_tenant, '00000000-0000-0000-0000-000000000000');
  v_head  audit.chain_head; v_at timestamptz := clock_timestamp(); v_hash bytea; v_id bigint;
BEGIN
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

-- 불변: 감사 행·앵커는 누구도(소유자 포함) 고치거나 지우지 못한다. 문장 단위라 TRUNCATE도 막는다.
CREATE FUNCTION audit.deny_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS
  $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege'; END $$;
CREATE TRIGGER audit_no_update BEFORE UPDATE OR DELETE OR TRUNCATE ON audit.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit.deny_mutation();

CREATE TABLE audit.anchor (                      -- 일 1회 체인 헤드를 외부 WORM 저장소(S3 Object Lock)에 고정
  chain_id      uuid   NOT NULL,
  chain_seq     bigint NOT NULL,
  row_hash      bytea  NOT NULL,
  s3_object_key text   NOT NULL,
  anchored_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chain_id, chain_seq)
);
CREATE TRIGGER anchor_no_update BEFORE UPDATE OR DELETE OR TRUNCATE ON audit.anchor
  FOR EACH STATEMENT EXECUTE FUNCTION audit.deny_mutation();

ALTER TABLE audit.audit_log  ENABLE ROW LEVEL SECURITY; ALTER TABLE audit.audit_log  FORCE ROW LEVEL SECURITY;
ALTER TABLE audit.chain_head ENABLE ROW LEVEL SECURITY; ALTER TABLE audit.chain_head FORCE ROW LEVEL SECURITY;
ALTER TABLE audit.anchor     ENABLE ROW LEVEL SECURITY; ALTER TABLE audit.anchor     FORCE ROW LEVEL SECURITY;

-- 열람: 테넌트 격리(공통 패턴) AND 테넌트 owner/admin 전체, 그 외 본인 행위만 (schema §4 audit_read)
CREATE POLICY tenant_isolation ON audit.audit_log
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY audit_read ON audit.audit_log AS RESTRICTIVE FOR SELECT TO bz_app USING (
  tenant_id = app.current_tenant() AND (app.current_role() IN ('owner','admin') OR actor_id = app.current_user_id()));
-- 검증 잡(bz_jobs): 체인 재계산을 위해 컨텍스트 테넌트의 체인 전부 + 앵커
CREATE POLICY verify_read ON audit.audit_log FOR SELECT TO bz_jobs USING (chain_id = app.current_tenant());
CREATE POLICY verify_read ON audit.anchor FOR SELECT TO bz_jobs USING (chain_id = app.current_tenant());
CREATE POLICY anchor_write ON audit.anchor FOR INSERT TO bz_jobs WITH CHECK (chain_id = app.current_tenant());
-- append(DEFINER, bz_owner) 내부 경로
CREATE POLICY append_write ON audit.audit_log FOR INSERT TO bz_owner WITH CHECK (true);
CREATE POLICY append_read  ON audit.audit_log FOR SELECT TO bz_owner USING (true);   -- INSERT … RETURNING
CREATE POLICY append_head  ON audit.chain_head FOR ALL TO bz_owner USING (true) WITH CHECK (true);

REVOKE ALL ON audit.audit_log, audit.chain_head, audit.anchor, audit.action_code FROM PUBLIC;
GRANT SELECT ON audit.audit_log TO bz_app, bz_jobs, bz_operator;   -- bz_operator: 정책 없음 = 0행(운영 열람은 TASK-017 결정)
GRANT SELECT ON audit.action_code TO bz_app, bz_jobs, bz_operator;
GRANT SELECT, INSERT ON audit.anchor TO bz_jobs;

-- ───────── 트랜잭션 아웃박스 (E2, extensibility §9) ─────────
-- 도메인 트랜잭션 안에서 상태 변경과 함께 INSERT → 롤백되면 이벤트도 사라진다. 디스패처(bz_jobs)가 처리 후 dispatched_at.
-- payload = ID와 비민감 메타만(평문·암호문 금지, 허용 키 검사는 shared zod). type = <aggregate>.<과거형>[.vN]
CREATE TABLE app.outbox_event (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenant(id),
  type           text NOT NULL CHECK (type ~ '^[a-z][a-z_]*\.[a-z][a-z_]*(\.v[0-9]+)?$'),
  aggregate_type text NOT NULL,
  aggregate_id   uuid NOT NULL,
  payload        jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object'),
  created_at     timestamptz NOT NULL DEFAULT now(),
  dispatched_at  timestamptz,
  attempts       int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error     text
);
CREATE INDEX outbox_pending ON app.outbox_event(created_at) WHERE dispatched_at IS NULL;

ALTER TABLE app.outbox_event ENABLE ROW LEVEL SECURITY; ALTER TABLE app.outbox_event FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.outbox_event
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
-- bz_app은 넣기만(SELECT·UPDATE GRANT 없음 = 이벤트를 조작해 후속 작업을 바꾸지 못함). 처리 상태는 디스패처 몫.
GRANT INSERT (tenant_id, type, aggregate_type, aggregate_id, payload) ON app.outbox_event TO bz_app;
GRANT SELECT ON app.outbox_event TO bz_jobs;
GRANT UPDATE (dispatched_at, attempts, last_error) ON app.outbox_event TO bz_jobs;

-- ───────── 권한 이름 기반 인가 (E3) ─────────
-- 코드·RLS는 역할명이 아니라 권한명을 검사한다(app.role_can('claim.send')). 권한 이름은 추가만, 의미 변경 금지.
-- 시드 = packages/shared/src/rbac(#19) 카탈로그·매트릭스의 테넌트 역할 부분, D-030 반영(admin: 소유자 전용·민감·key.loss_declare 제외).
CREATE TABLE ref.permission (
  name      text PRIMARY KEY CHECK (name ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  sensitive boolean NOT NULL,                    -- 복호화·평문 반출·전송
  mfa       boolean NOT NULL                     -- 최근 MFA(mfa_at) 필요(API 문지기 TASK-033)
);
CREATE TABLE ref.role_permission (
  role       app.tenant_role NOT NULL,
  permission text NOT NULL REFERENCES ref.permission(name),
  PRIMARY KEY (role, permission)
);

INSERT INTO ref.permission (name, sensitive, mfa) VALUES
  ('customer.read', false, false), ('customer.write', false, false), ('customer.delete', false, false),
  ('customer.import', false, false), ('customer.sensitive.read', true, true), ('consent.record', false, false),
  ('policy.read', false, false), ('policy.write', false, false), ('claim.read', false, false),
  ('claim.write', false, false), ('claim.delete', false, false), ('claim.send', true, true),
  ('claim.export', false, false), ('claim.export_unmasked', true, true), ('signing_link.send', false, false),
  ('signing_link.revoke', false, false), ('device.approve', true, true), ('key.loss_declare', false, true),
  ('member.invite', false, false), ('member.manage', false, false), ('tenant.settings', false, false),
  ('tenant.billing', false, true), ('tenant.export', true, true), ('tenant.close', false, true),
  ('tenant.transfer_ownership', false, true), ('audit.read', false, false), ('audit.read_self', false, false),
  ('usage.read', false, false);

INSERT INTO ref.role_permission (role, permission)
SELECT 'owner'::app.tenant_role, name FROM ref.permission
UNION ALL
SELECT 'admin'::app.tenant_role, name FROM ref.permission
 WHERE NOT sensitive AND name NOT IN ('tenant.close','tenant.transfer_ownership','tenant.billing','key.loss_declare')
UNION ALL
SELECT 'planner'::app.tenant_role, x FROM unnest(ARRAY['customer.read','customer.write','customer.delete','customer.import',
  'customer.sensitive.read','consent.record','policy.read','policy.write','claim.read','claim.write','claim.delete',
  'claim.send','claim.export','claim.export_unmasked','signing_link.send','signing_link.revoke','device.approve',
  'key.loss_declare','audit.read_self']) x
UNION ALL
SELECT 'assistant'::app.tenant_role, x FROM unnest(ARRAY['customer.read','customer.write','customer.import','consent.record',
  'policy.read','policy.write','claim.read','claim.write','claim.export','audit.read_self']) x;

GRANT SELECT ON ref.permission, ref.role_permission TO bz_app, bz_crypto, bz_jobs, bz_operator;

-- 현재 컨텍스트 역할(app.role)이 권한을 갖는가. 모르는 권한·역할 없음 = false(기본 거부). 정책 안에서도 쓴다.
CREATE FUNCTION app.role_can(p_permission text) RETURNS boolean LANGUAGE sql STABLE
  SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM ref.role_permission rp
                  WHERE rp.role::text = app.current_role() AND rp.permission = p_permission)
$$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app, audit FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit.append(uuid, text, uuid, text, text, uuid, text, text, uuid, inet, text, bytea, jsonb)
  TO bz_app, bz_crypto, bz_jobs, bz_operator;
GRANT EXECUTE ON FUNCTION app.role_can(text) TO bz_app, bz_crypto, bz_jobs, bz_operator;

-- ───────── 소유자 = bz_owner (0002·0003과 같은 블록) ─────────
DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT format('%I.%I', n.nspname, c.relname) obj, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app','ref','audit') AND c.relkind IN ('r','p','v','m','S')
             AND pg_get_userbyid(c.relowner) <> 'bz_owner'
             -- identity·serial 시퀀스는 테이블 소유자를 따라간다(직접 ALTER 불가)
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
                             AND d.deptype IN ('a','i')) LOOP
    EXECUTE format('ALTER %s %s OWNER TO bz_owner',
                   CASE o.relkind WHEN 'S' THEN 'SEQUENCE' WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' ELSE 'TABLE' END, o.obj);
  END LOOP;
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
  FOR o IN SELECT format('%I.%I', n.nspname, t.typname) obj, t.typtype FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname IN ('app','ref','audit') AND t.typtype IN ('e','d') AND pg_get_userbyid(t.typowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER %s %s OWNER TO bz_owner', CASE o.typtype WHEN 'd' THEN 'DOMAIN' ELSE 'TYPE' END, o.obj);
  END LOOP;
END $$;
