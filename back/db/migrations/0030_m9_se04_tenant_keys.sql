-- SE-04 키 구조 확장 (D-060 ②·③, schema v1.3 §11-1): 서버 측 봉투 암호화용 테넌트 키.
--  · data_key 를 '테넌트 키' 표로 재사용한다(enc_dek_id·file_object.data_key_id 참조를 그대로 살린다).
--    scope='tenant' 행 = 테넌트 DEK(purpose 'field') 또는 색인 키('index'). KEK 래핑본(wrapped_kek)만 저장한다.
--    KEK 문맥 용도 ↔ DB 값: tenant_dek ↔ 'field', tenant_index ↔ 'index' (packages/shared crypto-ports TENANT_KEY_DB_PURPOSE).
--  · KEK 버전: ref.kms_key_version 에 용도 'tenant_kek' 하나를 더한다. KEK 하나가 두 용도를 래핑하고 용도는 KEK 문맥(purpose)으로 가른다.
--  · assert_dek_tenant: 테넌트 DEK 쓰기 검사(옛 기기 래핑 분기 없음). 기기 래핑 DEK는 이 함수가 거부한다.
--  · 전환기: 기존 트리거가 부르는 assert_dek_owner 는 테넌트 DEK면 assert_dek_tenant 로 넘기고, 기기 래핑 DEK는 0017 규칙을 그대로 쓴다
--    (브라우저 암호화 경로가 SE-06·SE-09 전환까지 동작). 이 옛 분기는 제거 2차(SE-20, 0035)에서 지운다.
--  · file_object.file_key_enc(field type 9): 서버 발급 파일 키를 테넌트 DEK로 봉인한 봉투.
--  · sigreq_submit 서버 경로: (bytea, uuid, jsonb) 오버로드. 옛 5인자 판(고객 브라우저 래핑)은 SE-20까지 유지.
--  · 감사: 테넌트 키 생성·재래핑·상태 전이를 트리거로 감사 체인에 남긴다(tenant_key_create·tenant_key_rewrap·tenant_key_status).
-- 0000–0029는 수정하지 않는다.

-- ───────── KEK 버전 용도 ─────────
ALTER TABLE ref.kms_key_version DROP CONSTRAINT kms_key_version_purpose_check;
ALTER TABLE ref.kms_key_version ADD CONSTRAINT kms_key_version_purpose_check
  CHECK (purpose IN ('pepper_hmac','backup_symmetric','totp_secret','tenant_kek'));

-- ───────── 봉투 field type ─────────
INSERT INTO ref.enc_field_type (id, code, description) VALUES
  (9,   'file_key',    '서버 발급 파일 키(테넌트 DEK로 봉인)'),
  (252, 'refresh_pop', 'refresh 소지 증명 challenge 봉투 문맥(저장 안 함)');   -- 253~255 기기 증명과 분리

-- ───────── data_key 테넌트 키화 ─────────
ALTER TABLE app.data_key
  ALTER COLUMN owner_user_id DROP NOT NULL,
  ALTER COLUMN generation    DROP NOT NULL,
  ADD COLUMN scope           text NOT NULL DEFAULT 'legacy_device' CHECK (scope IN ('legacy_device','tenant')),
  ADD COLUMN purpose         text CHECK (purpose IS NULL OR purpose IN ('field','index')),
  ADD COLUMN wrapped_kek     bytea,                                     -- KEK(AWS KMS 또는 로컬 KEK)로 래핑한 DEK
  ADD COLUMN kms_key_version smallint REFERENCES ref.kms_key_version(id),
  ADD COLUMN retired_at      timestamptz,
  -- 옛 행은 0003 모양(소유자·세대 필수, 테넌트 열 없음), 테넌트 행은 소유자·세대 없이 래핑본·KEK 버전 필수
  ADD CONSTRAINT data_key_scope_shape CHECK (
    CASE scope
      WHEN 'tenant' THEN purpose IS NOT NULL AND wrapped_kek IS NOT NULL AND kms_key_version IS NOT NULL
                         AND owner_user_id IS NULL AND generation IS NULL AND created_by = 'server'
      ELSE owner_user_id IS NOT NULL AND generation IS NOT NULL AND purpose IS NULL AND wrapped_kek IS NULL
           AND kms_key_version IS NULL AND created_by <> 'server'
    END),
  -- customer.rrn_bidx_key_id 같은 (tenant_id, key) 복합 FK용(D-057 서버판, 0033)
  ADD CONSTRAINT data_key_tenant_id_key UNIQUE (tenant_id, id);
