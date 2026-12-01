-- M9 비운영 시드 덮어쓰기(2026-12-01 사용자 지시: "스테이징 템플릿 덮어써"). seed:import --overwrite-published 용.
--  · 배경: 스테이징은 --publish-drafts 로 초안을 게시본으로 올렸고, 이후 저장소 내용이 바뀌어 게시본 보호(0007 freeze_published)에 막힌다.
--  · 트리거를 끄거나 session_replication_role 을 바꾸지 않는다. freeze_published 는 그대로 두고, 아래 두 DEFINER 함수가 트랜잭션 로컬 GUC
--    app.seed_overwrite='on' 을 켠 구간에서 호출자가 bz_owner 일 때만 UPDATE 를 통과시킨다(삭제는 계속 막힘).
--    다른 DEFINER 함수나 SET ROLE bz_owner 만으로는 통과하지 못한다. 한계: GUC 는 평문이라 bz_owner 구성원(마이그레이터)이 직접
--    켜면 통과한다 — 마이그레이터는 원래 소유자 권한(트리거 교체)을 가지므로 새 권한은 아니다. jobs CLI 는 SET ROLE 연결을 거부한다.
--  · DB 환경 표식(S6-b): ref.deployment_env 단일 행. jobs bootstrap 이 BZ_ENV 가 staging·development·test 일 때만 쓴다(CHECK 로 production 값 불가).
--    함수는 표식이 없으면(운영 포함) 거부한다. 쓰기는 소유자(bz_owner, 마이그레이터 상속)뿐, 앱·jobs 역할 권한 없음.
--  · 덮어쓸 때마다 ref.seed_overwrite_log 에 한 행(대상·이전/이후 SHA-256·실행 역할)을 남긴다.
CREATE TABLE ref.deployment_env (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  env text NOT NULL CHECK (env IN ('development', 'staging', 'test'))
);
CREATE TABLE ref.seed_overwrite_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL CHECK (kind IN ('claim_template', 'claim_form_layout')),
  row_id uuid NOT NULL,
  old_sha256 bytea NOT NULL,
  new_sha256 bytea NOT NULL,
  by_role name NOT NULL DEFAULT session_user
);
ALTER TABLE ref.deployment_env OWNER TO bz_owner;
ALTER TABLE ref.seed_overwrite_log OWNER TO bz_owner;
ALTER SEQUENCE ref.seed_overwrite_log_id_seq OWNER TO bz_owner;

CREATE OR REPLACE FUNCTION ref.freeze_published() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION '%: published/retired rows cannot be deleted', TG_TABLE_NAME; END IF;
    RETURN OLD;
  END IF;
  IF current_user = 'bz_owner' AND current_setting('app.seed_overwrite', true) = 'on' THEN RETURN NEW; END IF;  -- ref.seed_overwrite_* 구간
  IF OLD.status <> 'draft' THEN
    IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')
       OR NOT (OLD.status = 'published' AND NEW.status = 'retired' OR NEW.status = OLD.status) THEN
      RAISE EXCEPTION '%: % row is frozen (publish a new version)', TG_TABLE_NAME, OLD.status;
    END IF;
  ELSIF NEW.status = 'retired' THEN
    RAISE EXCEPTION '%: draft cannot be retired directly', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION ref.seed_overwrite_template(p_id uuid, p_schema jsonb) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ref AS $$
DECLARE v_old jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.deployment_env) THEN
    RAISE EXCEPTION 'seed overwrite refused: ref.deployment_env is not set (non-production bootstrap only)';
  END IF;
  SELECT schema INTO v_old FROM ref.claim_template WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim_template % not found', p_id; END IF;
  PERFORM set_config('app.seed_overwrite', 'on', true);
  UPDATE ref.claim_template SET schema = p_schema WHERE id = p_id;
  PERFORM set_config('app.seed_overwrite', 'off', true);
  INSERT INTO ref.seed_overwrite_log (kind, row_id, old_sha256, new_sha256)
    VALUES ('claim_template', p_id, sha256(convert_to(v_old::text, 'UTF8')), sha256(convert_to(p_schema::text, 'UTF8')));
END $$;
CREATE FUNCTION ref.seed_overwrite_layout(p_id uuid, p_field_map jsonb) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ref AS $$
DECLARE v_old jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.deployment_env) THEN
    RAISE EXCEPTION 'seed overwrite refused: ref.deployment_env is not set (non-production bootstrap only)';
  END IF;
  SELECT field_map INTO v_old FROM ref.claim_form_layout WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim_form_layout % not found', p_id; END IF;
  PERFORM set_config('app.seed_overwrite', 'on', true);
  UPDATE ref.claim_form_layout SET field_map = p_field_map WHERE id = p_id;
  PERFORM set_config('app.seed_overwrite', 'off', true);
  INSERT INTO ref.seed_overwrite_log (kind, row_id, old_sha256, new_sha256)
    VALUES ('claim_form_layout', p_id, sha256(convert_to(v_old::text, 'UTF8')), sha256(convert_to(p_field_map::text, 'UTF8')));
END $$;
ALTER FUNCTION ref.seed_overwrite_template(uuid, jsonb) OWNER TO bz_owner;
ALTER FUNCTION ref.seed_overwrite_layout(uuid, jsonb) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION ref.seed_overwrite_template(uuid, jsonb), ref.seed_overwrite_layout(uuid, jsonb) FROM PUBLIC;
-- EXECUTE 는 소유자 bz_owner 와 그 구성원(bz_migrator)만 갖는다(별도 GRANT 없음. 앱·jobs·crypto·operator 역할은 호출 불가).
