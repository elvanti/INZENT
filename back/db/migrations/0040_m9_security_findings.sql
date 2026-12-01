-- CodeRabbit 전체 점검(2026-12-01)의 DB 보안 지적 수정.
--  ① 보조자 배정 부활(CWE-863): assistant 가 다른 역할이 되거나 활동을 멈추면(정지·이탈) 그 사람의 배정을 회수한다.
--     owner_visible·owner_writable 은 "지금 역할이 assistant + 회수 안 된 배정"만 본다. 역할 변경이 배정을 건드리지 않아
--     다시 assistant 가 되면 예전 담당 설계사의 고객·청구·파일 접근이 새 배정 없이 돌아왔다. 남아 있는 그런 배정도 지금 회수한다.
--  ② 동의 근거 서명의 고객·문서 결합(CWE-863): 서명이 이 동의 문서를 담고(consent_document_ids), 서명한 당사자가 이 고객일 때만
--     근거로 받는다. 0013 은 "같은 담당자의 청구 서명"만 봐서 담당자의 다른 고객 서명으로 동의를 기록할 수 있었다.
--     당사자 = 청구 당사자 행(role = 서명 party_role)의 customer_id, same_as_role 이면 가리키는 행의 고객. 피보험자 행이 없을 때만 청구의 insured_customer_id.
--  ③ 민감 값(values_enc)만 바뀐 draft 청구도 열린 서명 링크를 회수한다(0024 claim_after_content 와 같은 규칙, 방어적 — 지금 앱 경로로는
--     draft 에 열린 링크가 남지 않는다: 링크 발급은 같은 트랜잭션에서 awaiting_signature 로 바꾸고, draft 복귀는 0008 이 회수한다).
--  ④ 서명 링크 만료 판정은 행 잠금을 얻은 뒤의 실제 시각(clock_timestamp)으로(CWE-613). now() 는 트랜잭션 시작 시각이라
--     만료 직전에 시작해 잠금을 기다린 요청이 만료 뒤에도 통과했다.
-- 0000–0039 는 고치지 않는다.

-- ───────── ① 보조자 배정 회수 ─────────
-- 잠금 순서를 앱(배정 API: membership FOR SHARE → assistant_assignment 쓰기)과 같게 처음에 한 번에 잡는다. 트리거 생성·RLS 변경이
-- 도중에 잠금을 올리면 배포 중 동시 요청과 교착이 나 마이그레이션이 실패할 수 있다
LOCK TABLE app.membership, app.assistant_assignment IN ACCESS EXCLUSIVE MODE;
CREATE FUNCTION app.membership_revoke_assignments() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_prev text := current_setting('app.tenant_id', true);
BEGIN
  -- FORCE RLS(tenant_isolation)는 소유자에게도 걸린다. 컨텍스트 없이(운영 작업 등) 바뀌어도 회수되도록 이 행의 테넌트로 잠시 건다
  PERFORM set_config('app.tenant_id', NEW.tenant_id::text, true);
  UPDATE app.assistant_assignment SET revoked_at = now()
   WHERE tenant_id = NEW.tenant_id AND assistant_user_id = NEW.user_id AND revoked_at IS NULL;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev, ''), true);
  RETURN NULL;
END $$;
CREATE TRIGGER membership_revoke_assignments AFTER UPDATE OF role, status ON app.membership
  FOR EACH ROW WHEN (OLD.role = 'assistant' AND OLD.status = 'active' AND (NEW.role <> 'assistant' OR NEW.status <> 'active'))
  EXECUTE FUNCTION app.membership_revoke_assignments();

-- 이미 남아 있는 배정: 보조자가 지금 active assistant 가 아니면 회수. 테넌트 컨텍스트 없이 소유자로 정리하므로 읽는 두 테이블
-- 모두 FORCE RLS 를 잠시 푼다 — membership 이 FORCE 인 채면 소유자에게 구성원이 0행으로 보여 모든 배정이 회수된다(PR #12 리뷰).
ALTER TABLE app.assistant_assignment NO FORCE ROW LEVEL SECURITY;
ALTER TABLE app.membership NO FORCE ROW LEVEL SECURITY;
UPDATE app.assistant_assignment a SET revoked_at = now()
 WHERE a.revoked_at IS NULL AND NOT EXISTS (
   SELECT 1 FROM app.membership m WHERE m.tenant_id = a.tenant_id AND m.user_id = a.assistant_user_id
      AND m.role = 'assistant' AND m.status = 'active');
ALTER TABLE app.membership FORCE ROW LEVEL SECURITY;
ALTER TABLE app.assistant_assignment FORCE ROW LEVEL SECURITY;

-- ───────── ② 동의 근거 서명 = 이 고객·이 문서 ─────────
CREATE OR REPLACE FUNCTION app.consent_record_evidence_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_owner uuid;
BEGIN
  SELECT owner_user_id INTO v_owner FROM app.customer WHERE id = NEW.customer_id;
  IF NEW.signature_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.signature s JOIN app.claim c ON c.id = s.claim_id
        WHERE s.id = NEW.signature_id AND s.invalidated_at IS NULL AND c.owner_user_id = v_owner
          AND NEW.consent_document_id = ANY (s.consent_document_ids)
          AND (EXISTS (SELECT 1 FROM app.claim_party p
                         LEFT JOIN app.claim_party q ON q.claim_id = p.claim_id AND q.role = p.same_as_role
                        WHERE p.claim_id = c.id AND p.role = s.party_role
                          AND COALESCE(p.customer_id, q.customer_id) = NEW.customer_id)
            -- 피보험자 당사자 행이 아예 없을 때만 청구의 insured_customer_id 로 판정(행이 있으면 그 행의 고객만 — 둘이 다른 고객일 수 있다)
            OR (s.party_role = 'insured' AND c.insured_customer_id = NEW.customer_id
                AND NOT EXISTS (SELECT 1 FROM app.claim_party p WHERE p.claim_id = c.id AND p.role = 'insured')))) THEN
    RAISE EXCEPTION 'consent_record: signature is not a live signature of this customer for this consent document';
  END IF;
  IF NEW.evidence_file_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.file_object f WHERE f.id = NEW.evidence_file_id AND f.purpose = 'consent_evidence'
          AND f.deleted_at IS NULL AND f.owner_user_id = v_owner) THEN
    RAISE EXCEPTION 'consent_record: evidence file is not a live consent_evidence file of the customer owner';
  END IF;
  RETURN NEW;
