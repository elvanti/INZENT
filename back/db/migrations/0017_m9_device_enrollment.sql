-- M9 device enrollment·key loss (D-053 T0-2, N29 A 요건 1~5, N31 (a)·(b), D-049 D3 재도입, scope-draft §5-4 (f)(g)(h))
-- 두 번째 기기부터의 등록·승인과 전 기기 분실(덮어쓰기) 선언의 DB 기반. 암호 연산은 브라우저가 하고 DB는 순서·범위·원자성을 강제한다.
-- DB가 강제하는 것:
--  · 등록(새 기기, 본인): pending 기기 + 등록 행. 6자리 코드는 해시(32바이트)만, 만료 10분, 사용자당 열린 등록 1개(새 요청이 이전 것을 취소)
--  · 승인(기존 active 기기): 코드 대조(행 잠금, 5회 실패 = locked 종착) → 10분 안에 공개키 지문 대조(필수 단계) → rewrapping
--    승인 기기 인자가 요청 세션의 기기(access 토큰 dev)인지는 API가 대조한다(DB는 본인 active 기기인지만 본다)
--  · 재래핑: rewrapping 중인 pending 기기에만 래핑본 제출 허용(data_key_wrap_check 교체). 진행(rewrap_total/done)·누락 목록으로 중단 후 재개
--  · 활성화 원자성: 세대 행을 FOR UPDATE로 잠그고 그 세대 active DEK 전부에 새 기기 래핑본이 있을 때만 active
--    (data_key INSERT의 FK 검사가 같은 세대 행에 KEY SHARE를 잡으므로 동시에 만들어지는 DEK와 직렬화된다)
--  · 활성 기기 상한 3대(트리거, 세대 행 잠금으로 직렬화)
--  · 기기 폐기: 래핑본 삭제(0003 트리거) + 그 기기에 연결된 세션 폐기 + 그 기기가 낀 열린 등록 취소
--  · 분실 선언: 요청(본인, TOTP는 API 게이트) → 메일 링크 토큰으로 선언(loss_pending, 유예 24시간) → 본인 또는 메일 취소 링크로 취소.
--    유예 중에는 새 DEK(0003 data_key_generation_check)·서명 링크 발급·기기 등록이 막히고, 유예가 끝나기 전에는 shredding으로 못 간다.
--    세대 상태는 이 함수들로만 바꾼다(bz_app 직접 UPDATE 회수). 선언하면 진행 중이던 기기 등록은 취소된다.
--    유예 중에는 기존 DEK로도 민감 필드(*_enc·파일)를 새로 쓰지 못한다(assert_dek_owner 교체)
--  · device_key도 함수로만 쓴다(bz_app 직접 INSERT·UPDATE 회수 — 공개키 검사·폐기 사유 제한 우회 차단)
--  · sensitive_reentry(N31 (b) 지연 재수집): 열린 표시는 (대상, 필드)당 1개, 잃은 DEK의 테넌트·소유자·세대와 일치해야 하고,
--    해결은 담당자 쓰기 범위에서 열린 표시에 한 번만
-- 감사 코드(device_enroll_request·device_approve·device_rewrap_done·device_revoke·key_loss_declare·key_loss_cancel·reentry_resolved)는
-- 0004에 이미 있다. 기록은 API가 한다(T1-1·T1-2).

-- ───────── 테이블 ─────────
CREATE TABLE app.device_enrollment (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                uuid NOT NULL REFERENCES app.app_user(id),
  new_device_key_id      uuid NOT NULL UNIQUE REFERENCES app.device_key(id),
  code_hash              bytea NOT NULL CHECK (octet_length(code_hash) = 32),
  attempts               smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at             timestamptz NOT NULL,
  status                 text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','code_verified','rewrapping','done','expired','locked','cancelled')),
  approver_device_key_id uuid REFERENCES app.device_key(id),
  code_verified_at       timestamptz,
  fingerprint_confirmed_at timestamptz,
  rewrap_total           int CHECK (rewrap_total >= 0),
  rewrap_done            int NOT NULL DEFAULT 0 CHECK (rewrap_done >= 0),
  created_at             timestamptz NOT NULL DEFAULT now(),
  completed_at           timestamptz,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  CHECK (status NOT IN ('code_verified','rewrapping','done') OR (approver_device_key_id IS NOT NULL AND code_verified_at IS NOT NULL)),
  CHECK (status NOT IN ('rewrapping','done') OR (fingerprint_confirmed_at IS NOT NULL AND rewrap_total IS NOT NULL)),
  CHECK (approver_device_key_id IS DISTINCT FROM new_device_key_id)
);
CREATE UNIQUE INDEX device_enrollment_one_open ON app.device_enrollment(user_id)
  WHERE status IN ('pending','code_verified','rewrapping');

