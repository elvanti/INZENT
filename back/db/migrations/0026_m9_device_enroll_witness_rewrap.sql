-- M9 device enroll witness rewrap (D053-M3a, D-055 범위 재검토 M1): 교차 쓰레기 래핑본 교착 해소.
-- 교착: 서명 링크 고객·배정 assistant가 DEK k1은 A에 정상·C에 쓰레기, k2는 C에 정상·A에 쓰레기로 만들면, A에서 승인할 때 k2가
-- 안전망(0025 other_device)에 막히고(C가 열 수 있어 증인이 '열 수 없음'을 알리지 않음) C에서 승인할 때 k1이 막힌다.
-- 해소: 같은 열린 등록에서 증인 기기 C가 자기가 열 수 있는 DEK를 새 기기 B 공개키로 재래핑해 제출한다. 그러면 B에 정상 래핑본이 생겨
-- 누락·진행·활성화(0025 판)가 그대로 '옮긴 키'로 센다(data_key_wrap 경로 재사용, 표식 없음).
-- DB가 강제하는 것(app.device_enroll_witness_rewrap):
--  · 본인 컨텍스트, 본인의 재래핑 중인 등록, 세대 active(잠금 순서 세대 → 등록, 0025 건너뛰기·0017 활성화와 같음)
--  · 증인 = 그 사용자의 다른 active 기기(승인 기기·새 기기 아님). API가 세션 dev를 넘기고 증인 c(라벨 bozone/device-witness-pop/v1,
--    봉투 필드 253)를 대조한 뒤에만 부른다 — 승인 c·폐기 c로는 통과할 수 없다(라벨·문맥 분리)
--  · 지문: 증인 브라우저가 사람과 대조한 새 기기 공개키 지문(sha256) = 등록의 새 기기 지문(서버 키 바꿔치기·대조 생략 차단, confirm과 같은 검사)
--  · 대상 DEK = 본인 현재 세대 active DEK이고, 승인 기기가 **이 등록에서** 열 수 없다고 알린 것(approver_unopenable)만 — 승인 기기가 옮길 수
--    있는 키에 증인이 끼어들지 않는다. 증인 기기에 그 DEK 래핑본이 실제로 있어야 하고, 그 증인이 이 등록에서 '열 수 없음'을 알리지 않았어야
--    하며(모순), 이 등록에서 이미 건너뛴(enroll_skipped) DEK가 아니어야 한다
--  · 새 기기 래핑본이 이미 있으면 바꾸지 않는다(false, 재시도 멱등 — 앞서 낸 래핑본은 덮어쓰지 않는다)
--  · 래핑본 행은 0017 data_key_wrap_check(재래핑 중인 pending 기기·alg 일치·본인)를 그대로 거친다
-- 감사 device_witness_rewrap(플랫폼 체인, 본인 행위자): meta = enrollment_id·data_key_id·witness_device_key_id·outcome만, 새로 넣은 경우만.
-- 증인 확인 목록(0025 device_enroll_witness_items)은 새 기기 래핑본이 생긴 DEK를 빼도록 교체한다(재개 = 남은 것만).
-- 0000–0025는 수정하지 않는다.

INSERT INTO audit.action_code (code, description)
VALUES ('device_witness_rewrap', '기기 등록에서 증인 기기가 승인 기기가 열 수 없는 DEK를 새 기기 공개키로 재래핑해 제출(D053-M3a, D-055)');

