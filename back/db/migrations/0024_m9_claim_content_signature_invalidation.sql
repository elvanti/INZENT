-- M9 서명 후 draft 청구 내용 변경 → 서명 무효 (D-053 ⑥, D-054, 검토 review/D053-T2-1_review.md ⑥·M2·Info-3).
-- 서명은 "서명할 때 보여 준 내용"에 대한 동의 증거다. 0023은 민감 값(values_enc)만 commitment로 묶었다. 이 마이그레이션은
-- 비민감 내용과 당사자·대상·첨부까지 넓힌다. draft에서 서명 대상 내용이 실제로 바뀌면(IS DISTINCT FROM) 그 청구의 살아 있는 서명을
-- 무효 표시하고(invalidated_at, 0007 signature_immutable이 bz_owner의 한 번 표시만 허용) 미완료 서명 요청(pending·opened)을 회수한다 → 재서명.
-- 서명 대상 내용(0007 내용 잠금 "서명·문서가 덮는 내용"과 같은 목록):
--  · app.claim: line, template_id, sign_mode, insured_customer_id, insured_name, accident_type, accident_date, values,
--    payment_type, bank_code, account_enc, notice_recipient (+ values_enc는 0023 경로, 아래 "0023과의 관계")
--    제외: memo(내부 메모, 0007 잠금 밖), commitment_hash(링크 발급 메타), status·deleted_at·paid_*·version·updated_at 등 상태·관리 열
--  · app.claim_party: 행 추가·삭제, 그리고 created_at·updated_at 밖의 모든 열 변경(이름·주민번호 앞자리·암호문·연락처·주소 등)
--  · app.claim_target: 행 추가·삭제, 그리고 status·created_at·updated_at 밖의 모든 열 변경(보험사·순번·양식·팩스번호 스냅숏·단체 여부)
--  · app.claim_attachment: 행 추가·삭제, 그리고 created_at 밖의 모든 열 변경(순서·종류·파일 참조·이미지 모드·장수·삭제 표시 deleted_at).
--    0007이 첨부를 "서명·문서가 덮는 내용"으로 잠그므로 같은 규칙을 적용한다(D-054 보완, 검토 review/D053-6_review.md M1 (a))
--  · 자식 행(당사자·대상·첨부)의 claim_id는 바꿀 수 없다(트리거가 P0001로 거부, 검토 L3). 무효화가 NEW.claim_id 한쪽만 보므로
--    "서명된 청구에서 행을 빼내기"를 열 GRANT(0007: bz_app에 claim_id UPDATE 없음)에만 기대지 않게 한다
-- 상태 조건: 청구가 draft → draft인 변경만. 내용 잠금(0007 claim_before_update·assert_claim_draft)은 그대로라 submitted 이후에는
--  여전히 거부된다. draft 복귀와 같은 UPDATE에서 바뀐 내용은 0007·0008 claim_after_status가 이미 전부 무효화·회수한다(이중 처리 없음).
-- 0023과의 관계:
--  · values_enc만 바뀌면 이 트리거의 WHEN이 거짓 → 0023 claim_after_values_enc만 돈다(commitment 비교·claim_sensitive_change 감사)
--  · values_enc와 다른 내용이 한 UPDATE에서 같이 바뀌면 AFTER 트리거 이름순(claim_after_content < claim_after_values_enc)으로
--    이 트리거가 먼저 살아 있는 서명을 모두 무효화하고 감사(fields에 values_enc 포함) 1행을 남긴다. 0023은 무효 건수 0을 보고
--    대리 작성(delegate)일 때만 자기 감사를 남긴다(0023 M2·L3의 별도 사실) → 한 서명이 두 번 무효화되거나 같은 무효화가 두 번 기록되지 않는다
-- 감사: 무효화나 회수가 1건 이상일 때만 audit claim_content_change 1행(entity = claim). meta = {reason, source, op, fields(열 이름),
--  invalidated, revoked}. 값·평문·암호문·당사자 이름 등 개인정보는 넣지 않는다. 서명·요청이 없는 draft 편집은 기록하지 않는다(소음 방지)
-- 동시 실행(0023 검토 M1과 같은 규칙): 무효화 전에 청구 행을 FOR NO KEY UPDATE로 잠근다. 서명 삽입(signature_guard)은 청구 행을
--  FOR SHARE로 읽으므로, 진행 중인 서명 삽입이 있으면 커밋을 기다린 뒤 그 서명까지 무효화하고, 이쪽이 먼저 잠그면 서명이 기다린다.
--  잠금 순서는 청구 행이 먼저다: 첨부 API(추가·순서·삭제)는 핸들러 첫머리에서 청구 행을 FOR NO KEY UPDATE로 잡은 뒤 첨부 행을 바꾼다
--  (트리거의 재잠금은 같은 트랜잭션이라 대기 없음). 당사자 쓰기 API가 생기면 같은 요건을 따른다(검토 L1, 후속)
-- RLS: 호출자의 쓰기는 기존 RESTRICTIVE(owner_scope_*·via_claim_*: owner_writable)를 그대로 통과해야 하고, 이 트리거는 그 뒤에만 돈다.
--  무효화·회수·잠금은 이미 있는 bz_owner 정책(0007 internal_invalidate·internal_revoke·internal_read, 0015 internal_customer_link)으로 한다
--  — 새 정책·GRANT 없음. 파기 잡(0018)은 서명 무효화·링크 회수를 먼저 하므로 그 뒤 민감 열 NULL 변경에서는 0건이라 기록하지 않는다.

