-- M9 미청구 조회 링크·결정 묶음(spec 2026-12-08 unclaimed-codef §4.1·4.3). 서명 링크(0015 sigreq_*)와 같은 모양이다.
-- 고객은 로그인 없이 링크 토큰만으로 CODEF 조회를 하고, 그 결과(엔진 입력)를 발급 설계사 기기 키로 암호화해 제출한다.
-- 고객 페이지(API 공개 경로, bz_app 연결, 사용자·테넌트 컨텍스트 없음)는 아래 DEFINER 함수만 부른다. 토큰 해시를 아는 것이 권한이다.
-- DB가 강제하는 것:
--  · 열람(open): 시간이 지난 링크는 expired로 남기고, pending→opened. 응답은 가린 고객 이름·만료·남은 시도뿐.
--    잠김·제출·회수된 링크는 예외(만료는 표시를 커밋해야 해서 상태로 돌려준다)
--  · 확인(verify): 고객 생년월일 비교를 DB 안에서 한다. 행 잠금으로 동시 시도가 한 번의 시도로 여러 번 추측하지 못하게,
--    실패마다 attempts+1, 한도에서 영구 locked(종착)
--  · CODEF 호출 상한(count_call): 확인 통과한 열린 링크만, API별 1차 3회·2way 10회. 호출 내용은 남기지 않고 횟수만 센다
--  · 수신자 키(keys): 확인 통과한 열린 링크만, 링크 발급자의 현재 세대 active 기기 공개키
--  · 제출(submit): 확인 통과·열림·미만료일 때만. 고객 브라우저가 발급자 기기 공개키로 래핑한 새 DEK(created_by = customer_link,
--    소유자 = 발급자) + 암호문 입력 파일(unclaimed_input) → 링크 submitted(이후 모든 함수 거부)
--  · 결정 묶음: 고객당 한 행, 낙관적 잠금(version). 파일은 쓰는 사람 소유의 unclaimed_decisions 용도만
-- 감사는 발급·회수(API가 남김)·열람·확인(실패 포함)·제출만 남긴다. CODEF 요청·응답은 DB 어디에도 두지 않는다(AGENTS.md §5 예외).
-- ADD VALUE 한 값은 같은 트랜잭션에서 쓰지 못한다: 아래 정책·검사는 새 값을 text로 비교하고, 함수 본문은 실행 때 해석된다.

ALTER TYPE app.file_purpose ADD VALUE 'unclaimed_input';
ALTER TYPE app.file_purpose ADD VALUE 'unclaimed_decisions';

INSERT INTO audit.action_code (code) VALUES ('unclaimed_create'), ('unclaimed_revoke'), ('unclaimed_open'), ('unclaimed_verify'), ('unclaimed_submit');

CREATE TYPE app.unclaimed_status AS ENUM ('pending','opened','submitted','expired','revoked','locked');

-- ───────── 테이블 ─────────
CREATE TABLE app.unclaimed_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts smallint NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  verified_at timestamptz,
  status app.unclaimed_status NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  opened_at timestamptz, submitted_at timestamptz,
  input_file_id uuid,
  codef_calls jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(codef_calls) = 'object'),
  created_by uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'submitted' OR (verified_at IS NOT NULL AND input_file_id IS NOT NULL)),
  CHECK (expires_at > created_at),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, input_file_id) REFERENCES app.file_object(tenant_id, id)
);
CREATE UNIQUE INDEX unclaimed_one_open ON app.unclaimed_request(customer_id) WHERE status IN ('pending','opened');

CREATE TABLE app.unclaimed_decision_set (
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid PRIMARY KEY,
  file_id uuid NOT NULL,
  version int NOT NULL DEFAULT 1,
  updated_by uuid NOT NULL REFERENCES app.app_user(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, file_id) REFERENCES app.file_object(tenant_id, id)
);
ALTER TYPE app.unclaimed_status OWNER TO bz_owner;
ALTER TABLE app.unclaimed_request OWNER TO bz_owner;
ALTER TABLE app.unclaimed_decision_set OWNER TO bz_owner;

