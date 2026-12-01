-- M9 claim transmission (D-053 T2-2, FN-065, N19 부분 확정): 채널 독립 전달 기록. 1차 채널 self_manual(설계사가 PDF를 직접 보내고 결과를 수기 기록).
-- schema.md §3-7의 fax_transmission을 일반화한 claim_transmission(+delivery_status). 벤더 어댑터(팝빌 등)가 생기면 채널 값만 더한다
-- (ALTER TYPE app.delivery_channel ADD VALUE, 그 채널의 쓰기 역할·정책은 그때 별도 마이그레이션).
-- DB가 강제하는 것:
--  · 전송 기록은 청구가 sending일 때만, 대상이 document_ready(첫 시도) 또는 failed(재시도: 직전 기록을 retry_of_id로 잇고 attempt+1)일 때만 생긴다
--  · 대상당 열린 기록(queued·sending) 1개. 같은 테넌트 안에서 request_no 유일(멱등 키)
--  · 상태 전이 표 ref.delivery_status_transition(queued→sending|canceled, sending→delivered|failed). 종결 기록(delivered·failed·canceled)은 바꿀 수 없다
--  · 기록의 대상 문서 = 그 대상의 살아 있는 fax_bundle, 증빙 파일 = 청구 소유자의 살아 있는 claim_attachment 용도 파일(남의 파일 거부)
--  · 전이는 대상(claim_target) 상태를 따라 움직이고(queued·sending·delivered·failed·canceled), 모든 대상이 끝나면 청구 상태를 집계한다:
--    성공만 → sent / 실패만 → failed / 섞임 → partially_failed / 전부 취소 → canceled (0007 전이 표 그대로)
--  · bz_app은 self_manual 채널만 쓴다(정책). 가시성은 청구와 같다(owner_visible), 쓰기는 owner_writable
--  · 대상 상태(claim_target.status)는 전송 기록 트리거와 문서 경로(bz_crypto)만 바꾼다: bz_app·bz_jobs의 UPDATE(status) 회수(0007의 직접 변경 경로 차단)
--  · 0007 claim_target_guard 교체: 양식(form_layout) 게시 확인은 INSERT 또는 양식 변경 때만(양식이 retired가 돼도 이미 나간 청구의 결과 기록이 막히지 않게)
--  · 0007 via_claim_write(claim_target·claim_attachment)가 RESTRICTIVE ALL이라 SELECT에도 owner_writable이 걸려 owner·admin이 대상·문서·전송 기록·첨부를
--    못 보던 결함: 명령별(INSERT/UPDATE/DELETE) RESTRICTIVE로 분리한다(schema.md #26 패턴, claim_party·signature_request와 같다). 읽기는 청구 가시성(owner_visible)
--  · 규칙 거부는 사용자 정의 SQLSTATE(BZD01~BZD08)로 API가 문구가 아니라 코드로 매핑한다
-- 감사 코드 delivery_record를 더한다(API가 기록, meta는 outcome·method 코드값만).
-- 유예(loss_pending, 0017)와의 관계: 전달 기록은 암호문·DEK를 새로 쓰지 않으므로 유예가 막지 않는다(증빙 파일 업로드는 파일 경로의 기존 423 규칙을 따른다).

-- ───────── 타입·전이 표 ─────────
CREATE TYPE app.delivery_channel AS ENUM ('self_manual');
CREATE TYPE app.delivery_status  AS ENUM ('queued','sending','delivered','failed','canceled');

CREATE TABLE ref.delivery_status_transition (
  from_status app.delivery_status NOT NULL, to_status app.delivery_status NOT NULL, PRIMARY KEY (from_status, to_status)
);
INSERT INTO ref.delivery_status_transition (from_status, to_status) VALUES
  ('queued','sending'), ('queued','canceled'), ('sending','delivered'), ('sending','failed');
GRANT SELECT ON ref.delivery_status_transition TO bz_app, bz_crypto, bz_jobs, bz_operator;

INSERT INTO audit.action_code (code) VALUES ('delivery_record');

-- ───────── 전송 기록 ─────────
CREATE TABLE app.claim_transmission (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES app.tenant(id),
  claim_target_id     uuid NOT NULL,
  claim_document_id   uuid NOT NULL,
  channel             app.delivery_channel NOT NULL,
  request_no          text NOT NULL CHECK (request_no ~ '^[A-Za-z0-9_-]{8,64}$'),   -- 멱등 키(클라이언트 발급, 테넌트 안 유일)
  status              app.delivery_status NOT NULL DEFAULT 'queued',
  attempt             smallint NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  retry_of_id         uuid,
  receiver_number     text CHECK (char_length(receiver_number) <= 40),                -- 보낸 곳(접수 팩스 등), 수기
  result_note         text CHECK (char_length(result_note) <= 500),                    -- 수기 결과 메모(감사·로그에 넣지 않는다)
  evidence_file_id    uuid,                                                            -- 증빙(발송 화면 캡처 등), 선택
  recorded_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  completed_at        timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, request_no),
  FOREIGN KEY (tenant_id, claim_target_id)  REFERENCES app.claim_target(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, claim_document_id) REFERENCES app.claim_document(tenant_id, id),
  FOREIGN KEY (tenant_id, evidence_file_id) REFERENCES app.file_object(tenant_id, id),
  FOREIGN KEY (tenant_id, retry_of_id)      REFERENCES app.claim_transmission(tenant_id, id),
  CHECK ((attempt = 1) = (retry_of_id IS NULL)),
  CHECK ((status IN ('delivered','failed','canceled')) = (completed_at IS NOT NULL))
);
CREATE UNIQUE INDEX claim_transmission_open ON app.claim_transmission(claim_target_id) WHERE status IN ('queued','sending');
CREATE INDEX claim_transmission_target ON app.claim_transmission(claim_target_id, attempt DESC);

