-- M9 device enroll skip-unrecoverable (D-053 T1-4 M3, D-055): 승인 기기가 열 수 없는 DEK(N1) 처리 정책.
-- 열 수 없는 DEK는 배정 assistant·버그뿐 아니라 서명 링크 고객도 만들 수 있다(0015 sigreq_submit은 고객 브라우저가 준 래핑본을 검증 없이 넣는다).
-- 그 DEK가 세대의 active DEK로 남으면 0017 활성화 누락 검사가 0이 될 수 없어 그 planner의 기기 추가가 영구히 막힌다.
-- 정책: 승인 기기가 "이 DEK는 내가 열 수 없다"고 소지 증명(c, API가 대조)과 함께 알리면, 새 기기에 대해 '복구 불가' 표식을 남기고
-- 그 DEK로 암호화된 필드를 재입력 대상(sensitive_reentry)으로 만든 뒤 활성화를 허용한다. 래핑본은 만들지 않는다.
-- DB가 강제하는 것:
--  · 표식은 별도 표(app.data_key_unrecoverable)에만 둔다. data_key_wrap에 가짜 래핑본을 넣지 않으므로 정상 래핑본과 섞일 수 없고
--    own_device_wrap(열람)·data_key_check_wrapped(새 DEK 커밋 검사)는 그대로다
--    kind(모두 그 등록 안에서만 유효, PK에 enrollment_id 포함 — 검토 L2): approver_unopenable = 승인 기기가 자기 래핑본을 열 수 없다고 알림,
--    witness_unopenable = 같은 등록에서 다른 active 기기가 자기 래핑본을 열 수 없다고 알림(각자 소지 증명 동반),
--    enroll_skipped = 그 등록에서 건너뛰어 새 기기에 래핑본이 없음
--  · 함수(device_enroll_skip_unrecoverable)는 본인 컨텍스트, 재래핑 중인 본인 등록, 인자 승인 기기 = 등록의 승인 기기(API가 세션 dev를 넘기고
--    c를 대조한 뒤에만 부른다 — confirm과 같은 구조), 승인 기기 active, 세대 active(분실 유예·파기 중에는 0017 등록 취소로 이미 막힌다),
--    대상 DEK = 본인 현재 세대 active DEK, 새 기기 래핑본이 아직 없을 때만
--  · 다른 active 기기(승인 기기·새 기기 제외)에 래핑본이 있고 그 기기가 **이 등록에서** 열 수 없다고 알리지 않았으면 건너뛰지 않는다
--    (outcome other_device). 이때 승인 기기의 알림(approver_unopenable)은 남긴다 — 다른 기기가 확인할 목록이 된다.
--    모든 기기가 쓰레기 래핑본을 가진 경우(A·C 교착)는 같은 등록 안에서 C가 증인 함수(device_enroll_report_unopenable)로 알린 뒤
--    A가 다시 건너뛰면 풀린다. 다른 등록에서는 지난 알림이 효력이 없어 안전망이 다시 적용된다(검토 L2)
--  · 활성화 누락 검사·진행·누락 목록(0017 교체)은 새 기기에 그 등록의 enroll_skipped 표식이 있는 DEK만 누락에서 뺀다(kind·enrollment_id로 거름, 검토 I1)
--  · 재입력 표시(검토 L1): 청구가 아닌 엔티티(고객 주민번호·진료 메모, 계좌, 고객 서류 파일)는 0018 파기 배치와 같은 대상 규칙,
--    청구 쪽(청구 민감 값·계좌, 당사자, 청구 첨부 파일)은 draft 청구만. 진행 중 비-draft 청구(awaiting_signature·signed·document_ready)는
--    표시하지 않고 보류 건수(deferred)로만 돌려주고 감사에 남긴다 — 서명 무효·draft 복귀는 0024 후속 L2와 함께 다룬다.
--    값은 바꾸지 않는다(파기가 아님)
--  · 재입력 표시(0018 sensitive_reentry_check 교체): 세대가 파기 중이거나, 그 DEK에 enroll_skipped 표식이 있을 때만
--  · 감사 device_rewrap_skip(플랫폼 체인, 본인 행위자): meta는 id·수치·결과 코드만. 알림·표식이 새로 생긴 호출만 기록한다(재시도 멱등, 검토 L3)
-- 상한 3대(0017 트리거)·분실 유예(0017·0018)는 바꾸지 않는다: 이 함수는 기기 상태를 바꾸지 않고, 세대 active일 때만 돈다.
-- RLS: 새 표는 ENABLE+FORCE, 앱 역할은 본인 표식 읽기만. 쓰기는 이 함수(bz_owner)뿐. 재입력 표시의 owner_visible/owner_writable
-- RESTRICTIVE 정책은 그대로 두고, 함수는 호출자 본인 소유 DEK의 필드에만 표시한다(소유자 본인의 쓰기 범위와 같다).