CREATE TRIGGER unclaimed_decision_set_bump_version BEFORE UPDATE ON app.unclaimed_decision_set
  FOR EACH ROW EXECUTE FUNCTION app.bump_version();

-- 링크 상태: pending→opened→submitted, pending|opened→expired|revoked|locked (종착). 대상·토큰·발급자는 바꾸지 않는다
CREATE FUNCTION app.unclaimed_request_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (
       ('pending','opened'), ('opened','submitted'), ('pending','expired'), ('opened','expired'),
       ('pending','revoked'), ('opened','revoked'), ('pending','locked'), ('opened','locked')) THEN
    RAISE EXCEPTION 'unclaimed_request transition % -> % not allowed', OLD.status, NEW.status;
  END IF;
  IF NEW.customer_id <> OLD.customer_id OR NEW.token_hash <> OLD.token_hash OR NEW.created_by <> OLD.created_by THEN
    RAISE EXCEPTION 'unclaimed_request identity is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER unclaimed_request_transition BEFORE UPDATE ON app.unclaimed_request
  FOR EACH ROW EXECUTE FUNCTION app.unclaimed_request_transition();

-- ───────── RLS ─────────
ALTER TABLE app.unclaimed_request      ENABLE ROW LEVEL SECURITY; ALTER TABLE app.unclaimed_request      FORCE ROW LEVEL SECURITY;
ALTER TABLE app.unclaimed_decision_set ENABLE ROW LEVEL SECURITY; ALTER TABLE app.unclaimed_decision_set FORCE ROW LEVEL SECURITY;

-- 가시성·회수는 부모 고객을 따른다(정책 안 서브쿼리에도 customer RLS가 걸린다, 0005 via_customer_* 와 같다).
-- 발급·결정 쓰기는 고객 담당 설계사 본인만: 제출물은 발급자 기기 키로, 결정 파일은 쓴 사람 키로 암호화되므로
-- 배정 assistant 가 하면 담당 설계사가 열 수 없다
CREATE POLICY tenant_isolation ON app.unclaimed_request
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_customer_read ON app.unclaimed_request AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = unclaimed_request.customer_id));
CREATE POLICY via_customer_ins ON app.unclaimed_request AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  created_by = app.current_user_id()
  AND EXISTS (SELECT 1 FROM app.customer c WHERE c.id = unclaimed_request.customer_id AND c.deleted_at IS NULL
                AND c.owner_user_id = app.current_user_id()));
-- 설계사 쪽 수정은 회수·만료·잠금 표시만. 고객 쪽(열람·확인·호출 횟수·제출)은 아래 DEFINER 함수가 한다
CREATE POLICY via_customer_upd ON app.unclaimed_request AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.customer c WHERE c.id = unclaimed_request.customer_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (status IN ('revoked','expired','locked'));
CREATE POLICY internal_customer_link ON app.unclaimed_request TO bz_owner USING (true) WITH CHECK (true);

CREATE POLICY tenant_isolation ON app.unclaimed_decision_set
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_customer_read ON app.unclaimed_decision_set AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = unclaimed_decision_set.customer_id));
-- 결정 파일 = 쓰는 사람 본인 소유의 결정 묶음 파일(남의 키로 암호화된 파일을 가리키면 쓴 사람도 못 연다)
CREATE POLICY via_customer_ins ON app.unclaimed_decision_set AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  updated_by = app.current_user_id()
  AND EXISTS (SELECT 1 FROM app.customer c WHERE c.id = unclaimed_decision_set.customer_id AND c.deleted_at IS NULL
                AND c.owner_user_id = app.current_user_id())
  AND EXISTS (SELECT 1 FROM app.file_object f WHERE f.id = unclaimed_decision_set.file_id
                AND f.owner_user_id = app.current_user_id() AND f.purpose::text = 'unclaimed_decisions'));
