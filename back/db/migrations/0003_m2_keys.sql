-- M2(2/2) keys: 사용자 키 세대·기기 공개키·기기 등록·DEK·기기별 래핑본·refresh 토큰 (schema.md §3-2, D-024, TASK-036)
-- 서버는 개인키·평문 DEK를 보지 않는다. 래핑 규칙(누구의 어느 기기에, 빠짐없이)을 DB가 강제해
-- API 실수로 '아무도 못 여는 DEK'나 '남의 기기로 래핑된 DEK'가 생기지 않게 한다.

CREATE TABLE app.key_generation (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES app.app_user(id),
  generation       int  NOT NULL,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','loss_pending','shredding','shredded')),
  loss_declared_at timestamptz,
  loss_cooldown_until timestamptz,
  shredded_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, generation)
);
CREATE UNIQUE INDEX keygen_one_current ON app.key_generation(user_id) WHERE status IN ('active','loss_pending');

CREATE TABLE app.device_key (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app.app_user(id),
  generation    int  NOT NULL,
  alg           text NOT NULL DEFAULT 'hpke-p256-sha256-aes256gcm'
                CHECK (alg IN ('hpke-p256-sha256-aes256gcm','hpke-x25519-sha256-aes256gcm')),
  public_key    bytea NOT NULL,
  public_key_sha256 bytea NOT NULL UNIQUE,
  platform      text NOT NULL CHECK (platform IN ('browser','pwa','ios_webview','android_webview')),
  label         text,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked')),
  approved_by_device_id uuid REFERENCES app.device_key(id),
  approved_at   timestamptz,
  storage_persisted boolean,
  last_seen_at  timestamptz,
  revoked_at    timestamptz,
  revoke_reason text CHECK (revoke_reason IN ('user_revoked','lost','storage_cleared','generation_shred','admin_suspend')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, generation) REFERENCES app.key_generation(user_id, generation),
  CHECK (status <> 'active' OR approved_at IS NOT NULL)
);
CREATE INDEX device_key_active ON app.device_key(user_id) WHERE status = 'active';
-- 기기 상한(활성 3대 [제안])은 N29 결정 후 트리거로 추가

ALTER TABLE app.auth_session ADD CONSTRAINT auth_session_device_key_fk FOREIGN KEY (device_key_id) REFERENCES app.device_key(id);

CREATE TABLE app.device_enrollment (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES app.app_user(id),
  new_device_key_id uuid NOT NULL UNIQUE REFERENCES app.device_key(id),
  code_hash        bytea NOT NULL,
  attempts         smallint NOT NULL DEFAULT 0,
  expires_at       timestamptz NOT NULL,
  approver_device_key_id uuid REFERENCES app.device_key(id),
  status           text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','approved','rewrapping','done','expired','rejected')),
  rewrap_total     int, rewrap_done int NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);

CREATE TABLE app.data_key (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id    uuid NOT NULL REFERENCES app.app_user(id),
  generation       int  NOT NULL,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','shredded')),
  created_by       text NOT NULL CHECK (created_by IN ('planner_device','customer_link','assistant_device')),
  created_at timestamptz NOT NULL DEFAULT now(), shredded_at timestamptz,
  FOREIGN KEY (owner_user_id, generation) REFERENCES app.key_generation(user_id, generation)
);
CREATE INDEX data_key_owner ON app.data_key(tenant_id, owner_user_id) WHERE status = 'active';
CREATE INDEX data_key_gen   ON app.data_key(owner_user_id, generation) WHERE status = 'active';

CREATE TYPE app.wrap_recipient AS ENUM ('device');   -- [N30 대기] org_escrow는 결정 전 추가 금지

CREATE TABLE app.data_key_wrap (
  data_key_id    uuid NOT NULL REFERENCES app.data_key(id),
  recipient      app.wrap_recipient NOT NULL DEFAULT 'device',
  device_key_id  uuid NOT NULL REFERENCES app.device_key(id),
  alg            text NOT NULL CHECK (alg IN ('hpke-p256-sha256-aes256gcm','hpke-x25519-sha256-aes256gcm')),
  enc            bytea NOT NULL,
  wrapped_dek    bytea NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (data_key_id, device_key_id)
);
CREATE INDEX dkw_device ON app.data_key_wrap(device_key_id);

CREATE FUNCTION app.enc_dek_id(v app.enc_blob) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT encode(substring(v FROM 6 FOR 16), 'hex')::uuid $$;   -- 봉투 offset 5..20 = dek_id (§1-1)