-- retiring·retired = 색인 키 회전(D-057 ⑨)
ALTER TABLE app.data_key DROP CONSTRAINT data_key_status_check;
ALTER TABLE app.data_key ADD CONSTRAINT data_key_status_check CHECK (status IN ('active','retiring','retired','shredded'));
ALTER TABLE app.data_key DROP CONSTRAINT data_key_created_by_check;
ALTER TABLE app.data_key ADD CONSTRAINT data_key_created_by_check
  CHECK (created_by IN ('planner_device','customer_link','assistant_device','server'));
-- 테넌트·용도마다 active 하나(tenant_key_ensure 동시 호출은 이 인덱스로 하나만 이긴다)
CREATE UNIQUE INDEX data_key_tenant_active ON app.data_key(tenant_id, purpose) WHERE scope = 'tenant' AND status = 'active';

-- bz_app 은 KEK 래핑본을 읽지 못한다(0003 테이블 단위 SELECT → 열 단위). bz_crypto(민감 경로)는 테이블 단위 그대로.
REVOKE SELECT ON app.data_key FROM bz_app;
GRANT SELECT (id, tenant_id, owner_user_id, generation, status, created_by, created_at, shredded_at,
              scope, purpose, kms_key_version, retired_at) ON app.data_key TO bz_app;

-- 0003 세대 검사: 테넌트 키는 소유자 세대가 없다
CREATE OR REPLACE FUNCTION app.data_key_generation_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.scope = 'tenant' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.key_generation g WHERE g.user_id = NEW.owner_user_id
                 AND g.generation = NEW.generation AND g.status = 'active') THEN
    RAISE EXCEPTION 'data_key generation % is not the owner''s active generation', NEW.generation;
  END IF;
  RETURN NEW;
END $$;

-- ───────── 테넌트 키 만들기 ─────────
-- active 가 없을 때만 넣는다. 이미 있으면(동시 생성 경합에서 진 경우 포함) 그 행을 돌려준다(keyring TenantKeyStore.ensureActive).
-- 호출: api modules/sensitive(bz_crypto)·jobs(bz_jobs). 테넌트 컨텍스트 = p_tenant 일 때만.
CREATE FUNCTION app.tenant_key_ensure(p_tenant uuid, p_purpose text, p_id uuid, p_wrapped bytea, p_kms_ver smallint)
RETURNS TABLE (id uuid, wrapped_kek bytea, kms_key_version smallint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_tenant IS NULL OR p_tenant IS DISTINCT FROM app.current_tenant() THEN
    RAISE EXCEPTION 'tenant_key_ensure: tenant % is not the current tenant', p_tenant;
  END IF;
  IF p_purpose IS NULL OR p_purpose NOT IN ('field','index') THEN
    RAISE EXCEPTION 'tenant_key_ensure: unknown purpose %', p_purpose;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ref.kms_key_version v WHERE v.id = p_kms_ver AND v.purpose = 'tenant_kek' AND v.status = 'active') THEN
    RAISE EXCEPTION 'tenant_key_ensure: kms key version % is not an active tenant_kek', p_kms_ver;
  END IF;
  INSERT INTO app.data_key (id, tenant_id, scope, purpose, wrapped_kek, kms_key_version, created_by)
  VALUES (p_id, p_tenant, 'tenant', p_purpose, p_wrapped, p_kms_ver, 'server')
  ON CONFLICT (tenant_id, purpose) WHERE scope = 'tenant' AND status = 'active' DO NOTHING;
  -- READ COMMITTED 전제: 경합에서 진 쪽은 이 문장의 새 스냅숏에서 이긴 행을 본다. 더 높은 격리 수준이면 못 볼 수 있어 거부한다.
  RETURN QUERY SELECT k.id, k.wrapped_kek, k.kms_key_version FROM app.data_key k
    WHERE k.tenant_id = p_tenant AND k.scope = 'tenant' AND k.purpose = p_purpose AND k.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant_key_ensure: active key not visible (run in READ COMMITTED)';
  END IF;