-- 분실 선언 메일 링크(declare)·취소 링크(cancel) 토큰. 해시만 저장. 앱 역할 접근 없음(DEFINER 함수 전용)
CREATE TABLE app.key_loss_token (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL,
  generation  int  NOT NULL,
  purpose     text NOT NULL CHECK (purpose IN ('declare','cancel')),
  token_hash  bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, generation) REFERENCES app.key_generation(user_id, generation),
  CHECK (expires_at > created_at)
);
CREATE INDEX key_loss_token_live ON app.key_loss_token(user_id) WHERE used_at IS NULL;

-- 재입력 필요 표시(N31 (b)): shred 잡(bz_jobs)이 남기고, 청구 작성 시점에 그 고객·필드만 다시 받는다
CREATE TABLE app.sensitive_reentry (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id    uuid NOT NULL REFERENCES app.app_user(id),
  entity_type      text NOT NULL CHECK (entity_type IN ('customer','customer_bank_account','claim','claim_party','file_object')),
  entity_id        uuid NOT NULL,
  field            text NOT NULL,
  lost_data_key_id uuid NOT NULL REFERENCES app.data_key(id),
  lost_generation  int  NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  resolved_at      timestamptz,
  resolved_via     text CHECK (resolved_via IN ('planner_input','customer_link')),
  FOREIGN KEY (owner_user_id, lost_generation) REFERENCES app.key_generation(user_id, generation),
  CHECK ((resolved_at IS NULL) = (resolved_via IS NULL))
);
CREATE UNIQUE INDEX reentry_one_open ON app.sensitive_reentry(entity_type, entity_id, field) WHERE resolved_at IS NULL;
CREATE INDEX reentry_open ON app.sensitive_reentry(tenant_id, owner_user_id) WHERE resolved_at IS NULL;

-- ───────── 내부 경로(DEFINER = bz_owner, FORCE RLS) ─────────
CREATE POLICY internal_device_enroll ON app.key_generation FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_device_enroll ON app.device_key FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_device_enroll ON app.device_enrollment TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_key_loss ON app.key_loss_token TO bz_owner USING (true) WITH CHECK (true);

-- 세대 상태는 아래 분실 함수로만 바꾼다(직접 UPDATE면 유예를 0으로 줄이거나 메일 확인을 건너뛸 수 있다)
DROP POLICY self_update ON app.key_generation;
REVOKE UPDATE ON app.key_generation FROM bz_app;
-- 기기도 같은 원칙: 등록은 device_first_setup·device_enroll_request, 활성화는 device_enroll_activate, 폐기는 device_revoke로만
DROP POLICY self_insert ON app.device_key;
DROP POLICY self_update ON app.device_key;
REVOKE INSERT, UPDATE ON app.device_key FROM bz_app;

-- ───────── 규칙 트리거 ─────────
-- key_generation 전이(0003 표 유지) + 유예 규칙: loss_pending 진입은 지금 시각의 선언·24시간 유예 필수(소급 선언 금지),
-- 유예 중 기한 변경 금지, shredding은 유예가 끝난 뒤에만(기한이 없으면 불가).
CREATE OR REPLACE FUNCTION app.key_generation_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.generation <> OLD.generation THEN
    RAISE EXCEPTION 'key_generation identity is immutable';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN
     (('active','loss_pending'), ('loss_pending','active'), ('loss_pending','shredding'), ('shredding','shredded')) THEN
    RAISE EXCEPTION 'key_generation transition % -> % not allowed', OLD.status, NEW.status;
  END IF;
  IF NEW.status = 'loss_pending' AND OLD.status = 'active' AND (NEW.loss_declared_at IS NULL
     OR NEW.loss_declared_at < now() - interval '1 minute'
     OR NEW.loss_cooldown_until IS NULL OR NEW.loss_cooldown_until < NEW.loss_declared_at + interval '24 hours') THEN
    RAISE EXCEPTION 'key_generation: loss declaration needs a 24 hour grace period from now';
  END IF;
  IF OLD.status = 'loss_pending' AND NEW.status = 'loss_pending'
     AND (NEW.loss_cooldown_until IS DISTINCT FROM OLD.loss_cooldown_until OR NEW.loss_declared_at IS DISTINCT FROM OLD.loss_declared_at) THEN
    RAISE EXCEPTION 'key_generation: grace period cannot be changed';
  END IF;
  IF OLD.status = 'loss_pending' AND NEW.status = 'shredding' AND COALESCE(OLD.loss_cooldown_until, 'infinity') > now() THEN
    RAISE EXCEPTION 'key_generation: grace period is not over';
  END IF;
  RETURN NEW;