CREATE TABLE app.refresh_token (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES app.auth_session(id),   -- 계열(family) = 세션. 재사용 탐지 시 세션째 폐기
  token_hash  bytea NOT NULL UNIQUE,
  parent_id   uuid REFERENCES app.refresh_token(id),
  issued_at   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE UNIQUE INDEX refresh_one_live ON app.refresh_token(session_id) WHERE used_at IS NULL;

CREATE TABLE app.sensitive_reentry (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id uuid NOT NULL REFERENCES app.app_user(id),
  entity_type   text NOT NULL CHECK (entity_type IN ('customer','customer_bank_account','claim','claim_party','file_object')),
  entity_id     uuid NOT NULL,
  field         text NOT NULL,
  lost_data_key_id uuid NOT NULL REFERENCES app.data_key(id),
  lost_generation  int NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz,
  UNIQUE (entity_type, entity_id, field)
);
CREATE INDEX reentry_open ON app.sensitive_reentry(tenant_id, owner_user_id) WHERE resolved_at IS NULL;

-- ───────── 규칙 트리거 ─────────
-- 트리거 함수는 DEFINER(bz_owner): assistant가 planner 소유 DEK를 만들 때처럼 호출자 RLS로는 안 보이는 기기를 검사해야 한다.
-- FORCE RLS가 bz_owner에도 걸리므로 아래 'internal_read' 정책(TO bz_owner)으로 읽기만 연다. bz_owner는 NOLOGIN.

-- key_generation 전이 표: active→loss_pending→(active 취소 | shredding→shredded). 세대·사용자 변경 금지.
CREATE FUNCTION app.key_generation_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.generation <> OLD.generation THEN
    RAISE EXCEPTION 'key_generation identity is immutable';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN
     (('active','loss_pending'), ('loss_pending','active'), ('loss_pending','shredding'), ('shredding','shredded')) THEN
    RAISE EXCEPTION 'key_generation transition % -> % not allowed', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER key_generation_transition BEFORE UPDATE ON app.key_generation
  FOR EACH ROW EXECUTE FUNCTION app.key_generation_transition();

-- device_key 전이: pending→active|revoked, active→revoked. 폐기는 되돌릴 수 없다.
CREATE FUNCTION app.device_key_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.generation <> OLD.generation
     OR NEW.public_key <> OLD.public_key OR NEW.alg <> OLD.alg THEN
    RAISE EXCEPTION 'device_key identity/key is immutable';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN
     (('pending','active'), ('pending','revoked'), ('active','revoked')) THEN
    RAISE EXCEPTION 'device_key transition % -> % not allowed', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER device_key_transition BEFORE UPDATE ON app.device_key
  FOR EACH ROW EXECUTE FUNCTION app.device_key_transition();

-- 기기 폐기 = 그 기기 래핑본 삭제(crypto-shred). DEK·암호문·다른 기기 래핑본은 유지.
CREATE FUNCTION app.device_key_shred_wraps() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  DELETE FROM app.data_key_wrap WHERE device_key_id = NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER device_key_shred_wraps AFTER UPDATE OF status ON app.device_key
  FOR EACH ROW WHEN (NEW.status = 'revoked' AND OLD.status <> 'revoked')
  EXECUTE FUNCTION app.device_key_shred_wraps();

-- DEK 세대 = 소유자의 현재(active) 세대. 분실 선언 중(loss_pending)에는 새 DEK를 만들지 않는다.
CREATE FUNCTION app.data_key_generation_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.key_generation g WHERE g.user_id = NEW.owner_user_id
                 AND g.generation = NEW.generation AND g.status = 'active') THEN
    RAISE EXCEPTION 'data_key generation % is not the owner''s active generation', NEW.generation;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER data_key_generation_check BEFORE INSERT ON app.data_key
  FOR EACH ROW EXECUTE FUNCTION app.data_key_generation_check();

-- 래핑 대상 = DEK 소유자의 같은 세대 active 기기, alg 일치.
CREATE FUNCTION app.data_key_wrap_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.data_key k JOIN app.device_key d
                   ON d.user_id = k.owner_user_id AND d.generation = k.generation
                 WHERE k.id = NEW.data_key_id AND d.id = NEW.device_key_id
                   AND d.status = 'active' AND d.alg = NEW.alg) THEN
    RAISE EXCEPTION 'wrap target % is not an active device of the DEK owner (same generation, same alg)', NEW.device_key_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER data_key_wrap_check BEFORE INSERT OR UPDATE ON app.data_key_wrap
  FOR EACH ROW EXECUTE FUNCTION app.data_key_wrap_check();