INSERT INTO audit.action_code (code, description)
VALUES ('device_rewrap_skip', '기기 등록 재래핑에서 승인 기기가 열 수 없는 DEK를 복구 불가로 표식하고 재입력 대상으로 지정(D-055)');

-- ───────── 표식 ─────────
CREATE TABLE app.data_key_unrecoverable (
  data_key_id   uuid NOT NULL REFERENCES app.data_key(id),
  device_key_id uuid NOT NULL REFERENCES app.device_key(id),
  owner_user_id uuid NOT NULL REFERENCES app.app_user(id),
  kind          text NOT NULL CHECK (kind IN ('approver_unopenable','witness_unopenable','enroll_skipped')),
  enrollment_id uuid NOT NULL REFERENCES app.device_enrollment(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (data_key_id, device_key_id, enrollment_id)
);
CREATE INDEX dku_device ON app.data_key_unrecoverable(device_key_id);

ALTER TABLE app.data_key_unrecoverable ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.data_key_unrecoverable FORCE ROW LEVEL SECURITY;
CREATE POLICY self_read ON app.data_key_unrecoverable FOR SELECT TO bz_app USING (owner_user_id = app.current_user_id());
CREATE POLICY internal_skip ON app.data_key_unrecoverable TO bz_owner USING (true) WITH CHECK (true);
GRANT SELECT ON app.data_key_unrecoverable TO bz_app;

-- ───────── 교체(CREATE OR REPLACE) ─────────
-- 재입력 표시(0018 판 + 등록 건너뛰기): 잃은 DEK와 테넌트·소유자·세대가 맞고, 그 세대가 파기 중이거나 그 DEK에 enroll_skipped 표식이 있을 때만
CREATE OR REPLACE FUNCTION app.sensitive_reentry_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = NEW.lost_data_key_id AND k.tenant_id = NEW.tenant_id
                 AND k.owner_user_id = NEW.owner_user_id AND k.generation = NEW.lost_generation) THEN
    RAISE EXCEPTION 'sensitive_reentry: lost data key does not match tenant/owner/generation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.key_generation g WHERE g.user_id = NEW.owner_user_id AND g.generation = NEW.lost_generation
                 AND g.status = 'shredding')
     AND NOT EXISTS (SELECT 1 FROM app.data_key_unrecoverable u WHERE u.data_key_id = NEW.lost_data_key_id AND u.kind = 'enroll_skipped') THEN
    RAISE EXCEPTION 'sensitive_reentry: lost generation is not being shredded';
  END IF;
  RETURN NEW;
END $$;

-- 재래핑 진행(0017 판): done = 새 기기 래핑본 또는 이 등록의 enroll_skipped 표식이 있는 DEK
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
                                                     WHERE w.data_key_id = k.id AND w.device_key_id = e.new_device_key_id)
                                         OR EXISTS (SELECT 1 FROM app.data_key_unrecoverable u
                                                     WHERE u.data_key_id = k.id AND u.device_key_id = e.new_device_key_id
                                                       AND u.kind = 'enroll_skipped' AND u.enrollment_id = e.id))
      INTO v_total, v_done
      FROM app.data_key k WHERE k.owner_user_id = v_user AND k.generation = v_gen AND k.status = 'active';
    UPDATE app.device_enrollment SET rewrap_total = v_total, rewrap_done = v_done WHERE id = e.id;
    e.rewrap_total := v_total; e.rewrap_done := v_done;
  END IF;
  RETURN QUERY SELECT e.status, e.rewrap_total, e.rewrap_done;
