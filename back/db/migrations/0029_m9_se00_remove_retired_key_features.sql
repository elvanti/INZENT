-- SE-00 제거 1차 (D-060, schema v1.3 §11-3 "1차"): 서버 측 암호화 전환으로 폐지된 기능의 DB 객체를 지운다.
--  · 키 분실(0017 key_loss_token·key_loss_* 함수, 0018 판 포함)
--  · 키 파기(0018 key_shred_* 함수, internal_key_shred* RLS 정책 9개, file_unpurged_dek 인덱스, 0018판 signature_immutable의 파기 예외)
--  · 재입력 표시(0003·0017 sensitive_reentry와 sensitive_reentry_check, 0028 file_slot_live·dek_unrecoverable)
--  · D-055 건너뛰기·D053-M3a 증인(0025·0026 data_key_unrecoverable, device_enroll_skip_unrecoverable·report_unopenable·witness_items·witness_rewrap)
--  · 0025판 device_enroll_progress·missing·activate는 표식을 참조하므로 0017판 정의로 되돌린다(2차 SE-20에서 enrollment 전체 제거 전까지 동작 유지)
-- 감사 코드(key_loss_*·key_shred·device_rewrap_skip·device_witness_rewrap)는 이력 보존(체인 검증)이라 지우지 않는다.
-- 0000–0028은 수정하지 않는다. 기기 래핑·세대·enrollment(2차, 0035)와 첫 기기 등록(0018판 device_first_setup)은 건드리지 않는다.

-- ───────── 사전 검사 ─────────
-- 분실 선언 유예·파기 중인 세대가 있으면 이 마이그레이션이 처리 경로(key_loss_*·key_shred_*)를 지워 세대가 영구히 갇힌다. 적용을 멈춘다.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.key_generation WHERE status IN ('loss_pending', 'shredding')) THEN
    RAISE EXCEPTION '0029: key_generation에 loss_pending·shredding 행이 있어 적용할 수 없다. 먼저 해당 세대를 취소(active)하거나 파기를 끝낸 뒤 다시 적용한다(런북: plan/schema.md §11-3, code/TASK-SE-00.md)';
  END IF;
END $$;

-- ───────── 함수 ─────────
DROP FUNCTION app.key_loss_request(bytea);
DROP FUNCTION app.key_loss_declare(bytea, bytea);
DROP FUNCTION app.key_loss_cancel();
DROP FUNCTION app.key_loss_cancel_by_token(bytea);
DROP FUNCTION app.key_loss_cancel_for(uuid);
DROP FUNCTION app.key_shred_due(int);
DROP FUNCTION app.key_shred_begin(uuid, int);
DROP FUNCTION app.key_shred_batch(uuid, int, int);
DROP FUNCTION app.key_shred_finish(uuid, int);
DROP FUNCTION app.key_shred_objects(int);
DROP FUNCTION app.key_shred_object_purged(uuid);
DROP FUNCTION app.file_slot_live(uuid);
DROP FUNCTION app.dek_unrecoverable(uuid);
DROP FUNCTION app.device_enroll_skip_unrecoverable(uuid, uuid, uuid);
DROP FUNCTION app.device_enroll_report_unopenable(uuid, uuid, uuid);
DROP FUNCTION app.device_enroll_witness_items(uuid);
DROP FUNCTION app.device_enroll_witness_rewrap(uuid, uuid, bytea, uuid, text, bytea, bytea);

-- ───────── RLS 정책·인덱스 ─────────
DROP POLICY internal_key_shred ON app.data_key;
DROP POLICY internal_key_shred ON app.customer;
DROP POLICY internal_key_shred_read ON app.customer_bank_account;
DROP POLICY internal_key_shred ON app.customer_bank_account;
DROP POLICY internal_key_shred_read ON app.claim_party;
DROP POLICY internal_key_shred ON app.claim_party;
DROP POLICY internal_key_shred ON app.file_object;
DROP INDEX app.file_unpurged_dek;

-- ───────── 표 (정책 2개·트리거·인덱스·GRANT는 표와 함께 사라진다) ─────────
DROP TABLE app.sensitive_reentry;   -- internal_key_shred_read·internal_key_shred 정책 2개 포함(총 9개)
DROP FUNCTION app.sensitive_reentry_check();
DROP TABLE app.data_key_unrecoverable;
DROP TABLE app.key_loss_token;

-- ───────── 되돌림(CREATE OR REPLACE) ─────────
-- 서명 불변: 0007 원래 판(파기 예외 분기 제거)
CREATE OR REPLACE FUNCTION app.signature_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- 허용: 청구 무효화 트리거(bz_owner)가 invalidated_at 을 한 번 채우는 것. 파기 잡의 DELETE는 TASK-084에서 정한다.
  IF TG_OP = 'UPDATE' AND current_user = 'bz_owner' AND OLD.invalidated_at IS NULL AND NEW.invalidated_at IS NOT NULL
     AND (to_jsonb(NEW) - 'invalidated_at') = (to_jsonb(OLD) - 'invalidated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'signature is immutable';
END $$;

-- 기기 등록 진행·누락·활성화: 0017판(표식 참조 없음)
CREATE OR REPLACE FUNCTION app.device_enroll_progress(p_enrollment uuid)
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
CREATE OR REPLACE FUNCTION app.device_enroll_missing(p_enrollment uuid, p_after uuid, p_limit int)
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
CREATE OR REPLACE FUNCTION app.device_enroll_activate(p_enrollment uuid) RETURNS uuid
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