-- 새 DEK는 커밋 시점에 소유자 현재 세대 active 기기 '전부'에 래핑돼 있어야 한다(한 트랜잭션 제출, §4-1).
CREATE FUNCTION app.data_key_check_wrapped() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE missing int;
BEGIN
  SELECT count(*) INTO missing FROM app.device_key d
   WHERE d.user_id = NEW.owner_user_id AND d.generation = NEW.generation AND d.status = 'active'
     AND NOT EXISTS (SELECT 1 FROM app.data_key_wrap w WHERE w.data_key_id = NEW.id AND w.device_key_id = d.id);
  IF missing > 0 THEN
    RAISE EXCEPTION 'data_key % is not wrapped for % active device(s) of its owner', NEW.id, missing;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER data_key_check_wrapped AFTER INSERT ON app.data_key
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.data_key_check_wrapped();

-- ───────── RLS ─────────
ALTER TABLE app.key_generation    ENABLE ROW LEVEL SECURITY; ALTER TABLE app.key_generation    FORCE ROW LEVEL SECURITY;
ALTER TABLE app.device_key        ENABLE ROW LEVEL SECURITY; ALTER TABLE app.device_key        FORCE ROW LEVEL SECURITY;
ALTER TABLE app.device_enrollment ENABLE ROW LEVEL SECURITY; ALTER TABLE app.device_enrollment FORCE ROW LEVEL SECURITY;
ALTER TABLE app.data_key          ENABLE ROW LEVEL SECURITY; ALTER TABLE app.data_key          FORCE ROW LEVEL SECURITY;
ALTER TABLE app.data_key_wrap     ENABLE ROW LEVEL SECURITY; ALTER TABLE app.data_key_wrap     FORCE ROW LEVEL SECURITY;
ALTER TABLE app.refresh_token     ENABLE ROW LEVEL SECURITY; ALTER TABLE app.refresh_token     FORCE ROW LEVEL SECURITY;
ALTER TABLE app.sensitive_reentry ENABLE ROW LEVEL SECURITY; ALTER TABLE app.sensitive_reentry FORCE ROW LEVEL SECURITY;

-- 본인 키·기기 (schema §4 self_only). bz_app은 분실 선언·취소까지만, 파기 진행(shredding↑)은 배치 몫.
CREATE POLICY self_read ON app.key_generation FOR SELECT TO bz_app, bz_crypto USING (user_id = app.current_user_id());
CREATE POLICY self_update ON app.key_generation FOR UPDATE TO bz_app
  USING (user_id = app.current_user_id())
  WITH CHECK (user_id = app.current_user_id() AND status IN ('active','loss_pending'));
CREATE POLICY self_read ON app.device_key FOR SELECT TO bz_app, bz_crypto USING (user_id = app.current_user_id());
-- 새 기기는 pending으로만 등록. 활성화(첫 기기 포함)는 승인 DEFINER 함수(TASK-031/015) — 승인 없는 자가 활성화 차단.
CREATE POLICY self_insert ON app.device_key FOR INSERT TO bz_app
  WITH CHECK (user_id = app.current_user_id() AND status = 'pending');
CREATE POLICY self_update ON app.device_key FOR UPDATE TO bz_app
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id() AND status IN ('pending','revoked'));
CREATE POLICY self_read ON app.device_enrollment FOR SELECT TO bz_app USING (user_id = app.current_user_id());
CREATE POLICY self_insert ON app.device_enrollment FOR INSERT TO bz_app WITH CHECK (user_id = app.current_user_id());

-- DEK: 테넌트 격리 + 만들 수 있는 사람 = 소유자 본인 또는 그 소유자에 배정된 assistant
CREATE POLICY tenant_isolation ON app.data_key
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY owner_or_assistant_insert ON app.data_key AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  owner_user_id = app.current_user_id()
  OR (app.current_role() = 'assistant' AND EXISTS (
        SELECT 1 FROM app.assistant_assignment a WHERE a.tenant_id = data_key.tenant_id
          AND a.assistant_user_id = app.current_user_id() AND a.planner_user_id = data_key.owner_user_id
          AND a.revoked_at IS NULL)));

-- 래핑본: bz_app은 제출(INSERT)만, 열람은 민감 경로 bz_crypto가 요청 기기(app.device_id) 것만 (schema §4 own_device_wrap)
-- 제출 주체 = DEK 소유자 본인(새 DEK·새 기기 재래핑) 또는 그 소유자에 배정된 assistant(대리 입력 새 DEK).
-- 같은 테넌트의 다른 구성원이 (DEK, 기기) 자리를 쓰레기 래핑본으로 선점하면 정상 재래핑이 PK 충돌로 막히므로 차단한다.
CREATE POLICY submit_by_dek_owner ON app.data_key_wrap FOR INSERT TO bz_app
  WITH CHECK (EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = data_key_wrap.data_key_id AND (
    k.owner_user_id = app.current_user_id()
    OR (app.current_role() = 'assistant' AND EXISTS (
          SELECT 1 FROM app.assistant_assignment a WHERE a.tenant_id = k.tenant_id
            AND a.assistant_user_id = app.current_user_id() AND a.planner_user_id = k.owner_user_id
            AND a.revoked_at IS NULL)))));