INSERT INTO audit.action_code (code, description)
VALUES ('claim_content_change', '서명 후 draft 청구 내용(비민감·당사자·대상·첨부) 변경으로 서명 무효·서명 요청 회수(D-054)');

-- 무효화·회수·감사(DEFINER, 트리거 전용 — 앱 역할에 EXECUTE 없음)
CREATE FUNCTION app.claim_content_invalidate(p_claim uuid, p_source text, p_op text, p_fields text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE c record; n int; m int; v_actor uuid := app.current_user_id();
BEGIN
  SELECT id, tenant_id, status INTO c FROM app.claim WHERE id = p_claim FOR NO KEY UPDATE;
  IF c.id IS NULL OR c.status <> 'draft' THEN RETURN; END IF;
  UPDATE app.signature SET invalidated_at = now() WHERE claim_id = p_claim AND invalidated_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE app.signature_request SET status = 'revoked' WHERE claim_id = p_claim AND status IN ('pending','opened');
  GET DIAGNOSTICS m = ROW_COUNT;
  IF n > 0 OR m > 0 THEN
    PERFORM audit.append(c.tenant_id, CASE WHEN v_actor IS NULL THEN 'system' ELSE 'user' END, v_actor,
      'claim_content_change', 'claim', p_claim, NULL, NULL, NULL, NULL, NULL, NULL,
      jsonb_build_object('reason', 'content_changed', 'source', p_source, 'op', p_op,
                         'fields', to_jsonb(COALESCE(p_fields, '{}')), 'invalidated', n, 'revoked', m));
  END IF;
END $$;

-- app.claim: draft → draft UPDATE에서 서명 대상 열이 바뀌면(WHEN, values_enc 단독 변경은 0023 몫)
CREATE FUNCTION app.claim_after_content() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM app.claim_content_invalidate(NEW.id, 'claim', 'update', array_remove(ARRAY[
    CASE WHEN NEW.line IS DISTINCT FROM OLD.line THEN 'line' END,
    CASE WHEN NEW.template_id IS DISTINCT FROM OLD.template_id THEN 'template_id' END,
    CASE WHEN NEW.sign_mode IS DISTINCT FROM OLD.sign_mode THEN 'sign_mode' END,
    CASE WHEN NEW.insured_customer_id IS DISTINCT FROM OLD.insured_customer_id THEN 'insured_customer_id' END,
    CASE WHEN NEW.insured_name IS DISTINCT FROM OLD.insured_name THEN 'insured_name' END,
    CASE WHEN NEW.accident_type IS DISTINCT FROM OLD.accident_type THEN 'accident_type' END,
    CASE WHEN NEW.accident_date IS DISTINCT FROM OLD.accident_date THEN 'accident_date' END,
    CASE WHEN NEW.values IS DISTINCT FROM OLD.values THEN 'values' END,
    CASE WHEN NEW.values_enc IS DISTINCT FROM OLD.values_enc THEN 'values_enc' END,
    CASE WHEN NEW.payment_type IS DISTINCT FROM OLD.payment_type THEN 'payment_type' END,
    CASE WHEN NEW.bank_code IS DISTINCT FROM OLD.bank_code THEN 'bank_code' END,
    CASE WHEN NEW.account_enc IS DISTINCT FROM OLD.account_enc THEN 'account_enc' END,
    CASE WHEN NEW.notice_recipient IS DISTINCT FROM OLD.notice_recipient THEN 'notice_recipient' END], NULL));
  RETURN NULL;
END $$;
CREATE TRIGGER claim_after_content AFTER UPDATE ON app.claim
  FOR EACH ROW WHEN (OLD.status = 'draft' AND NEW.status = 'draft' AND (
       NEW.line IS DISTINCT FROM OLD.line OR NEW.template_id IS DISTINCT FROM OLD.template_id
    OR NEW.sign_mode IS DISTINCT FROM OLD.sign_mode OR NEW.insured_customer_id IS DISTINCT FROM OLD.insured_customer_id
    OR NEW.insured_name IS DISTINCT FROM OLD.insured_name OR NEW.accident_type IS DISTINCT FROM OLD.accident_type
    OR NEW.accident_date IS DISTINCT FROM OLD.accident_date OR NEW.values IS DISTINCT FROM OLD.values
    OR NEW.payment_type IS DISTINCT FROM OLD.payment_type OR NEW.bank_code IS DISTINCT FROM OLD.bank_code
    OR NEW.account_enc IS DISTINCT FROM OLD.account_enc OR NEW.notice_recipient IS DISTINCT FROM OLD.notice_recipient))
  EXECUTE FUNCTION app.claim_after_content();

-- app.claim_party·app.claim_target·app.claim_attachment: 행 추가·삭제, 또는 내용 열 변경(같은 값이면 아무것도 하지 않는다).
-- 내용 열 = 행의 모든 열 − TG_ARGV(내용이 아닌 열). 새 열이 생기면 기본으로 서명 대상이 된다.
-- 자식 행 내용 변경은 0007·0020 가드가 draft에서만 허용한다(status만 바뀌는 대상 행은 여기서 걸러진다). claim_id 변경은 거부한다.
CREATE FUNCTION app.claim_child_after_content() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE o jsonb; n jsonb; f text[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.claim_id IS DISTINCT FROM OLD.claim_id THEN
      RAISE EXCEPTION '%: claim_id is immutable', TG_TABLE_NAME;
    END IF;
    o := to_jsonb(OLD) - TG_ARGV; n := to_jsonb(NEW) - TG_ARGV;
    SELECT COALESCE(array_agg(k ORDER BY k), '{}') INTO f FROM jsonb_object_keys(n) k WHERE n -> k IS DISTINCT FROM o -> k;
    IF cardinality(f) = 0 THEN RETURN NULL; END IF;
    PERFORM app.claim_content_invalidate(NEW.claim_id, TG_TABLE_NAME, 'update', f);
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM app.claim_content_invalidate(NEW.claim_id, TG_TABLE_NAME, 'insert', '{}');
  ELSE
    PERFORM app.claim_content_invalidate(OLD.claim_id, TG_TABLE_NAME, 'delete', '{}');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER claim_party_after_content AFTER INSERT OR UPDATE OR DELETE ON app.claim_party
  FOR EACH ROW EXECUTE FUNCTION app.claim_child_after_content('created_at', 'updated_at');
CREATE TRIGGER claim_target_after_content AFTER INSERT OR UPDATE OR DELETE ON app.claim_target
  FOR EACH ROW EXECUTE FUNCTION app.claim_child_after_content('status', 'created_at', 'updated_at');
CREATE TRIGGER claim_attachment_after_content AFTER INSERT OR UPDATE OR DELETE ON app.claim_attachment
  FOR EACH ROW EXECUTE FUNCTION app.claim_child_after_content('created_at');

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

-- ───────── 소유자 = bz_owner (0017·0020·0021·0023과 같은 블록) ─────────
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