END $$;

-- 래핑 대상 = DEK 소유자의 같은 세대 active 기기, 또는 지문 대조까지 끝나 재래핑 중인 등록의 pending 기기. alg 일치.
-- 재래핑(pending 기기 대상)은 소유자 본인만: 배정 assistant 등이 (DEK, 새 기기) 자리를 쓰레기 래핑본으로 선점하면
-- 정상 재래핑이 PK 충돌로 막히고 '못 여는 기기'가 활성화된다(0003 submit_by_dek_owner의 선점 차단과 같은 취지).
CREATE OR REPLACE FUNCTION app.data_key_wrap_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.data_key k JOIN app.device_key d
                   ON d.user_id = k.owner_user_id AND d.generation = k.generation
                 WHERE k.id = NEW.data_key_id AND d.id = NEW.device_key_id AND d.alg = NEW.alg
                   AND (d.status = 'active' OR (d.status = 'pending' AND d.user_id = app.current_user_id() AND EXISTS (
                          SELECT 1 FROM app.device_enrollment e WHERE e.new_device_key_id = d.id AND e.status = 'rewrapping')))) THEN
    RAISE EXCEPTION 'wrap target % is not an active (or rewrapping) device of the DEK owner (same generation, same alg)', NEW.device_key_id;
  END IF;
  RETURN NEW;
END $$;