-- ───────── 규칙 트리거 ─────────
-- 대상 상태를 따라가고, 모든 대상이 끝나면 청구 상태를 집계한다(DEFINER: bz_app은 청구 상태를 이 규칙대로만 움직이게)
CREATE FUNCTION app.claim_delivery_rollup(p_claim uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s app.claim_status; v_open int; v_ok int; v_bad int; v app.claim_status;
BEGIN
  SELECT c.status INTO s FROM app.claim c WHERE c.id = p_claim FOR UPDATE;
  IF s IS DISTINCT FROM 'sending' THEN RETURN; END IF;
  SELECT count(*) FILTER (WHERE t.status IN ('pending','document_ready','queued','sending')),
         count(*) FILTER (WHERE t.status = 'delivered'), count(*) FILTER (WHERE t.status = 'failed')
    INTO v_open, v_ok, v_bad FROM app.claim_target t WHERE t.claim_id = p_claim;
  IF v_open > 0 THEN RETURN; END IF;
  v := CASE WHEN v_bad = 0 AND v_ok > 0 THEN 'sent' WHEN v_ok = 0 AND v_bad > 0 THEN 'failed'
            WHEN v_ok > 0 AND v_bad > 0 THEN 'partially_failed' ELSE 'canceled' END;
  UPDATE app.claim SET status = v WHERE id = p_claim;
END $$;

CREATE FUNCTION app.claim_transmission_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE tgt record; cl record; prev record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'queued' THEN RAISE EXCEPTION 'claim_transmission must start as queued' USING ERRCODE = 'BZD08'; END IF;
    SELECT t.id, t.claim_id, t.status INTO tgt FROM app.claim_target t WHERE t.id = NEW.claim_target_id AND t.tenant_id = NEW.tenant_id FOR UPDATE;
    IF tgt.id IS NULL THEN RAISE EXCEPTION 'claim_transmission: target % not found', NEW.claim_target_id USING ERRCODE = 'BZD03'; END IF;
    -- 잠금 순서: 대상 → 청구(rollup과 같다). 결과 기록과 청구 취소가 동시에 와도 한쪽이 끝난 뒤 판정한다
    SELECT c.status, c.owner_user_id, c.deleted_at INTO cl FROM app.claim c WHERE c.id = tgt.claim_id FOR UPDATE;
    IF cl.deleted_at IS NOT NULL OR cl.status <> 'sending' THEN
      RAISE EXCEPTION 'claim_transmission: claim is % (start sending first)', cl.status USING ERRCODE = 'BZD01';
    END IF;
    IF tgt.status = 'document_ready' THEN
      NEW.attempt := 1; NEW.retry_of_id := NULL;
    ELSIF tgt.status = 'failed' THEN
      SELECT x.id, x.attempt INTO prev FROM app.claim_transmission x WHERE x.claim_target_id = NEW.claim_target_id ORDER BY x.attempt DESC LIMIT 1;
      IF prev.id IS NULL THEN RAISE EXCEPTION 'claim_transmission: failed target % has no previous attempt', tgt.id USING ERRCODE = 'BZD02'; END IF;
      NEW.attempt := prev.attempt + 1; NEW.retry_of_id := prev.id;
    ELSE
      RAISE EXCEPTION 'claim_transmission: target is % (document_ready or failed required)', tgt.status USING ERRCODE = 'BZD02';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app.claim_document d WHERE d.id = NEW.claim_document_id AND d.tenant_id = NEW.tenant_id
                   AND d.claim_target_id = NEW.claim_target_id AND d.kind = 'fax_bundle'
                   AND d.superseded_by IS NULL AND d.invalidated_at IS NULL) THEN
      RAISE EXCEPTION 'claim_transmission: document % is not the live fax_bundle of the target', NEW.claim_document_id USING ERRCODE = 'BZD04';
    END IF;
    IF NEW.evidence_file_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM app.file_object f WHERE f.id = NEW.evidence_file_id AND f.tenant_id = NEW.tenant_id
            AND f.owner_user_id = cl.owner_user_id AND f.purpose = 'claim_attachment' AND f.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'claim_transmission: evidence file % is not a live claim_attachment file of the claim owner', NEW.evidence_file_id USING ERRCODE = 'BZD05';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE: 종결 기록은 고정, 상태만 전이 표대로
  IF OLD.status IN ('delivered','failed','canceled') THEN RAISE EXCEPTION 'claim_transmission % is final (%)', OLD.id, OLD.status USING ERRCODE = 'BZD06'; END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.claim_target_id <> OLD.claim_target_id OR NEW.claim_document_id <> OLD.claim_document_id
     OR NEW.channel <> OLD.channel OR NEW.request_no <> OLD.request_no OR NEW.attempt <> OLD.attempt
     OR NEW.retry_of_id IS DISTINCT FROM OLD.retry_of_id OR NEW.receiver_number IS DISTINCT FROM OLD.receiver_number
     OR NEW.result_note IS DISTINCT FROM OLD.result_note OR NEW.evidence_file_id IS DISTINCT FROM OLD.evidence_file_id
     OR NEW.recorded_by_user_id <> OLD.recorded_by_user_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'claim_transmission content is immutable' USING ERRCODE = 'BZD06';
  END IF;
  IF NEW.status <> OLD.status THEN
    IF NOT EXISTS (SELECT 1 FROM ref.delivery_status_transition WHERE from_status = OLD.status AND to_status = NEW.status) THEN
      RAISE EXCEPTION 'illegal claim_transmission transition % -> %', OLD.status, NEW.status USING ERRCODE = 'BZD07';
    END IF;
    IF NEW.status IN ('delivered','failed','canceled') THEN NEW.completed_at := now(); END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER claim_transmission_guard BEFORE INSERT OR UPDATE ON app.claim_transmission
  FOR EACH ROW EXECUTE FUNCTION app.claim_transmission_guard();