CREATE POLICY via_customer_upd ON app.unclaimed_decision_set AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.customer c WHERE c.id = unclaimed_decision_set.customer_id AND c.owner_user_id = app.current_user_id()))
  WITH CHECK (
    updated_by = app.current_user_id()
    AND EXISTS (SELECT 1 FROM app.file_object f WHERE f.id = unclaimed_decision_set.file_id
                  AND f.owner_user_id = app.current_user_id() AND f.purpose::text = 'unclaimed_decisions'));

-- ───────── 열 단위 GRANT (토큰 해시는 앱이 읽지 않는다, 0007 signature_request 와 같다) ─────────
GRANT SELECT (id, tenant_id, customer_id, attempts, max_attempts, verified_at, status, expires_at, opened_at, submitted_at,
              input_file_id, codef_calls, created_by, created_at)
  ON app.unclaimed_request TO bz_app;
GRANT INSERT (id, tenant_id, customer_id, token_hash, expires_at, created_by) ON app.unclaimed_request TO bz_app;
GRANT UPDATE (status) ON app.unclaimed_request TO bz_app;

GRANT SELECT (tenant_id, customer_id, file_id, version, updated_by, updated_at) ON app.unclaimed_decision_set TO bz_app;
GRANT INSERT (tenant_id, customer_id, file_id, updated_by) ON app.unclaimed_decision_set TO bz_app;
GRANT UPDATE (file_id, updated_by) ON app.unclaimed_decision_set TO bz_app;