-- 민감 필드 쓰기 검사(0007 판 유지) + 소유자 세대가 active일 때만: 분실 유예·파기 중에는 기존 DEK로도 새로 쓰지 않는다(N31 (a) 2).
CREATE OR REPLACE FUNCTION app.assert_dek_owner(p_dek uuid, p_tenant uuid, p_owner uuid, p_what text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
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

-- 활성 기기 상한 3대. 세대 행을 잠가 동시 활성화 두 건이 각자 '2대'를 보고 4대가 되지 않게 한다.
CREATE FUNCTION app.device_key_active_cap() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_n int;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'active' THEN RETURN NEW; END IF;
  PERFORM 1 FROM app.key_generation g WHERE g.user_id = NEW.user_id AND g.generation = NEW.generation FOR UPDATE;
  SELECT count(*) INTO v_n FROM app.device_key d WHERE d.user_id = NEW.user_id AND d.status = 'active' AND d.id <> NEW.id;
  IF v_n >= 3 THEN
    RAISE EXCEPTION 'device limit: at most 3 active devices per user';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER device_key_active_cap BEFORE INSERT OR UPDATE OF status ON app.device_key
  FOR EACH ROW WHEN (NEW.status = 'active') EXECUTE FUNCTION app.device_key_active_cap();

-- 기기 폐기 정리(어느 경로로 폐기하든): 그 기기에 연결된 세션 폐기, 그 기기가 낀 열린 등록 취소. 래핑본 삭제는 0003 트리거.
CREATE FUNCTION app.device_key_revoke_cleanup() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE app.auth_session SET revoked_at = now(), revoke_reason = 'device_revoked'
   WHERE device_key_id = NEW.id AND revoked_at IS NULL;
  UPDATE app.device_enrollment SET status = 'cancelled', completed_at = now()
   WHERE (new_device_key_id = NEW.id OR approver_device_key_id = NEW.id) AND status IN ('pending','code_verified','rewrapping');
  RETURN NULL;
END $$;
CREATE TRIGGER device_key_revoke_cleanup AFTER UPDATE OF status ON app.device_key
  FOR EACH ROW WHEN (NEW.status = 'revoked' AND OLD.status <> 'revoked')
  EXECUTE FUNCTION app.device_key_revoke_cleanup();

-- 등록 전이: pending→code_verified|expired|locked|cancelled, code_verified→rewrapping|cancelled, rewrapping→done|cancelled.
CREATE FUNCTION app.device_enrollment_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.user_id <> OLD.user_id OR NEW.new_device_key_id <> OLD.new_device_key_id
     OR NEW.code_hash <> OLD.code_hash OR NEW.expires_at <> OLD.expires_at THEN
    RAISE EXCEPTION 'device_enrollment identity is immutable';
  END IF;
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN
     (('pending','code_verified'), ('pending','expired'), ('pending','locked'), ('pending','cancelled'),
      ('code_verified','rewrapping'), ('code_verified','cancelled'), ('rewrapping','done'), ('rewrapping','cancelled')) THEN
    RAISE EXCEPTION 'device_enrollment transition % -> % not allowed', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER device_enrollment_transition BEFORE UPDATE ON app.device_enrollment
  FOR EACH ROW EXECUTE FUNCTION app.device_enrollment_transition();

-- 끝나지 못한 등록(만료·잠김·취소)의 pending 기기는 폐기한다 → 부분 재래핑본도 0003 트리거로 삭제된다.
CREATE FUNCTION app.device_enrollment_closed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE app.device_key SET status = 'revoked', revoked_at = now(), revoke_reason = 'user_revoked'
   WHERE id = NEW.new_device_key_id AND status = 'pending';
  RETURN NULL;
END $$;
CREATE TRIGGER device_enrollment_closed AFTER UPDATE OF status ON app.device_enrollment
  FOR EACH ROW WHEN (NEW.status IN ('expired','locked','cancelled') AND OLD.status <> NEW.status)
  EXECUTE FUNCTION app.device_enrollment_closed();

-- 분실 유예(또는 파기 진행) 중인 소유자의 청구에는 비대면 서명 링크를 새로 만들지 않는다(N31 (a)).
CREATE FUNCTION app.signature_request_key_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- 현재 세대 행을 FOR SHARE로 잠가 동시에 커밋되는 분실 선언과 직렬화한다(선언이 먼저면 기다린 뒤 아래 검사가 본다)
  PERFORM 1 FROM app.claim c JOIN app.key_generation g ON g.user_id = c.owner_user_id
    WHERE c.id = NEW.claim_id AND g.status IN ('active','loss_pending','shredding') FOR SHARE OF g;
  IF EXISTS (SELECT 1 FROM app.claim c JOIN app.key_generation g ON g.user_id = c.owner_user_id
              WHERE c.id = NEW.claim_id AND g.status IN ('loss_pending','shredding')) THEN
    RAISE EXCEPTION 'signing link: owner keys are under loss declaration';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER signature_request_key_guard BEFORE INSERT ON app.signature_request
  FOR EACH ROW EXECUTE FUNCTION app.signature_request_key_guard();

-- 재입력 표시는 잃은 DEK와 맞아야 한다(테넌트·소유자·세대). 잘못 가리키면 엉뚱한 고객·필드가 재입력 대상이 된다.
CREATE FUNCTION app.sensitive_reentry_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = NEW.lost_data_key_id AND k.tenant_id = NEW.tenant_id
                 AND k.owner_user_id = NEW.owner_user_id AND k.generation = NEW.lost_generation) THEN
    RAISE EXCEPTION 'sensitive_reentry: lost data key does not match tenant/owner/generation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sensitive_reentry_check BEFORE INSERT OR UPDATE OF tenant_id, owner_user_id, lost_data_key_id, lost_generation
  ON app.sensitive_reentry FOR EACH ROW EXECUTE FUNCTION app.sensitive_reentry_check();

-- ───────── 기기 등록·승인 함수(본인 컨텍스트: withUser) ─────────
CREATE FUNCTION app.device_ctx_user() RETURNS uuid LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'device function requires user context'; END IF;
  RETURN v_user;
END $$;

-- 새 기기(로그인한 본인 브라우저): pending 기기 + 등록. 코드는 API가 만들어 새 기기에만 보여 주고 해시만 넘긴다.
CREATE FUNCTION app.device_enroll_request(p_public_key bytea, p_alg text, p_platform text, p_label text,
                                          p_storage_persisted boolean, p_code_hash bytea)
RETURNS TABLE (enrollment_id uuid, device_key_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); v_gen int; v_dev uuid := gen_random_uuid(); v_enr uuid := gen_random_uuid();
        v_exp timestamptz := now() + interval '10 minutes';