END $$;

-- ───────── 테넌트 키 감사(schema §11-2 감사 코드) ─────────
-- 생성 = tenant_key_create, KEK 재래핑(wrapped_kek·kms_key_version 변경) = tenant_key_rewrap, 상태 전이 = tenant_key_status.
-- 키 값·래핑본은 남기지 않는다(용도·KEK 버전·상태만). 테넌트 체인(해시 체인)에 append 한다.
INSERT INTO audit.action_code (code, description) VALUES
  ('tenant_key_create', '테넌트 DEK·색인 키 생성(D-060 ②)'),
  ('tenant_key_rewrap', '테넌트 키 KEK 재래핑(KEK 회전 잡)'),
  ('tenant_key_status', '테넌트 키 상태 전이(active·retiring·retired·shredded)');

CREATE FUNCTION app.tenant_key_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM audit.append(NEW.tenant_id, 'system', NULL, 'tenant_key_create', 'data_key', NEW.id, NULL, NEW.purpose,
                         NULL, NULL, NULL, NULL, jsonb_build_object('kms_key_version', NEW.kms_key_version, 'status', NEW.status));
    RETURN NULL;
  END IF;
  IF NEW.wrapped_kek IS DISTINCT FROM OLD.wrapped_kek OR NEW.kms_key_version IS DISTINCT FROM OLD.kms_key_version THEN
    PERFORM audit.append(NEW.tenant_id, 'system', NULL, 'tenant_key_rewrap', 'data_key', NEW.id, NULL, NEW.purpose,
                         NULL, NULL, NULL, NULL, jsonb_build_object('from_kms_key_version', OLD.kms_key_version, 'kms_key_version', NEW.kms_key_version));
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM audit.append(NEW.tenant_id, 'system', NULL, 'tenant_key_status', 'data_key', NEW.id, NULL, NEW.purpose,
                         NULL, NULL, NULL, NULL, jsonb_build_object('from', OLD.status, 'to', NEW.status));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER tenant_key_audit AFTER INSERT OR UPDATE OF status, wrapped_kek, kms_key_version ON app.data_key
  FOR EACH ROW WHEN (NEW.scope = 'tenant') EXECUTE FUNCTION app.tenant_key_audit();

-- ───────── DEK 쓰기 검사 ─────────
-- 테넌트 DEK(scope tenant·purpose field·active)이고 행 테넌트와 같을 때만. 기기 래핑 DEK는 거부한다(옛 분기 없음, SE-02 반영).
CREATE FUNCTION app.assert_dek_tenant(p_dek uuid, p_tenant uuid, p_what text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF app.current_tenant() IS NOT NULL AND p_tenant IS DISTINCT FROM app.current_tenant() THEN
    RAISE EXCEPTION '%: tenant % is not the current tenant', p_what, p_tenant;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = p_dek AND k.tenant_id = p_tenant
                 AND k.scope = 'tenant' AND k.purpose = 'field' AND k.status = 'active') THEN
    RAISE EXCEPTION '%: data key % is not an active tenant data key of this tenant', p_what, p_dek;
  END IF;
END $$;