END $$;

-- 재래핑할 DEK 목록(0017 판): 새 기기 래핑본도 이 등록의 enroll_skipped 표식도 없는 것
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
       AND NOT EXISTS (SELECT 1 FROM app.data_key_unrecoverable u WHERE u.data_key_id = k.id AND u.device_key_id = e.new_device_key_id
                         AND u.kind = 'enroll_skipped' AND u.enrollment_id = e.id)
     ORDER BY k.id LIMIT least(greatest(COALESCE(p_limit, 100), 1), 500);
END $$;

-- 활성화(0017 판): 누락 = 새 기기 래핑본도 이 등록의 enroll_skipped 표식도 없는 active DEK. 잠금 순서·나머지 검사는 0017과 같다
CREATE OR REPLACE FUNCTION app.device_enroll_activate(p_enrollment uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; v_gen int; v_missing int; v_total int;
BEGIN
  SELECT d.generation INTO v_gen FROM app.device_enrollment x JOIN app.device_key d ON d.id = x.new_device_key_id
   WHERE x.id = p_enrollment AND x.user_id = v_user;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'device enroll: enrollment not found'; END IF;
  PERFORM 1 FROM app.key_generation g WHERE g.user_id = v_user AND g.generation = v_gen AND g.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'device enroll: key generation is not active'; END IF;
  SELECT * INTO e FROM app.device_enrollment x WHERE x.id = p_enrollment FOR UPDATE;
  IF e.status <> 'rewrapping' THEN RAISE EXCEPTION 'device enroll: enrollment is not rewrapping'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key a WHERE a.id = e.approver_device_key_id AND a.status = 'active') THEN
    RAISE EXCEPTION 'device enroll: approver is not active';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM app.data_key_wrap w
                                                       WHERE w.data_key_id = k.id AND w.device_key_id = e.new_device_key_id)
                                      AND NOT EXISTS (SELECT 1 FROM app.data_key_unrecoverable u
                                                       WHERE u.data_key_id = k.id AND u.device_key_id = e.new_device_key_id
                                                         AND u.kind = 'enroll_skipped' AND u.enrollment_id = e.id))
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