BEGIN
  IF p_alg IS DISTINCT FROM 'hpke-p256-sha256-aes256gcm' OR octet_length(p_public_key) <> 65 OR get_byte(p_public_key, 0) <> 4 THEN
    RAISE EXCEPTION 'device enroll: unsupported public key';
  END IF;
  IF octet_length(p_code_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION 'device enroll: bad code hash'; END IF;
  SELECT g.generation INTO v_gen FROM app.key_generation g WHERE g.user_id = v_user AND g.status = 'active' FOR UPDATE;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'device enroll: no active key generation (first device setup or loss pending)'; END IF;
  IF (SELECT count(*) FROM app.device_key d WHERE d.user_id = v_user AND d.status = 'active') >= 3 THEN
    RAISE EXCEPTION 'device limit: at most 3 active devices per user';
  END IF;
  -- 새 요청이 이긴다: 이전 열린 등록은 취소(그 pending 기기와 부분 래핑본은 정리 트리거가 폐기)
  UPDATE app.device_enrollment e SET status = 'cancelled', completed_at = now()
   WHERE e.user_id = v_user AND e.status IN ('pending','code_verified','rewrapping');
  INSERT INTO app.device_key (id, user_id, generation, alg, public_key, public_key_sha256, platform, label, storage_persisted)
  VALUES (v_dev, v_user, v_gen, p_alg, p_public_key, sha256(p_public_key), p_platform, left(p_label, 50), p_storage_persisted);
  INSERT INTO app.device_enrollment (id, user_id, new_device_key_id, code_hash, expires_at)
  VALUES (v_enr, v_user, v_dev, p_code_hash, v_exp);
  RETURN QUERY SELECT v_enr, v_dev, v_exp;
END $$;

-- 승인 1단계(기존 active 기기): 열린 등록의 코드 대조. 행 잠금으로 동시 시도가 1회 시도로 여러 번 추측하지 못하게,
-- 실패마다 attempts+1, 5회째 locked(종착). 맞으면 새 기기 공개키·지문을 돌려준다(화면 대조용).
CREATE FUNCTION app.device_enroll_verify_code(p_approver_device uuid, p_code_hash bytea)
RETURNS TABLE (ok boolean, status text, remaining_attempts int, enrollment_id uuid, new_device_key_id uuid,
               public_key bytea, public_key_sha256 bytea, platform text, label text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; d app.device_key%ROWTYPE; v_attempts int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.device_key a WHERE a.id = p_approver_device AND a.user_id = v_user AND a.status = 'active') THEN
    RAISE EXCEPTION 'device enroll: approver is not an active device of the user';
  END IF;
  SELECT * INTO e FROM app.device_enrollment x WHERE x.user_id = v_user AND x.status = 'pending' FOR UPDATE;
  IF e.id IS NULL THEN
    RETURN QUERY SELECT false, 'none'::text, 0, NULL::uuid, NULL::uuid, NULL::bytea, NULL::bytea, NULL::text, NULL::text;
    RETURN;
  END IF;
  IF e.expires_at <= now() THEN
    UPDATE app.device_enrollment SET status = 'expired', completed_at = now() WHERE id = e.id;
    RETURN QUERY SELECT false, 'expired'::text, 0, e.id, NULL::uuid, NULL::bytea, NULL::bytea, NULL::text, NULL::text;
    RETURN;
  END IF;
  IF p_code_hash IS NOT NULL AND p_code_hash = e.code_hash THEN
    UPDATE app.device_enrollment SET status = 'code_verified', approver_device_key_id = p_approver_device, code_verified_at = now()
     WHERE id = e.id;
    SELECT * INTO d FROM app.device_key WHERE id = e.new_device_key_id;
    RETURN QUERY SELECT true, 'code_verified'::text, 5 - e.attempts, e.id, d.id, d.public_key, d.public_key_sha256, d.platform, d.label;
    RETURN;
  END IF;
  v_attempts := e.attempts + 1;
  UPDATE app.device_enrollment SET attempts = v_attempts,
         status = CASE WHEN v_attempts >= 5 THEN 'locked' ELSE 'pending' END,
         completed_at = CASE WHEN v_attempts >= 5 THEN now() END
   WHERE id = e.id;
  RETURN QUERY SELECT false, CASE WHEN v_attempts >= 5 THEN 'locked' ELSE 'pending' END, 5 - v_attempts, e.id,
                      NULL::uuid, NULL::bytea, NULL::bytea, NULL::text, NULL::text;
END $$;

-- 승인 2단계(같은 승인 기기): 사용자가 두 화면의 지문을 대조했다는 확인. 승인 기기가 래핑할 공개키의 지문을 넘기고 DB가 새 기기와 대조한다.
-- 코드 대조 후 10분 안에 해야 한다(재래핑 재개에는 기한 없음). 통과하면 rewrapping — 이때부터 새 기기로 래핑본을 낼 수 있다(지문 대조를 건너뛴 재래핑 불가).
CREATE FUNCTION app.device_enroll_confirm(p_enrollment uuid, p_approver_device uuid, p_public_key_sha256 bytea)
RETURNS TABLE (rewrap_total int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; d app.device_key%ROWTYPE; v_total int;
BEGIN
  SELECT * INTO e FROM app.device_enrollment x WHERE x.id = p_enrollment AND x.user_id = v_user FOR UPDATE;
  IF e.id IS NULL OR e.status <> 'code_verified' OR e.approver_device_key_id IS DISTINCT FROM p_approver_device THEN
    RAISE EXCEPTION 'device enroll: enrollment is not awaiting fingerprint confirmation by this device';
  END IF;
  IF e.code_verified_at <= now() - interval '10 minutes' THEN
    RAISE EXCEPTION 'device enroll: code verification is older than 10 minutes (request again)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key a WHERE a.id = p_approver_device AND a.status = 'active') THEN
    RAISE EXCEPTION 'device enroll: approver is not active';
  END IF;
  SELECT * INTO d FROM app.device_key WHERE id = e.new_device_key_id;
  IF p_public_key_sha256 IS DISTINCT FROM d.public_key_sha256 THEN
    RAISE EXCEPTION 'device enroll: fingerprint mismatch';
  END IF;
  SELECT count(*) INTO v_total FROM app.data_key k
   WHERE k.owner_user_id = v_user AND k.generation = d.generation AND k.status = 'active';
  UPDATE app.device_enrollment SET status = 'rewrapping', fingerprint_confirmed_at = now(), rewrap_total = v_total, rewrap_done = 0
   WHERE id = e.id;
  RETURN QUERY SELECT v_total;
END $$;

-- 재래핑 진행(재개용): 현재 세대 active DEK 수와 그중 새 기기 래핑본이 있는 수를 다시 세어 저장한다.
CREATE FUNCTION app.device_enroll_progress(p_enrollment uuid)
RETURNS TABLE (status text, rewrap_total int, rewrap_done int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; v_gen int; v_total int; v_done int;
BEGIN
  SELECT * INTO e FROM app.device_enrollment x WHERE x.id = p_enrollment AND x.user_id = v_user FOR UPDATE;
  IF e.id IS NULL THEN RAISE EXCEPTION 'device enroll: enrollment not found'; END IF;
  IF e.status = 'rewrapping' THEN
    SELECT d.generation INTO v_gen FROM app.device_key d WHERE d.id = e.new_device_key_id;
    SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM app.data_key_wrap w
                                                     WHERE w.data_key_id = k.id AND w.device_key_id = e.new_device_key_id))
      INTO v_total, v_done
      FROM app.data_key k WHERE k.owner_user_id = v_user AND k.generation = v_gen AND k.status = 'active';
    UPDATE app.device_enrollment SET rewrap_total = v_total, rewrap_done = v_done WHERE id = e.id;
    e.rewrap_total := v_total; e.rewrap_done := v_done;
  END IF;
  RETURN QUERY SELECT e.status, e.rewrap_total, e.rewrap_done;
END $$;

-- 재래핑할 DEK 목록(새 기기 래핑본이 아직 없는 것, id 순 페이지). 테넌트별로 묶어 업로드하도록 tenant_id를 함께 준다.
CREATE FUNCTION app.device_enroll_missing(p_enrollment uuid, p_after uuid, p_limit int)
RETURNS TABLE (data_key_id uuid, tenant_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; v_gen int;
BEGIN
  SELECT * INTO e FROM app.device_enrollment x WHERE x.id = p_enrollment AND x.user_id = v_user;
  IF e.id IS NULL OR e.status <> 'rewrapping' THEN RAISE EXCEPTION 'device enroll: enrollment is not rewrapping'; END IF;
  SELECT d.generation INTO v_gen FROM app.device_key d WHERE d.id = e.new_device_key_id;
  RETURN QUERY
    SELECT k.id, k.tenant_id FROM app.data_key k
     WHERE k.owner_user_id = v_user AND k.generation = v_gen AND k.status = 'active'
       AND k.id > COALESCE(p_after, '00000000-0000-0000-0000-000000000000'::uuid)
       AND NOT EXISTS (SELECT 1 FROM app.data_key_wrap w WHERE w.data_key_id = k.id AND w.device_key_id = e.new_device_key_id)
     ORDER BY k.id LIMIT least(greatest(COALESCE(p_limit, 100), 1), 500);
END $$;

-- 활성화(원자성): 세대 행 FOR UPDATE → 그 세대 active DEK 중 새 기기 래핑본 누락이 0일 때만 active. 1건이라도 빠지면 거부.
CREATE FUNCTION app.device_enroll_activate(p_enrollment uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; v_gen int; v_missing int; v_total int;
BEGIN
  SELECT d.generation INTO v_gen FROM app.device_enrollment x JOIN app.device_key d ON d.id = x.new_device_key_id
   WHERE x.id = p_enrollment AND x.user_id = v_user;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'device enroll: enrollment not found'; END IF;
  -- 잠금 순서: 세대 → 등록(등록 요청 함수와 같은 순서)
  PERFORM 1 FROM app.key_generation g WHERE g.user_id = v_user AND g.generation = v_gen AND g.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'device enroll: key generation is not active'; END IF;
  SELECT * INTO e FROM app.device_enrollment x WHERE x.id = p_enrollment FOR UPDATE;
  IF e.status <> 'rewrapping' THEN RAISE EXCEPTION 'device enroll: enrollment is not rewrapping'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key a WHERE a.id = e.approver_device_key_id AND a.status = 'active') THEN
    RAISE EXCEPTION 'device enroll: approver is not active';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM app.data_key_wrap w
                                                       WHERE w.data_key_id = k.id AND w.device_key_id = e.new_device_key_id))
    INTO v_total, v_missing
    FROM app.data_key k WHERE k.owner_user_id = v_user AND k.generation = v_gen AND k.status = 'active';
  IF v_missing > 0 THEN
    RAISE EXCEPTION 'device enroll: % data key(s) not rewrapped for the new device', v_missing;
  END IF;
  UPDATE app.device_key SET status = 'active', approved_by_device_id = e.approver_device_key_id, approved_at = now()
   WHERE id = e.new_device_key_id AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'device enroll: new device is not pending'; END IF;
  UPDATE app.device_enrollment SET status = 'done', rewrap_total = v_total, rewrap_done = v_total, completed_at = now()
   WHERE id = e.id;
  RETURN e.new_device_key_id;