CREATE FUNCTION app.claim_transmission_after() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_claim uuid;
BEGIN
  UPDATE app.claim_target SET status = NEW.status::text::app.target_status WHERE id = NEW.claim_target_id
    RETURNING claim_id INTO v_claim;
  IF NEW.status IN ('delivered','failed','canceled') THEN PERFORM app.claim_delivery_rollup(v_claim); END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER claim_transmission_after AFTER INSERT OR UPDATE OF status ON app.claim_transmission
  FOR EACH ROW EXECUTE FUNCTION app.claim_transmission_after();

-- ───────── 0007 교체·정책 분리 ─────────
-- 대상 상태 직접 변경 경로 회수: 전송 기록(트리거)·문서 경로(bz_crypto)만 상태를 움직인다
REVOKE UPDATE (status) ON app.claim_target FROM bz_app, bz_jobs;

-- 0007 claim_target_guard 그대로, 양식 게시 확인을 INSERT·양식 변경·문서 생성 시점(pending → document_ready)으로 좁힌다. 그 뒤(queued 이후) 상태 변경은 양식이 retired여도 막지 않는다(0007은 모든 UPDATE에서 확인)
CREATE OR REPLACE FUNCTION app.claim_target_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM app.assert_claim_draft(OLD.claim_id, 'claim_target');
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN RAISE EXCEPTION 'claim_target must start as pending'; END IF;
    PERFORM app.assert_claim_draft(NEW.claim_id, 'claim_target');
  ELSE
    IF NEW.claim_id <> OLD.claim_id OR NEW.seq <> OLD.seq OR NEW.insurer_id <> OLD.insurer_id
       OR NEW.form_layout_id IS DISTINCT FROM OLD.form_layout_id OR NEW.fax_number_snapshot IS DISTINCT FROM OLD.fax_number_snapshot
       OR NEW.is_group_insurance <> OLD.is_group_insurance THEN
      PERFORM app.assert_claim_draft(NEW.claim_id, 'claim_target');
    END IF;
    IF NEW.status <> OLD.status AND NOT EXISTS (SELECT 1 FROM ref.claim_target_transition
                                               WHERE from_status = OLD.status AND to_status = NEW.status) THEN
      RAISE EXCEPTION 'illegal claim_target transition % -> %', OLD.status, NEW.status;
    END IF;
  END IF;
  IF NEW.form_layout_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.form_layout_id IS DISTINCT FROM OLD.form_layout_id
       OR (OLD.status = 'pending' AND NEW.status = 'document_ready')) AND NOT EXISTS (
       SELECT 1 FROM ref.claim_form_layout l JOIN app.claim c ON c.template_id = l.template_id
        WHERE l.id = NEW.form_layout_id AND c.id = NEW.claim_id AND l.status = 'published'
          AND (l.insurer_id IS NULL OR l.insurer_id = NEW.insurer_id)) THEN
    RAISE EXCEPTION 'form layout % does not fit this claim/insurer', NEW.form_layout_id;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- via_claim_write(RESTRICTIVE ALL)가 SELECT에도 걸리던 것을 명령별로 분리(읽기는 0007 via_claim_read = 청구 가시성)