-- 전환기(SE-20까지): 기존 트리거(0005·0007·0023)가 부르는 검사. 테넌트 키면 assert_dek_tenant, 기기 래핑 DEK면 0017 규칙 그대로.
CREATE OR REPLACE FUNCTION app.assert_dek_owner(p_dek uuid, p_tenant uuid, p_owner uuid, p_what text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = p_dek AND k.scope = 'tenant') THEN
    PERFORM app.assert_dek_tenant(p_dek, p_tenant, p_what);
    RETURN;
  END IF;
  -- 옛 분기(0017 판)
  IF app.current_tenant() IS NOT NULL AND p_tenant IS DISTINCT FROM app.current_tenant() THEN
    RAISE EXCEPTION '%: tenant % is not the current tenant', p_what, p_tenant;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = p_dek AND k.tenant_id = p_tenant
                 AND k.owner_user_id = p_owner AND k.status = 'active') THEN
    RAISE EXCEPTION '%: data key % is not an active key of the owner in this tenant', p_what, p_dek;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.data_key k JOIN app.key_generation g ON g.user_id = k.owner_user_id AND g.generation = k.generation
                 WHERE k.id = p_dek AND g.status = 'active') THEN
    RAISE EXCEPTION '%: owner keys are under loss declaration', p_what;
  END IF;
END $$;

-- ───────── 파일 키 ─────────
-- 서버 발급 파일 키(파일 본문 키)를 테넌트 DEK로 봉인한 봉투. 봉투의 dek_id = data_key_id, field type = 9(file_key).
ALTER TABLE app.file_object ADD COLUMN file_key_enc app.enc_blob,
  ADD CONSTRAINT file_key_enc_dek CHECK (file_key_enc IS NULL
    OR (app.enc_dek_id(file_key_enc) = data_key_id AND get_byte(file_key_enc, 4) = 9));

-- bz_app 은 파일 키 봉투를 읽지 못한다(0005 테이블 단위 SELECT → 열 단위). 넣기는 bz_app·bz_crypto(다른 *_enc 열과 같음).
REVOKE SELECT ON app.file_object FROM bz_app;
GRANT SELECT (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, enc_format,
              sha256_cipher, page_count, retention_until, created_at, deleted_at, purged_at) ON app.file_object TO bz_app;
GRANT INSERT (file_key_enc) ON app.file_object TO bz_app, bz_crypto;

-- 0005 파일 DEK 검사 + 모양: 테넌트 DEK 파일은 파일 키 봉투 필수, 기기 래핑 DEK 파일(옛 경로)은 파일 키 봉투 없음
CREATE OR REPLACE FUNCTION app.file_dek_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_tenant_key boolean;
BEGIN
  PERFORM app.assert_dek_owner(NEW.data_key_id, NEW.tenant_id, NEW.owner_user_id, 'file_object.data_key_id');
  SELECT k.scope = 'tenant' INTO v_tenant_key FROM app.data_key k WHERE k.id = NEW.data_key_id;
  IF v_tenant_key AND NEW.file_key_enc IS NULL THEN
    RAISE EXCEPTION 'file_object: file_key_enc is required for a tenant data key';
  ELSIF NOT v_tenant_key AND NEW.file_key_enc IS NOT NULL THEN
    RAISE EXCEPTION 'file_object: file_key_enc is only for a tenant data key';
  END IF;
  RETURN NEW;
END $$;