CREATE POLICY own_device_wrap ON app.data_key_wrap FOR SELECT TO bz_crypto USING (
  device_key_id = NULLIF(current_setting('app.device_id', true), '')::uuid
  AND EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = data_key_wrap.device_key_id
              AND d.user_id = app.current_user_id() AND d.status = 'active')
  AND EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = data_key_wrap.data_key_id));

-- refresh_token: 정책·GRANT 없음 = 앱 역할 접근 불가(회전·재사용 탐지는 DEFINER 함수, TASK-015)

CREATE POLICY tenant_isolation ON app.sensitive_reentry
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

-- 규칙 트리거(DEFINER, bz_owner)용 내부 읽기·삭제
CREATE POLICY internal_read ON app.key_generation FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_read ON app.device_key FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_read ON app.data_key FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_read ON app.data_key_wrap FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_shred ON app.data_key_wrap FOR DELETE TO bz_owner USING (true);

-- ───────── 열 단위 GRANT ─────────
GRANT SELECT ON app.key_generation TO bz_app, bz_crypto;
GRANT UPDATE (status, loss_declared_at, loss_cooldown_until) ON app.key_generation TO bz_app;

GRANT SELECT (id, user_id, generation, alg, public_key, public_key_sha256, platform, label, status, approved_by_device_id,
              approved_at, storage_persisted, last_seen_at, revoked_at, revoke_reason, created_at)
  ON app.device_key TO bz_app, bz_crypto;
GRANT INSERT (user_id, generation, alg, public_key, public_key_sha256, platform, label, storage_persisted)
  ON app.device_key TO bz_app;
GRANT UPDATE (label, status, storage_persisted, last_seen_at, revoked_at, revoke_reason) ON app.device_key TO bz_app;

GRANT SELECT (id, user_id, new_device_key_id, attempts, expires_at, approver_device_key_id, status, rewrap_total,
              rewrap_done, created_at, completed_at) ON app.device_enrollment TO bz_app;
GRANT INSERT (user_id, new_device_key_id, code_hash, expires_at) ON app.device_enrollment TO bz_app;

GRANT SELECT ON app.data_key TO bz_app, bz_crypto;
GRANT INSERT (id, tenant_id, owner_user_id, generation, created_by) ON app.data_key TO bz_app;

GRANT INSERT (data_key_id, recipient, device_key_id, alg, enc, wrapped_dek) ON app.data_key_wrap TO bz_app;
GRANT SELECT ON app.data_key_wrap TO bz_crypto;

GRANT SELECT ON app.sensitive_reentry TO bz_app;
GRANT UPDATE (resolved_at) ON app.sensitive_reentry TO bz_app;
GRANT INSERT (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
  ON app.sensitive_reentry TO bz_jobs;

-- ───────── 쓰기 암호화용 공개키 목록 (schema §4 recipient_keys) ─────────
-- 호출 허용: 본인, 또는 현재 테넌트의 활성 구성원끼리(assistant 대리 입력 등). 고객 비대면 페이지 경로는 TASK-075에서 별도.
CREATE FUNCTION app.recipient_keys(p_owner uuid) RETURNS TABLE (id uuid, alg text, public_key bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_owner IS DISTINCT FROM app.current_user_id() AND NOT (
       EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = app.current_tenant()
               AND m.user_id = app.current_user_id() AND m.status = 'active')
       AND EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = app.current_tenant()
                   AND m.user_id = p_owner AND m.status = 'active')) THEN
    RAISE EXCEPTION 'recipient_keys: owner % is not in the caller''s current tenant', p_owner;
  END IF;
  RETURN QUERY
    SELECT d.id, d.alg, d.public_key FROM app.device_key d JOIN app.key_generation g
      ON g.user_id = d.user_id AND g.generation = d.generation AND g.status = 'active'
     WHERE d.user_id = p_owner AND d.status = 'active' ORDER BY d.id;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.enc_dek_id(app.enc_blob) TO bz_app, bz_crypto, bz_jobs;
GRANT EXECUTE ON FUNCTION app.recipient_keys(uuid) TO bz_app;

-- ───────── 소유자 = bz_owner (0002와 같은 블록) ─────────
DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT format('%I.%I', n.nspname, c.relname) obj, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app','ref','audit') AND c.relkind IN ('r','p','v','m','S')
             AND pg_get_userbyid(c.relowner) <> 'bz_owner' LOOP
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