-- ───────── 증인 재래핑(본인 컨텍스트: withUser) ─────────
-- 새로 넣었으면 true, 새 기기 래핑본이 이미 있으면 false(바꾸지 않음)
CREATE FUNCTION app.device_enroll_witness_rewrap(
  p_enrollment uuid, p_witness_device uuid, p_fingerprint bytea, p_data_key uuid, p_alg text, p_enc bytea, p_wrapped_dek bytea
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); e app.device_enrollment%ROWTYPE; k app.data_key%ROWTYPE; v_gen int; m int;
BEGIN
  SELECT d.generation INTO v_gen FROM app.device_enrollment x JOIN app.device_key d ON d.id = x.new_device_key_id
   WHERE x.id = p_enrollment AND x.user_id = v_user;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'device enroll: enrollment not found'; END IF;
  -- 잠금 순서: 세대 → 등록(활성화·건너뛰기와 같은 순서)
  PERFORM 1 FROM app.key_generation g WHERE g.user_id = v_user AND g.generation = v_gen AND g.status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'device enroll: key generation is not active'; END IF;
  SELECT * INTO e FROM app.device_enrollment x WHERE x.id = p_enrollment FOR UPDATE;
  IF e.status <> 'rewrapping' THEN RAISE EXCEPTION 'device enroll: enrollment is not rewrapping'; END IF;
  IF p_witness_device IS NOT DISTINCT FROM e.approver_device_key_id OR p_witness_device = e.new_device_key_id
     OR NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = p_witness_device AND d.user_id = v_user AND d.status = 'active') THEN
    RAISE EXCEPTION 'device enroll: witness must be another active device of the user';
  END IF;
  IF p_fingerprint IS NULL OR NOT EXISTS (SELECT 1 FROM app.device_key n WHERE n.id = e.new_device_key_id
                                             AND n.public_key_sha256 = p_fingerprint) THEN
    RAISE EXCEPTION 'device enroll: fingerprint mismatch';
  END IF;
  SELECT * INTO k FROM app.data_key x
   WHERE x.id = p_data_key AND x.owner_user_id = v_user AND x.generation = v_gen AND x.status = 'active';
  IF k.id IS NULL THEN RAISE EXCEPTION 'device enroll: data key is not an active key of this generation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.data_key_unrecoverable u
                  WHERE u.data_key_id = k.id AND u.enrollment_id = e.id AND u.device_key_id = e.approver_device_key_id
                    AND u.kind = 'approver_unopenable') THEN
    RAISE EXCEPTION 'device enroll: data key was not reported unopenable by the approver in this enrollment';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.data_key_wrap w WHERE w.data_key_id = k.id AND w.device_key_id = p_witness_device) THEN
    RAISE EXCEPTION 'device enroll: witness has no wrap of this data key';
  END IF;
  IF EXISTS (SELECT 1 FROM app.data_key_unrecoverable u
              WHERE u.data_key_id = k.id AND u.enrollment_id = e.id
                AND ((u.device_key_id = p_witness_device AND u.kind = 'witness_unopenable')
                     OR (u.device_key_id = e.new_device_key_id AND u.kind = 'enroll_skipped'))) THEN
    RAISE EXCEPTION 'device enroll: data key was already reported unopenable or skipped in this enrollment';
  END IF;

  INSERT INTO app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
  VALUES (k.id, e.new_device_key_id, p_alg, p_enc, p_wrapped_dek) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS m = ROW_COUNT;
  IF m > 0 THEN
    PERFORM audit.append(NULL, 'user', v_user, 'device_witness_rewrap', 'device_key', e.new_device_key_id, NULL, NULL, NULL, NULL, NULL, NULL,
      jsonb_build_object('outcome', 'rewrapped', 'enrollment_id', e.id, 'data_key_id', k.id, 'witness_device_key_id', p_witness_device));
  END IF;
  RETURN m > 0;
END $$;

-- 증인 확인 목록(0025 판 + 새 기기 래핑본이 이미 있는 DEK 제외): 증인이 옮긴 키는 다시 나오지 않는다(재개 = 남은 것만)
CREATE OR REPLACE FUNCTION app.device_enroll_witness_items(p_device uuid)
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
       AND NOT EXISTS (SELECT 1 FROM app.data_key_wrap w WHERE w.data_key_id = k.id AND w.device_key_id = e.new_device_key_id)
       AND NOT EXISTS (SELECT 1 FROM app.data_key_unrecoverable x WHERE x.data_key_id = k.id AND x.enrollment_id = e.id
                         AND (x.device_key_id = p_device OR x.kind = 'enroll_skipped'))
     ORDER BY k.id LIMIT 500;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.device_enroll_witness_rewrap(uuid, uuid, bytea, uuid, text, bytea, bytea),
  app.device_enroll_witness_items(uuid) TO bz_app;

-- ───────── 소유자 = bz_owner (0017·0025와 같은 블록) ─────────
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