-- ───────── 고객 공개 서명 제출: 서버 암호화 경로 ─────────
-- api 가 서명 이미지를 파일 키로 암호화하고 파일 키를 테넌트 DEK로 봉인해 넘긴다. DEK·래핑본을 만들지 않는다.
-- p_data_key_id = 청구 테넌트의 active 테넌트 DEK. p_signatures = [{role, signer_name, preview_sha256(hex), storage_key, mime,
--   size_bytes, cipher_bytes, sha256_cipher(hex), file_key_enc(hex)}]. 나머지 규칙은 0015 판과 같다.
CREATE FUNCTION app.sigreq_submit(p_token_hash bytea, p_data_key_id uuid, p_signatures jsonb)
RETURNS TABLE (claim_status text, signed_roles text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE; c record; s jsonb; v_file uuid; v_roles text[] := '{}'; v_status text;
BEGIN
  r := app.sigreq_lock(p_token_hash);
  IF r.status <> 'opened' OR r.verified_at IS NULL THEN RAISE EXCEPTION 'signing link not verified'; END IF;
  SELECT id, tenant_id, owner_user_id, status::text AS status INTO c FROM app.claim WHERE id = r.claim_id AND deleted_at IS NULL;
  IF c.id IS NULL OR c.status NOT IN ('draft','awaiting_signature') THEN RAISE EXCEPTION 'signing link: claim cannot be signed'; END IF;
  IF jsonb_array_length(p_signatures) < 1 THEN RAISE EXCEPTION 'signing link: no signatures'; END IF;
  PERFORM app.assert_dek_tenant(p_data_key_id, c.tenant_id, 'sigreq_submit');
  FOR s IN SELECT * FROM jsonb_array_elements(p_signatures) LOOP
    IF NOT ((s->>'role') = ANY (r.roles::text[])) THEN RAISE EXCEPTION 'signing link: role % not requested', s->>'role'; END IF;
    v_file := gen_random_uuid();
    INSERT INTO app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id,
                                 sha256_cipher, file_key_enc)
    VALUES (v_file, c.tenant_id, c.owner_user_id, 'signature_image', s->>'storage_key', s->>'mime', (s->>'size_bytes')::bigint,
            (s->>'cipher_bytes')::bigint, p_data_key_id, decode(s->>'sha256_cipher', 'hex'), decode(s->>'file_key_enc', 'hex'));
    INSERT INTO app.signature (tenant_id, claim_id, party_role, signer_name, method, signature_request_id, image_file_id, preview_sha256, signed_at)
    VALUES (c.tenant_id, c.id, (s->>'role')::app.party_role, left(s->>'signer_name', 50), 'untact', r.id, v_file, decode(s->>'preview_sha256', 'hex'), now());
    v_roles := v_roles || (s->>'role');
  END LOOP;
  IF NOT (r.roles::text[] <@ v_roles) THEN RAISE EXCEPTION 'signing link: all requested roles must sign'; END IF;
  UPDATE app.signature_request SET status = 'submitted', submitted_at = now() WHERE id = r.id;
  v_status := c.status;
  IF c.status = 'awaiting_signature' THEN
    UPDATE app.claim SET status = 'signed' WHERE id = c.id;
    v_status := 'signed';
  END IF;
  PERFORM audit.append(c.tenant_id, 'customer_link', NULL, 'sigreq_submit', 'signature_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('roles', to_jsonb(v_roles), 'path', 'server'));   -- 0015판과 구분(SE-20 제거 판단)
  PERFORM app.sigreq_public_ctx(NULL);
  RETURN QUERY SELECT v_status, v_roles;
END $$;

-- ───────── 소유·실행 권한 ─────────
ALTER FUNCTION app.tenant_key_ensure(uuid, text, uuid, bytea, smallint) OWNER TO bz_owner;
ALTER FUNCTION app.assert_dek_tenant(uuid, uuid, text) OWNER TO bz_owner;
ALTER FUNCTION app.sigreq_submit(bytea, uuid, jsonb) OWNER TO bz_owner;
ALTER FUNCTION app.tenant_key_audit() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.tenant_key_ensure(uuid, text, uuid, bytea, smallint), app.assert_dek_tenant(uuid, uuid, text),
  app.sigreq_submit(bytea, uuid, jsonb), app.tenant_key_audit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.tenant_key_ensure(uuid, text, uuid, bytea, smallint) TO bz_crypto, bz_jobs;
GRANT EXECUTE ON FUNCTION app.sigreq_submit(bytea, uuid, jsonb) TO bz_app;
