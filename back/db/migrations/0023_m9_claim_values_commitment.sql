-- M9 청구 민감 템플릿 값 commitment (D-053 T2-1, FN-058, N31 (c)·tasks.md 062 "서명 commitment가 민감 필드 변경 시 불일치로 재서명").
-- claim.values_enc(0007)는 브라우저가 DEK로 암호화한 민감 템플릿 값 묶음이다. 쓰기 검사(assert_dek_owner: 소유자·테넌트·active DEK, 0017 유예 거부)는
-- 0007·0017 그대로다. 이 마이그레이션은 서명과 그 암호문을 묶는다:
--  · 서명 행을 넣을 때 commitment_sha256이 비어 있으면 그 청구의 현재 values_enc의 sha256으로 채운다(값이 없으면 NULL).
--    bz_app은 commitment_sha256 INSERT 권한이 없으므로(0007 열 GRANT) 대면 서명은 항상 DB가 계산한다. 비대면(0015 DEFINER)도 같다.
--  · values_enc가 바뀌면(draft에서만 가능, 0007 내용 잠금) 그 청구의 살아 있는 서명 중 commitment가 새 값의 sha256과 다른 것을
--    무효 표시한다(invalidated_at, 0007 signature_immutable이 bz_owner의 한 번 표시만 허용) → 재서명 필요.
--    draft 복귀(0007 claim_after_status)·파기(0018)가 서명을 무효화하는 기존 규칙과 같은 표시를 쓴다.
-- 서버는 평문을 모른다: commitment는 암호문 바이트의 해시다(평문·DEK와 무관).
-- 왜 마이그레이션인가: bz_app은 values_enc를 읽지 못하고(§4-1 열 GRANT) 서명은 bz_owner만 무효화할 수 있어 API만으로는 계산·무효화를 못 한다.
--  · 동시 실행(검토 M1): 서명 삽입은 청구 행을 FOR SHARE로 읽는다. 진행 중인 values_enc·status UPDATE가 있으면 그 커밋을 기다려
--    최신 값으로 commitment·상태를 판정하고, 서명이 먼저 잠그면 UPDATE가 기다린 뒤 AFTER 트리거가 그 서명을 본다
--    (FOR KEY SHARE만 잡는 FK 검사·잠금 없는 스냅샷 읽기로는 옛 암호문에 묶인 서명이 살아남을 수 있었다)
--  · 감사(검토 M2·L3): 민감 값 변경으로 서명이 무효가 되거나, 청구 소유자가 아닌 사용자(대리 작성 assistant)가 민감 값을
--    넣거나 바꾸거나 지우면 audit claim_sensitive_change 1행(meta: reason·op·invalidated·delegate, 개인정보·암호문 없음)
--  · 청구 응답 메타(검토 L1): has_sensitive_values(생성 열, values_enc IS NOT NULL). bz_app이 읽는 불리언이라 암호문 정보가 없다
--    (기존 청구에 민감 값을 처음 넣을 때 열기(복호화) 없이 입력하게 하는 데 쓴다)
--  · values_enc를 BEFORE 트리거가 바꾸게 되면 AFTER UPDATE OF values_enc(SET 목록 기준)가 놓친다 — 그런 트리거를 두지 않는다(검토 Info-5)

INSERT INTO audit.action_code (code) VALUES ('claim_sensitive_change');

ALTER TABLE app.claim ADD COLUMN has_sensitive_values boolean GENERATED ALWAYS AS (values_enc IS NOT NULL) STORED;
GRANT SELECT (has_sensitive_values) ON app.claim TO bz_app, bz_jobs;

CREATE OR REPLACE FUNCTION app.signature_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE s app.claim_status; o uuid; v bytea;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT status, owner_user_id, values_enc INTO s, o, v FROM app.claim WHERE id = NEW.claim_id FOR SHARE;
    IF s NOT IN ('draft','awaiting_signature') THEN RAISE EXCEPTION 'claim % is % (cannot sign)', NEW.claim_id, s; END IF;
    IF NOT EXISTS (SELECT 1 FROM app.file_object f WHERE f.id = NEW.image_file_id AND f.owner_user_id = o AND f.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'signature image % is not a live file of the claim owner', NEW.image_file_id;
    END IF;
    IF NEW.stroke_enc IS NOT NULL THEN
      PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.stroke_enc), NEW.tenant_id, o, 'signature.stroke_enc');
    END IF;
    IF NEW.invalidated_at IS NOT NULL THEN RAISE EXCEPTION 'signature cannot be inserted invalidated'; END IF;
    IF NEW.commitment_sha256 IS NULL THEN NEW.commitment_sha256 := sha256(v); END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'signature is immutable';
END $$;

-- values_enc가 바뀐 뒤(DEFINER): commitment가 맞지 않는 살아 있는 서명 무효 표시 + 감사(무효 건수가 있거나 대리 변경일 때)
CREATE FUNCTION app.claim_after_values_enc() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE n int; v_actor uuid := app.current_user_id(); v_delegate boolean;
BEGIN
  UPDATE app.signature SET invalidated_at = now()
   WHERE claim_id = NEW.id AND invalidated_at IS NULL AND commitment_sha256 IS DISTINCT FROM sha256(NEW.values_enc);
  GET DIAGNOSTICS n = ROW_COUNT;
  v_delegate := v_actor IS NOT NULL AND v_actor <> NEW.owner_user_id;
  IF n > 0 OR v_delegate THEN
    PERFORM audit.append(NEW.tenant_id, CASE WHEN v_actor IS NULL THEN 'system' ELSE 'user' END, v_actor,
      'claim_sensitive_change', 'claim', NEW.id, 'values_enc', NULL, NULL, NULL, NULL, NULL,
      jsonb_build_object('reason', 'values_enc_changed',
                         'op', CASE WHEN NEW.values_enc IS NULL THEN 'clear' WHEN OLD.values_enc IS NULL THEN 'set' ELSE 'replace' END,
                         'invalidated', n, 'delegate', v_delegate));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER claim_after_values_enc AFTER UPDATE OF values_enc ON app.claim
  FOR EACH ROW WHEN (NEW.values_enc IS DISTINCT FROM OLD.values_enc) EXECUTE FUNCTION app.claim_after_values_enc();

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

-- ───────── 소유자 = bz_owner (0017·0020·0021과 같은 블록) ─────────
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