END $$;

-- 기기 폐기(본인 기기, pending·active). 래핑본·세션·열린 등록 정리는 트리거가 한다.
CREATE FUNCTION app.device_revoke(p_device uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user();
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('user_revoked','lost','storage_cleared') THEN
    RAISE EXCEPTION 'device revoke: bad reason';
  END IF;
  UPDATE app.device_key SET status = 'revoked', revoked_at = now(), revoke_reason = p_reason
   WHERE id = p_device AND user_id = v_user AND status IN ('pending','active');
  IF NOT FOUND THEN RAISE EXCEPTION 'device revoke: not a live device of the user'; END IF;
END $$;

-- ───────── 분실 선언(N31 (a) B: TOTP + 메일 링크 + 24시간 유예) ─────────
-- 1) 요청(본인, API가 TOTP 신선도 확인 후): 선언 링크 토큰 해시 저장(30분). 이전 미사용 선언 링크는 무효.
CREATE FUNCTION app.key_loss_request(p_token_hash bytea) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); v_gen int; v_exp timestamptz := now() + interval '30 minutes';
BEGIN
  IF octet_length(p_token_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  SELECT g.generation INTO v_gen FROM app.key_generation g WHERE g.user_id = v_user AND g.status = 'active' FOR UPDATE;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'key loss: no active key generation'; END IF;
  UPDATE app.key_loss_token SET used_at = now() WHERE user_id = v_user AND purpose = 'declare' AND used_at IS NULL;
  INSERT INTO app.key_loss_token (user_id, generation, purpose, token_hash, expires_at) VALUES (v_user, v_gen, 'declare', p_token_hash, v_exp);
  RETURN v_exp;
END $$;

-- 2) 선언(메일 링크, 컨텍스트 없음): 토큰 소비 → loss_pending, 유예 24시간. 메일 취소 링크 토큰(유예 끝까지 유효)을 함께 저장.
CREATE FUNCTION app.key_loss_declare(p_token_hash bytea, p_cancel_token_hash bytea)
RETURNS TABLE (user_id uuid, cooldown_until timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.key_loss_token%ROWTYPE; v_until timestamptz := now() + interval '24 hours';
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_cancel_token_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  UPDATE app.key_loss_token k SET used_at = now()
   WHERE k.token_hash = p_token_hash AND k.purpose = 'declare' AND k.used_at IS NULL AND k.expires_at > now()
  RETURNING * INTO t;
  IF t.id IS NULL THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  UPDATE app.key_generation g SET status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = v_until
   WHERE g.user_id = t.user_id AND g.generation = t.generation AND g.status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  INSERT INTO app.key_loss_token (user_id, generation, purpose, token_hash, expires_at)
  VALUES (t.user_id, t.generation, 'cancel', p_cancel_token_hash, v_until);
  -- 진행 중이던 기기 등록은 취소(정리 트리거가 pending 기기·부분 래핑본을 폐기). 취소해도 되살리지 않는다
  UPDATE app.device_enrollment e SET status = 'cancelled', completed_at = now()
   WHERE e.user_id = t.user_id AND e.status IN ('pending','code_verified','rewrapping');
  RETURN QUERY SELECT t.user_id, v_until;
END $$;

-- 취소 공통: loss_pending → active, 남은 링크 무효.
CREATE FUNCTION app.key_loss_cancel_for(p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE app.key_generation g SET status = 'active', loss_declared_at = NULL, loss_cooldown_until = NULL
   WHERE g.user_id = p_user AND g.status = 'loss_pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'key loss: nothing to cancel'; END IF;
  UPDATE app.key_loss_token SET used_at = now() WHERE user_id = p_user AND used_at IS NULL;
END $$;

-- 3a) 취소(남은 기기에서 본인, API가 TOTP 확인)
CREATE FUNCTION app.key_loss_cancel() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM app.key_loss_cancel_for(app.device_ctx_user());
END $$;

-- 3b) 취소(메일 취소 링크, 컨텍스트 없음)
CREATE FUNCTION app.key_loss_cancel_by_token(p_token_hash bytea) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.key_loss_token%ROWTYPE;
BEGIN
  PERFORM app.auth_assert_no_context();
  UPDATE app.key_loss_token k SET used_at = now()
   WHERE k.token_hash = p_token_hash AND k.purpose = 'cancel' AND k.used_at IS NULL AND k.expires_at > now()
  RETURNING * INTO t;
  IF t.id IS NULL THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  PERFORM app.key_loss_cancel_for(t.user_id);
  RETURN t.user_id;