-- ───────── 공개 함수 ─────────
-- 토큰으로 링크 한 행을 잠그고 가져온다(없으면 예외 — 이유 구분 없음). 시간이 지난 열린 링크는 expired로 바꿔 남긴다.
-- 고객 행은 잠그지 않는다: 고객 → 링크 순서로 잠그는 경로가 없고, 링크 경로는 고객 행을 바꾸지 않는다.
CREATE FUNCTION app.unclaimed_lock(p_token_hash bytea) RETURNS app.unclaimed_request
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE;
BEGIN
  IF NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN RAISE EXCEPTION 'unclaimed link: public context only'; END IF;
  SELECT * INTO r FROM app.unclaimed_request WHERE token_hash = p_token_hash FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'unclaimed link not usable'; END IF;
  PERFORM app.sigreq_public_ctx(r.tenant_id);
  IF NOT EXISTS (SELECT 1 FROM app.customer c WHERE c.id = r.customer_id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'unclaimed link not usable';
  END IF;
  IF r.status IN ('pending','opened') AND r.expires_at <= clock_timestamp() THEN
    UPDATE app.unclaimed_request SET status = 'expired' WHERE id = r.id;
    r.status := 'expired';
  END IF;
  RETURN r;
END $$;

-- 확인 통과한 열린 링크만 쓰는 함수(키·호출 횟수·제출)의 공통 검사
CREATE FUNCTION app.unclaimed_lock_verified(p_token_hash bytea) RETURNS app.unclaimed_request
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE;
BEGIN
  r := app.unclaimed_lock(p_token_hash);
  IF r.status <> 'opened' OR r.verified_at IS NULL THEN RAISE EXCEPTION 'unclaimed link not verified'; END IF;
  RETURN r;
END $$;

CREATE FUNCTION app.unclaimed_open(p_token_hash bytea)
RETURNS TABLE (status text, customer_name_masked text, expires_at timestamptz, remaining_attempts int, verified boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; v_name text;
BEGIN
  r := app.unclaimed_lock(p_token_hash);
  IF r.status NOT IN ('pending','opened','expired') THEN RAISE EXCEPTION 'unclaimed link not usable'; END IF;
  IF r.status = 'pending' THEN
    UPDATE app.unclaimed_request SET status = 'opened', opened_at = now() WHERE id = r.id;
    r.status := 'opened';
    PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'unclaimed_open', 'unclaimed_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL, '{}');
  END IF;
  SELECT c.name INTO v_name FROM app.customer c WHERE c.id = r.customer_id;
  RETURN QUERY SELECT r.status::text, left(v_name, 1) || repeat('*', greatest(char_length(v_name) - 1, 1)),
    r.expires_at, greatest(r.max_attempts - r.attempts, 0), r.verified_at IS NOT NULL;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 확인: 고객 생년월일과 비교(DB 안). 결과만 돌려준다. 만료는 표시를 커밋하려고 예외 대신 상태로 돌려준다
CREATE FUNCTION app.unclaimed_verify(p_token_hash bytea, p_birth_date date)
RETURNS TABLE (ok boolean, status text, remaining_attempts int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; v_birth date; v_attempts int; v_locked boolean;
BEGIN
  r := app.unclaimed_lock(p_token_hash);
  IF r.status = 'expired' THEN
    RETURN QUERY SELECT false, 'expired'::text, 0;
    PERFORM app.sigreq_public_ctx(NULL);
    RETURN;
  END IF;
  IF r.status <> 'opened' THEN RAISE EXCEPTION 'unclaimed link not usable'; END IF;
  -- 이미 확인한 링크는 시도를 더 세지 않는다(CODEF 조회 중 잘못 넣은 날짜로 확인된 링크가 잠기지 않게)
  IF r.verified_at IS NOT NULL THEN
    RETURN QUERY SELECT true, 'opened'::text, greatest(r.max_attempts - r.attempts, 0);
    PERFORM app.sigreq_public_ctx(NULL);
    RETURN;
  END IF;
  SELECT c.birth_date INTO v_birth FROM app.customer c WHERE c.id = r.customer_id;
  IF v_birth IS NULL THEN RAISE EXCEPTION 'unclaimed link: customer birth date unknown'; END IF;
  IF p_birth_date IS NOT NULL AND p_birth_date = v_birth THEN
    UPDATE app.unclaimed_request SET verified_at = now() WHERE id = r.id;
    PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'unclaimed_verify', 'unclaimed_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL,
                         jsonb_build_object('ok', true));
    RETURN QUERY SELECT true, 'opened'::text, greatest(r.max_attempts - r.attempts, 0);
  ELSE
    v_attempts := r.attempts + 1;
    v_locked := v_attempts >= r.max_attempts;
    UPDATE app.unclaimed_request u SET attempts = v_attempts,
           status = CASE WHEN v_locked THEN 'locked'::app.unclaimed_status ELSE u.status END
     WHERE u.id = r.id;
    PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'unclaimed_verify', 'unclaimed_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL,
                         jsonb_build_object('ok', false, 'locked', v_locked));
    RETURN QUERY SELECT false, CASE WHEN v_locked THEN 'locked' ELSE 'opened' END, greatest(r.max_attempts - v_attempts, 0);
  END IF;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

CREATE FUNCTION app.unclaimed_recipient_keys(p_token_hash bytea)
RETURNS TABLE (tenant_id uuid, generation int, device_key_id uuid, alg text, public_key bytea)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE;
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  RETURN QUERY SELECT r.tenant_id, g.generation, d.id, d.alg, d.public_key
    FROM app.key_generation g JOIN app.device_key d ON d.user_id = g.user_id AND d.generation = g.generation AND d.status = 'active'
   WHERE g.user_id = r.created_by AND g.status = 'active' ORDER BY d.id;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- CODEF 호출 한 번을 센다(API 가 중계 직전에 부른다). 키 = API 이름(+ '_2way'), 상한 1차 3·2way 10
CREATE FUNCTION app.unclaimed_count_call(p_token_hash bytea, p_api text, p_two_way boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; v_key text; v_n int; v_limit int;
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  IF p_api IS NULL OR p_api NOT IN ('medical','insurance','register') OR p_two_way IS NULL THEN
    RAISE EXCEPTION 'unclaimed link: unknown api';
  END IF;
  v_key := p_api || CASE WHEN p_two_way THEN '_2way' ELSE '' END;
  v_n := COALESCE((r.codef_calls ->> v_key)::int, 0);
  v_limit := CASE WHEN p_two_way THEN 10 ELSE 3 END;
  IF v_n >= v_limit THEN RAISE EXCEPTION 'unclaimed link: call limit reached'; END IF;
  UPDATE app.unclaimed_request SET codef_calls = jsonb_set(codef_calls, ARRAY[v_key], to_jsonb(v_n + 1)) WHERE id = r.id;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 제출: p_wraps = [{device_key_id, alg, enc(hex), wrapped_dek(hex)}],
--       p_file = {storage_key, mime, size_bytes, cipher_bytes, sha256_cipher(hex)}
-- DEK·파일 소유자 = 링크 발급자(래핑 대상 검사는 data_key_wrap_check, DEK 검사는 file_dek_owner 트리거가 한다)
CREATE FUNCTION app.unclaimed_submit(p_token_hash bytea, p_data_key_id uuid, p_generation int, p_wraps jsonb, p_file jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; w jsonb; v_file uuid := gen_random_uuid();
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  IF jsonb_typeof(p_wraps) <> 'array' OR jsonb_array_length(p_wraps) < 1 THEN RAISE EXCEPTION 'unclaimed link: no wraps'; END IF;
  INSERT INTO app.data_key (id, tenant_id, owner_user_id, generation, created_by) VALUES (p_data_key_id, r.tenant_id, r.created_by, p_generation, 'customer_link');
  FOR w IN SELECT * FROM jsonb_array_elements(p_wraps) LOOP
    INSERT INTO app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
    VALUES (p_data_key_id, (w->>'device_key_id')::uuid, w->>'alg', decode(w->>'enc', 'hex'), decode(w->>'wrapped_dek', 'hex'));
  END LOOP;
  INSERT INTO app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
  VALUES (v_file, r.tenant_id, r.created_by, 'unclaimed_input', p_file->>'storage_key', p_file->>'mime', (p_file->>'size_bytes')::bigint,
          (p_file->>'cipher_bytes')::bigint, p_data_key_id, decode(p_file->>'sha256_cipher', 'hex'));
  UPDATE app.unclaimed_request SET status = 'submitted', submitted_at = now(), input_file_id = v_file WHERE id = r.id;
  PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'unclaimed_submit', 'unclaimed_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL, '{}');
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 거부(예외)로 끝난 호출은 unclaimed_lock 의 expired 표시도 되돌린다. API 가 거부 뒤 이 함수로 만료만 커밋한다(0041 sigreq_settle 과 같다)
CREATE FUNCTION app.unclaimed_settle(p_token_hash bytea) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE;
BEGIN
  r := app.unclaimed_lock(p_token_hash);
  PERFORM app.sigreq_public_ctx(NULL);
  RETURN r.status::text;
END $$;

REVOKE EXECUTE ON FUNCTION app.unclaimed_request_transition(), app.unclaimed_lock(bytea), app.unclaimed_lock_verified(bytea),
  app.unclaimed_open(bytea), app.unclaimed_verify(bytea, date), app.unclaimed_recipient_keys(bytea),
  app.unclaimed_count_call(bytea, text, boolean), app.unclaimed_submit(bytea, uuid, int, jsonb, jsonb), app.unclaimed_settle(bytea)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.unclaimed_open(bytea), app.unclaimed_verify(bytea, date), app.unclaimed_recipient_keys(bytea),
  app.unclaimed_count_call(bytea, text, boolean), app.unclaimed_submit(bytea, uuid, int, jsonb, jsonb), app.unclaimed_settle(bytea)
  TO bz_app;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