-- ───────── 건너뛰기(본인 컨텍스트: withUser) ─────────
-- outcome: skipped = 표식·재입력 표시를 남겼다(이미 표식돼 있으면 reentries·deferred 0으로 같은 결과, 재시도 멱등)
--          other_device = 다른 active 기기가 열 수 있을 수 있다(그 기기가 이 등록에서 확인해 알리거나, 그 기기에서 승인). 승인 기기의 알림만 남는다
-- reentries = 새 재입력 표시 수, deferred = 진행 중 비-draft 청구라 표시를 보류한 필드 수(L1)
CREATE FUNCTION app.device_enroll_skip_unrecoverable(p_enrollment uuid, p_approver_device uuid, p_data_key uuid)
RETURNS TABLE (outcome text, reentries int, deferred int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; k app.data_key%ROWTYPE; v_gen int;
        n int := 0; m int; v_def int := 0;
BEGIN
  SELECT d.generation INTO v_gen FROM app.device_enrollment x JOIN app.device_key d ON d.id = x.new_device_key_id
   WHERE x.id = p_enrollment AND x.user_id = v_user;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'device enroll: enrollment not found'; END IF;
  -- 잠금 순서: 세대 → 등록(활성화와 같은 순서). 활성화와 직렬화되고, 유예 중(loss_pending)이면 여기서 멈춘다
  PERFORM 1 FROM app.key_generation g WHERE g.user_id = v_user AND g.generation = v_gen AND g.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'device enroll: key generation is not active'; END IF;
  SELECT * INTO e FROM app.device_enrollment x WHERE x.id = p_enrollment FOR UPDATE;
  IF e.status <> 'rewrapping' OR e.approver_device_key_id IS DISTINCT FROM p_approver_device THEN
    RAISE EXCEPTION 'device enroll: enrollment is not rewrapping by this device';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key a WHERE a.id = p_approver_device AND a.user_id = v_user AND a.status = 'active') THEN
    RAISE EXCEPTION 'device enroll: approver is not active';
  END IF;
  SELECT * INTO k FROM app.data_key x
   WHERE x.id = p_data_key AND x.owner_user_id = v_user AND x.generation = v_gen AND x.status = 'active';
  IF k.id IS NULL THEN RAISE EXCEPTION 'device enroll: data key is not an active key of this generation'; END IF;
  IF EXISTS (SELECT 1 FROM app.data_key_wrap w WHERE w.data_key_id = k.id AND w.device_key_id = e.new_device_key_id) THEN
    RAISE EXCEPTION 'device enroll: data key is already rewrapped for the new device';
  END IF;

  INSERT INTO app.data_key_unrecoverable (data_key_id, device_key_id, owner_user_id, kind, enrollment_id)
  VALUES (k.id, p_approver_device, v_user, 'approver_unopenable', e.id) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT;

  -- 안전망: 다른 active 기기에 래핑본이 있고 그 기기가 이 등록에서 열 수 없다고 알리지 않았으면 거부(지난 등록의 알림은 효력 없음, L2)
  IF EXISTS (SELECT 1 FROM app.device_key d JOIN app.data_key_wrap w ON w.device_key_id = d.id AND w.data_key_id = k.id
              WHERE d.user_id = v_user AND d.status = 'active' AND d.id <> p_approver_device AND d.id <> e.new_device_key_id
                AND NOT EXISTS (SELECT 1 FROM app.data_key_unrecoverable u
                                 WHERE u.data_key_id = k.id AND u.device_key_id = d.id AND u.enrollment_id = e.id
                                   AND u.kind = 'witness_unopenable')) THEN
    IF m > 0 THEN   -- 같은 요청의 재시도는 감사를 다시 남기지 않는다(L3)
      PERFORM audit.append(NULL, 'user', v_user, 'device_rewrap_skip', 'device_key', e.new_device_key_id, NULL, NULL, NULL, NULL, NULL, NULL,
        jsonb_build_object('outcome', 'other_device', 'enrollment_id', e.id, 'data_key_id', k.id, 'approver_device_key_id', p_approver_device));
    END IF;
    RETURN QUERY SELECT 'other_device'::text, 0, 0;
    RETURN;
  END IF;

  INSERT INTO app.data_key_unrecoverable (data_key_id, device_key_id, owner_user_id, kind, enrollment_id)
  VALUES (k.id, e.new_device_key_id, v_user, 'enroll_skipped', e.id) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT;
  IF m = 0 THEN
    RETURN QUERY SELECT 'skipped'::text, 0, 0;   -- 이미 건너뛴 DEK(재시도)
    RETURN;
  END IF;

  -- 재입력 표시(L1, 값은 바꾸지 않는다). 청구가 아닌 엔티티는 0018 파기 배치와 같은 대상 규칙
  INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
  SELECT c.tenant_id, v_user, 'customer', c.id, f.field, k.id, v_gen
    FROM app.customer c CROSS JOIN LATERAL (VALUES ('rrn_enc', c.rrn_enc), ('medical_note_enc', c.medical_note_enc)) f(field, v)
   WHERE c.tenant_id = k.tenant_id AND c.deleted_at IS NULL AND app.enc_dek_id(f.v) = k.id
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT; n := n + m;

  INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
  SELECT b.tenant_id, v_user, 'customer_bank_account', b.id, 'account_enc', k.id, v_gen
    FROM app.customer_bank_account b JOIN app.customer c ON c.id = b.customer_id
   WHERE b.tenant_id = k.tenant_id AND b.deleted_at IS NULL AND c.deleted_at IS NULL AND app.enc_dek_id(b.account_enc) = k.id
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT; n := n + m;

  INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
  SELECT f.tenant_id, v_user, 'file_object', f.id, 'content', k.id, v_gen
    FROM app.file_object f
   WHERE f.tenant_id = k.tenant_id AND f.data_key_id = k.id AND f.deleted_at IS NULL
     AND (f.purpose IN ('policy_certificate','consent_evidence','id_card')
          OR (f.purpose = 'claim_attachment' AND EXISTS (
                SELECT 1 FROM app.claim_attachment x JOIN app.claim c ON c.id = x.claim_id
                 WHERE x.file_id = f.id AND x.deleted_at IS NULL AND c.deleted_at IS NULL AND c.status = 'draft')))
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT; n := n + m;

  -- 청구 쪽은 draft 청구만 표시한다(해결하면 바로 다시 쓸 수 있는 상태)
  INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
  SELECT c.tenant_id, v_user, 'claim', c.id, f.field, k.id, v_gen
    FROM app.claim c CROSS JOIN LATERAL (VALUES ('values_enc', c.values_enc), ('account_enc', c.account_enc)) f(field, v)
   WHERE c.tenant_id = k.tenant_id AND c.deleted_at IS NULL AND c.status = 'draft' AND app.enc_dek_id(f.v) = k.id
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT; n := n + m;

  INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
  SELECT c.tenant_id, v_user, 'claim_party', p.id, f.field, k.id, v_gen
    FROM app.claim_party p JOIN app.claim c ON c.id = p.claim_id
         CROSS JOIN LATERAL (VALUES ('rrn_enc', p.rrn_enc), ('id_card_enc', p.id_card_enc)) f(field, v)
   WHERE c.tenant_id = k.tenant_id AND c.deleted_at IS NULL AND c.status = 'draft' AND app.enc_dek_id(f.v) = k.id
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT; n := n + m;

  -- 보류: 진행 중 비-draft 청구(서명 대기·서명 완료·문서 준비)의 같은 필드·첨부. 표시하지 않고 수만 센다
  --  (해결하려면 서명 무효·draft 복귀가 필요하다 — 0024 후속 L2와 함께 다룬다). 전송 이후 청구는 이력이라 0018처럼 대상이 아니다
  SELECT (SELECT count(*) FROM app.claim c
            CROSS JOIN LATERAL (VALUES (c.values_enc), (c.account_enc)) f(v)
           WHERE c.tenant_id = k.tenant_id AND c.deleted_at IS NULL
             AND c.status IN ('awaiting_signature','signed','document_ready') AND app.enc_dek_id(f.v) = k.id)
       + (SELECT count(*) FROM app.claim_party p JOIN app.claim c ON c.id = p.claim_id
            CROSS JOIN LATERAL (VALUES (p.rrn_enc), (p.id_card_enc)) f(v)
           WHERE c.tenant_id = k.tenant_id AND c.deleted_at IS NULL
             AND c.status IN ('awaiting_signature','signed','document_ready') AND app.enc_dek_id(f.v) = k.id)
       + (SELECT count(*) FROM app.file_object f
           WHERE f.tenant_id = k.tenant_id AND f.data_key_id = k.id AND f.deleted_at IS NULL AND f.purpose = 'claim_attachment'
             AND EXISTS (SELECT 1 FROM app.claim_attachment x JOIN app.claim c ON c.id = x.claim_id
                          WHERE x.file_id = f.id AND x.deleted_at IS NULL AND c.deleted_at IS NULL
                            AND c.status IN ('awaiting_signature','signed','document_ready'))
             AND NOT EXISTS (SELECT 1 FROM app.claim_attachment x JOIN app.claim c ON c.id = x.claim_id
                              WHERE x.file_id = f.id AND x.deleted_at IS NULL AND c.deleted_at IS NULL AND c.status = 'draft'))
    INTO v_def;

  PERFORM audit.append(NULL, 'user', v_user, 'device_rewrap_skip', 'device_key', e.new_device_key_id, NULL, NULL, NULL, NULL, NULL, NULL,
    jsonb_build_object('outcome', 'skipped', 'enrollment_id', e.id, 'data_key_id', k.id, 'approver_device_key_id', p_approver_device,
                       'reentries', n, 'deferred', v_def));
  RETURN QUERY SELECT 'skipped'::text, n, v_def;