DROP POLICY via_claim_write ON app.claim_target;
CREATE POLICY via_claim_ins ON app.claim_target AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY via_claim_upd ON app.claim_target AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY via_claim_del ON app.claim_target AS RESTRICTIVE FOR DELETE TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id AND app.owner_writable(c.owner_user_id)));
DROP POLICY via_claim_write ON app.claim_attachment;
CREATE POLICY via_claim_ins ON app.claim_attachment AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_attachment.claim_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY via_claim_upd ON app.claim_attachment AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_attachment.claim_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_attachment.claim_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY via_claim_del ON app.claim_attachment AS RESTRICTIVE FOR DELETE TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_attachment.claim_id AND app.owner_writable(c.owner_user_id)));

-- ───────── RLS ─────────
ALTER TABLE app.claim_transmission ENABLE ROW LEVEL SECURITY; ALTER TABLE app.claim_transmission FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.claim_transmission
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_claim_read ON app.claim_transmission AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id
           WHERE t.id = claim_transmission.claim_target_id AND app.owner_visible(c.owner_user_id)));
CREATE POLICY via_claim_ins ON app.claim_transmission AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  channel = 'self_manual' AND recorded_by_user_id = app.current_user_id()
  AND EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id
               WHERE t.id = claim_transmission.claim_target_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY via_claim_upd ON app.claim_transmission AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (channel = 'self_manual' AND EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id
               WHERE t.id = claim_transmission.claim_target_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (channel = 'self_manual' AND EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id
               WHERE t.id = claim_transmission.claim_target_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY internal_read ON app.claim_transmission FOR SELECT TO bz_owner USING (true);   -- guard의 직전 시도 조회

-- ───────── GRANT ─────────
GRANT SELECT ON app.claim_transmission TO bz_app;
GRANT INSERT (id, tenant_id, claim_target_id, claim_document_id, channel, request_no, receiver_number, result_note,
              evidence_file_id, recorded_by_user_id) ON app.claim_transmission TO bz_app;
GRANT UPDATE (status) ON app.claim_transmission TO bz_app;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

-- ───────── 소유자 = bz_owner (0017·0018과 같은 블록) ─────────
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