END $$;

-- ───────── ③ values_enc 만 바뀐 draft 도 열린 서명 링크 회수 ─────────
CREATE OR REPLACE FUNCTION app.claim_after_values_enc() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE n int; m int := 0; v_actor uuid := app.current_user_id(); v_delegate boolean;
BEGIN
  UPDATE app.signature SET invalidated_at = now()
   WHERE claim_id = NEW.id AND invalidated_at IS NULL AND commitment_sha256 IS DISTINCT FROM sha256(NEW.values_enc);
  GET DIAGNOSTICS n = ROW_COUNT;
  IF NEW.status = 'draft' THEN
    UPDATE app.signature_request SET status = 'revoked' WHERE claim_id = NEW.id AND status IN ('pending','opened');
    GET DIAGNOSTICS m = ROW_COUNT;
  END IF;
  v_delegate := v_actor IS NOT NULL AND v_actor <> NEW.owner_user_id;
  IF n > 0 OR m > 0 OR v_delegate THEN
    PERFORM audit.append(NEW.tenant_id, CASE WHEN v_actor IS NULL THEN 'system' ELSE 'user' END, v_actor,
      'claim_sensitive_change', 'claim', NEW.id, 'values_enc', NULL, NULL, NULL, NULL, NULL,
      jsonb_build_object('reason', 'values_enc_changed',
                         'op', CASE WHEN NEW.values_enc IS NULL THEN 'clear' WHEN OLD.values_enc IS NULL THEN 'set' ELSE 'replace' END,
                         'invalidated', n, 'revoked', m, 'delegate', v_delegate));
  END IF;
  RETURN NULL;
END $$;

-- ───────── ④ 서명 링크 만료는 잠금 뒤 실제 시각으로 ─────────
CREATE OR REPLACE FUNCTION app.sigreq_lock(p_token_hash bytea) RETURNS app.signature_request
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE;
BEGIN
  IF NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN RAISE EXCEPTION 'signing link: public context only'; END IF;
  SELECT * INTO r FROM app.signature_request WHERE token_hash = p_token_hash FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'signing link not usable'; END IF;
  PERFORM app.sigreq_public_ctx(r.tenant_id);
  IF r.status IN ('pending','opened') AND r.expires_at <= clock_timestamp() THEN
    UPDATE app.signature_request SET status = 'expired' WHERE id = r.id;
    r.status := 'expired';
  END IF;
  RETURN r;
END $$;

-- ───────── ⑤ 로그인 조회가 계정 표식(updated_at)도 같은 행에서 ─────────
-- API 가 MFA 대기 토큰에 넣는 표식을 비밀번호 해시와 같은 행에서 읽는다(따로 읽으면 그 사이 재설정이 끼어 재설정 뒤 표식이 들어간다)
DROP FUNCTION app.auth_login_lookup(citext);
CREATE FUNCTION app.auth_login_lookup(p_email citext)
RETURNS TABLE (user_id uuid, password_hash text, totp_enabled boolean, email_approval_locked boolean, account_stamp text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM app.auth_assert_no_context();
  RETURN QUERY SELECT u.id, u.password_hash, app.auth_totp_enabled(u.id), u.email_approval_locked, u.updated_at::text FROM app.app_user u
   WHERE lower(u.email::text) = lower(p_email::text) AND u.status = 'active' AND u.deleted_at IS NULL AND u.password_hash IS NOT NULL;
END $$;

-- 새 함수: 소유자 bz_owner, PUBLIC 실행 회수(트리거 함수는 실행 권한 없이 발화한다)
ALTER FUNCTION app.membership_revoke_assignments() OWNER TO bz_owner;
ALTER FUNCTION app.auth_login_lookup(citext) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.membership_revoke_assignments(), app.auth_login_lookup(citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_login_lookup(citext) TO bz_app;