END $$;

-- 증인(같은 등록의 다른 active 기기): 승인 기기가 열 수 없다고 알린 DEK를 이 기기도 자기 래핑본으로 열 수 없다고 알린다(A·C 교착 해소).
-- API가 그 기기의 소지 증명(c, 이 등록·이 기기에 묶임)을 대조한 뒤에만 부른다. 이 등록 안에서만 효력이 있다(L2). 새로 남겼으면 true
CREATE FUNCTION app.device_enroll_report_unopenable(p_enrollment uuid, p_device uuid, p_data_key uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; v_gen int; m int;
BEGIN
  SELECT d.generation INTO v_gen FROM app.device_enrollment x JOIN app.device_key d ON d.id = x.new_device_key_id
   WHERE x.id = p_enrollment AND x.user_id = v_user;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'device enroll: enrollment not found'; END IF;
  PERFORM 1 FROM app.key_generation g WHERE g.user_id = v_user AND g.generation = v_gen AND g.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'device enroll: key generation is not active'; END IF;
  SELECT * INTO e FROM app.device_enrollment x WHERE x.id = p_enrollment FOR UPDATE;
  IF e.status <> 'rewrapping' THEN RAISE EXCEPTION 'device enroll: enrollment is not rewrapping'; END IF;
  IF p_device IS NOT DISTINCT FROM e.approver_device_key_id OR p_device = e.new_device_key_id
     OR NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = p_device AND d.user_id = v_user AND d.status = 'active') THEN
    RAISE EXCEPTION 'device enroll: witness must be another active device of the user';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.data_key_unrecoverable u
                  WHERE u.data_key_id = p_data_key AND u.enrollment_id = e.id AND u.device_key_id = e.approver_device_key_id
                    AND u.kind = 'approver_unopenable') THEN
    RAISE EXCEPTION 'device enroll: data key was not reported unopenable by the approver in this enrollment';
  END IF;
  INSERT INTO app.data_key_unrecoverable (data_key_id, device_key_id, owner_user_id, kind, enrollment_id)
  VALUES (p_data_key, p_device, v_user, 'witness_unopenable', e.id) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT;
  IF m > 0 THEN
    PERFORM audit.append(NULL, 'user', v_user, 'device_rewrap_skip', 'device_key', e.new_device_key_id, NULL, NULL, NULL, NULL, NULL, NULL,
      jsonb_build_object('outcome', 'witness', 'enrollment_id', e.id, 'data_key_id', p_data_key, 'witness_device_key_id', p_device));
  END IF;
  RETURN m > 0;