END $$;

-- ───────── RLS ─────────
ALTER TABLE app.device_enrollment ENABLE ROW LEVEL SECURITY; ALTER TABLE app.device_enrollment FORCE ROW LEVEL SECURITY;
ALTER TABLE app.key_loss_token    ENABLE ROW LEVEL SECURITY; ALTER TABLE app.key_loss_token    FORCE ROW LEVEL SECURITY;
ALTER TABLE app.sensitive_reentry ENABLE ROW LEVEL SECURITY; ALTER TABLE app.sensitive_reentry FORCE ROW LEVEL SECURITY;

-- 등록: 본인 것만 읽기. 쓰기는 위 함수 전용(코드 해시는 읽기 GRANT에서도 뺀다)
CREATE POLICY self_read ON app.device_enrollment FOR SELECT TO bz_app USING (user_id = app.current_user_id());
GRANT SELECT (id, user_id, new_device_key_id, attempts, expires_at, status, approver_device_key_id, code_verified_at,
              fingerprint_confirmed_at, rewrap_total, rewrap_done, created_at, completed_at) ON app.device_enrollment TO bz_app;

-- key_loss_token: 정책·GRANT 없음 = 앱 역할 접근 불가

-- 재입력 표시: 테넌트 격리 + 담당자 가시성(고객과 같은 규칙). 해결 표시만 담당자 쓰기 범위에서 열린 행에 한 번. 생성은 shred 잡(bz_jobs)
CREATE POLICY tenant_isolation ON app.sensitive_reentry
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY owner_scope_read ON app.sensitive_reentry AS RESTRICTIVE FOR SELECT TO bz_app USING (app.owner_visible(owner_user_id));
CREATE POLICY owner_scope_upd ON app.sensitive_reentry AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.owner_writable(owner_user_id) AND resolved_at IS NULL)
  WITH CHECK (app.owner_writable(owner_user_id) AND resolved_at IS NOT NULL);
GRANT SELECT ON app.sensitive_reentry TO bz_app;
GRANT UPDATE (resolved_at, resolved_via) ON app.sensitive_reentry TO bz_app;
GRANT INSERT (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
  ON app.sensitive_reentry TO bz_jobs;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.device_enroll_request(bytea, text, text, text, boolean, bytea), app.device_enroll_verify_code(uuid, bytea),
  app.device_enroll_confirm(uuid, uuid, bytea), app.device_enroll_progress(uuid), app.device_enroll_missing(uuid, uuid, int),
  app.device_enroll_activate(uuid), app.device_revoke(uuid, text),
  app.key_loss_request(bytea), app.key_loss_declare(bytea, bytea), app.key_loss_cancel(), app.key_loss_cancel_by_token(bytea)
  TO bz_app;

-- ───────── 소유자 = bz_owner (0003과 같은 블록) ─────────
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
END $$;