END $$;

-- 증인 확인 목록: 본인의 열린(재래핑 중) 등록에서 승인 기기가 열 수 없다고 알렸고 아직 건너뛰지 않았으며, 이 기기가 아직 알리지 않았고
-- 이 기기 래핑본이 있는 DEK(id 순, 최대 500). 이 기기가 그 등록의 증인이 될 수 없으면(승인 기기·새 기기·active 아님) 빈 목록
CREATE FUNCTION app.device_enroll_witness_items(p_device uuid)
RETURNS TABLE (enrollment_id uuid, data_key_id uuid, tenant_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE;
BEGIN
  SELECT * INTO e FROM app.device_enrollment x WHERE x.user_id = v_user AND x.status = 'rewrapping';
  IF e.id IS NULL OR p_device IS NOT DISTINCT FROM e.approver_device_key_id OR p_device = e.new_device_key_id
     OR NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = p_device AND d.user_id = v_user AND d.status = 'active') THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT e.id, k.id, k.tenant_id FROM app.data_key_unrecoverable u JOIN app.data_key k ON k.id = u.data_key_id
     WHERE u.enrollment_id = e.id AND u.device_key_id = e.approver_device_key_id AND u.kind = 'approver_unopenable'
       AND k.status = 'active'
       AND EXISTS (SELECT 1 FROM app.data_key_wrap w WHERE w.data_key_id = k.id AND w.device_key_id = p_device)
       AND NOT EXISTS (SELECT 1 FROM app.data_key_unrecoverable x WHERE x.data_key_id = k.id AND x.enrollment_id = e.id
                         AND (x.device_key_id = p_device OR x.kind = 'enroll_skipped'))
     ORDER BY k.id LIMIT 500;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.device_enroll_skip_unrecoverable(uuid, uuid, uuid), app.device_enroll_report_unopenable(uuid, uuid, uuid),
  app.device_enroll_witness_items(uuid) TO bz_app;

-- ───────── 소유자 = bz_owner (0017과 같은 블록) ─────────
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
