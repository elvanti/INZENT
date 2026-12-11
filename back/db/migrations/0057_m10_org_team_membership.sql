-- 조직 가입·팀·구성원(2026-12-09, docs/superpowers/specs/2026-12-09-org-signup-design.md §3).
--  ① 조직 정보: 전화·소개. 팩스 키는 0048 tenant_fax_setting 그대로.
--  ② 조직 코드(tenant_join_code): 대표·관리자·팀장·플래너가 읽고(보조 제외) 대표만 다시 발급한다.
--  ③ 팀(team): 대표·관리자가 만들고 지운다. 이름·설명은 팀장도 고친다. 팀장 임명은 대표만(app.appoint_team_lead).
--  ④ 구성원: 팀 소속·상위자, 승인 대기(pending). 대표 여러 명(조직당 대표 1명 인덱스를 없애고 "활성 대표 최소 1명"으로).
--     참여 신청·승인·거절·배치는 DEFINER 함수만 한다(bz_app 은 team_id·parent_user_id 를 직접 쓰지 못한다).
--  ⑤ 직책(tenant_officer): 대표·관리자 관계 테이블. membership.role 이 owner·admin 이면 트리거가 같은 줄을 둔다(읽기 전용 거울 + 임명 기록).
--  ⑥ 권한 이름·팀장 역할 시드(packages/shared/src/rbac 와 같다, back/api/test/rbac-seed.test.ts 가 대조).
-- 0000–0056 는 고치지 않는다.

-- 앱 경로(구성원 → 배정, 청구 → 자식 행)와 같은 순서로 처음에 잡는다. 도중에 잠금을 올리면 배포 중 요청과 교착이 날 수 있다
LOCK TABLE app.tenant, app.membership IN ACCESS EXCLUSIVE MODE;

-- ───────── ① 조직 정보 ─────────
ALTER TABLE app.tenant
  ADD COLUMN phone text CHECK (phone ~ '^[0-9]{8,12}$'),
  ADD COLUMN intro text CHECK (char_length(intro) <= 1000);
GRANT SELECT (phone, intro), UPDATE (phone, intro) ON app.tenant TO bz_app;

-- ───────── ② 조직 코드 ─────────
-- Crockford base32 8자(헷갈리는 I·L·O·U 없음). 형식·생성은 packages/shared/src/organization/domain/join-code.ts.
CREATE TABLE app.tenant_join_code (
  tenant_id  uuid PRIMARY KEY REFERENCES app.tenant(id),
  code       text NOT NULL UNIQUE CHECK (code ~ '^[0-9A-HJKMNP-TV-Z]{8}$'),
  rotated_by uuid REFERENCES app.app_user(id),
  rotated_at timestamptz NOT NULL DEFAULT now()
);

-- ───────── ③ 팀 ─────────
CREATE TABLE app.team (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenant(id),
  name           text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  description    text CHECK (char_length(description) <= 500),
  leader_user_id uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, leader_user_id),                 -- 한 사람은 한 팀만 이끈다
  FOREIGN KEY (tenant_id, leader_user_id) REFERENCES app.membership(tenant_id, user_id)
);
CREATE TRIGGER team_touch BEFORE UPDATE ON app.team FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- ───────── ④ 구성원: 팀·상위자·승인 대기·대표 여러 명 ─────────
DROP INDEX app.membership_one_owner;
ALTER TABLE app.membership DROP CONSTRAINT membership_status_check;
ALTER TABLE app.membership
  ADD CONSTRAINT membership_status_check CHECK (status IN ('pending','invited','active','suspended','left')),
  ADD COLUMN team_id uuid,
  ADD COLUMN parent_user_id uuid,
  ADD COLUMN requested_at timestamptz,   -- 참여 신청(다시 신청 포함) 시각. 승인 대기 목록 정렬에 쓴다
  -- 팀을 지우면 소속만 비운다(tenant_id 는 그대로 — 열 목록 SET NULL, PG15+)
  ADD CONSTRAINT membership_team_fk FOREIGN KEY (tenant_id, team_id)
    REFERENCES app.team(tenant_id, id) ON DELETE SET NULL (team_id),
  ADD CONSTRAINT membership_parent_fk FOREIGN KEY (tenant_id, parent_user_id)
    REFERENCES app.membership(tenant_id, user_id) ON DELETE SET NULL (parent_user_id),
  ADD CONSTRAINT membership_parent_not_self CHECK (parent_user_id IS DISTINCT FROM user_id),
  ADD CONSTRAINT membership_owner_root CHECK (role <> 'owner' OR parent_user_id IS NULL);
CREATE INDEX membership_team ON app.membership(tenant_id, team_id) WHERE team_id IS NOT NULL;

-- 조직 단위 쓰기 잠금. 구성원(역할·팀·상위자·상태)을 바꾸는 함수는 모두 다른 잠금보다 이것을 먼저 잡는다.
-- 상위자 순환 검사가 이 잠금으로 직렬화되므로, 행·팀 잠금을 먼저 잡고 이것을 나중에 기다리면 교착이 난다(재신청 vs 승인,
-- 일괄 승인 vs 팀장 임명). 구성원 쓰기는 조직마다 드물어 한 줄로 세워도 된다
CREATE FUNCTION app.org_lock(p_tenant uuid) RETURNS void LANGUAGE sql
  SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('membership_parent:' || p_tenant::text, 0))
$$;

-- 상위자 순환 금지. 호출자 컨텍스트(같은 조직) 안에서 위로 따라 올라간다. 깊이 상한은 이미 깨진 자료에서 멈추려는 것
CREATE FUNCTION app.membership_parent_check() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_hit boolean; v_depth int;
BEGIN
  IF NEW.parent_user_id IS NULL THEN
    RETURN NEW;
  END IF;
  -- 동시 배치 두 건이 서로의 커밋 전 계층을 보고 함께 통과하면 순환이 남는다. 조직마다 상위자 쓰기를 한 줄로 세운다
  -- (잠금을 얻은 뒤의 아래 SELECT 는 새 스냅숏이라 먼저 커밋한 변경을 본다)
  PERFORM app.org_lock(NEW.tenant_id);
  WITH RECURSIVE up(uid, depth) AS (
    SELECT NEW.parent_user_id, 1
    UNION ALL
    SELECT m.parent_user_id, up.depth + 1 FROM app.membership m
      JOIN up ON m.tenant_id = NEW.tenant_id AND m.user_id = up.uid
     WHERE m.parent_user_id IS NOT NULL AND up.uid <> NEW.user_id AND up.depth < 1000)
  SELECT bool_or(uid = NEW.user_id), max(depth) INTO v_hit, v_depth FROM up;
  IF v_hit OR v_depth >= 1000 THEN   -- 상한에 닿으면 끝을 못 본 것이므로 받아들이지 않는다
    RAISE EXCEPTION 'membership parent would create a cycle' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER membership_parent_check BEFORE INSERT OR UPDATE OF parent_user_id ON app.membership
  FOR EACH ROW EXECUTE FUNCTION app.membership_parent_check();

-- 활성 대표는 조직마다 최소 1명. DEFINER 함수(bz_owner)는 membership_guard 를 건너뛰므로 여기서 한 번 더 막는다(커밋 때 검사)
CREATE FUNCTION app.membership_keeps_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_prev text := current_setting('app.tenant_id', true); v_ok boolean;
BEGIN
  -- 대표 둘을 동시에 내리는 두 트랜잭션이 서로의 옛 행을 보고 함께 커밋하지 않게 조직마다 한 줄로 세운다
  PERFORM pg_advisory_xact_lock(hashtextextended('membership_owner:' || OLD.tenant_id::text, 0));
  PERFORM set_config('app.tenant_id', OLD.tenant_id::text, true);
  -- 조직 자체를 지우는 중(구성원이 함께 지워짐)이면 검사할 조직이 없다
  SELECT NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = OLD.tenant_id)
      OR EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = OLD.tenant_id
                   AND m.role = 'owner' AND m.status = 'active') INTO v_ok;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev, ''), true);
  IF NOT v_ok THEN
    RAISE EXCEPTION 'tenant must keep at least one active owner' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER membership_keeps_owner AFTER UPDATE OF role, status OR DELETE ON app.membership
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.role = 'owner' AND OLD.status = 'active')
  EXECUTE FUNCTION app.membership_keeps_owner();

-- 0002 규칙 + 팀장·승인 대기. 팀장 역할은 임명(app.appoint_team_lead)으로만, 승인 대기는 승인·거절 함수로만 바뀐다
CREATE OR REPLACE FUNCTION app.membership_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r text := app.current_role(); me uuid := app.current_user_id();
BEGIN
  IF current_user = 'bz_owner' OR (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.role = 'owner' THEN
      RAISE EXCEPTION 'owner role is granted only by app.set_officer' USING ERRCODE = '42501';
    END IF;
    IF NEW.role = 'team_lead' THEN
      RAISE EXCEPTION 'team lead role is granted only by app.appoint_team_lead' USING ERRCODE = '42501';
    END IF;
    IF r = 'admin' AND NEW.role NOT IN ('planner','assistant') THEN
      RAISE EXCEPTION 'admin may add only planner/assistant' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE
  IF NEW.status = 'active' AND OLD.status IN ('invited','left') THEN
    RAISE EXCEPTION 'membership activation requires the invitee''s acceptance (app.accept_invitation)' USING ERRCODE = '42501';
  END IF;
  IF (OLD.status = 'pending') <> (NEW.status = 'pending') THEN
    RAISE EXCEPTION 'join requests change only by app.approve_join / app.reject_join' USING ERRCODE = '42501';
  END IF;
  IF NEW.joined_at IS DISTINCT FROM OLD.joined_at THEN
    RAISE EXCEPTION 'joined_at is set only by acceptance' USING ERRCODE = '42501';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF OLD.role = 'owner' OR NEW.role = 'owner' THEN
      RAISE EXCEPTION 'owner role changes only by app.set_officer' USING ERRCODE = '42501';
    END IF;
    IF OLD.role = 'team_lead' OR NEW.role = 'team_lead' THEN
      RAISE EXCEPTION 'team lead role changes only by app.appoint_team_lead' USING ERRCODE = '42501';
    END IF;
    IF OLD.user_id = me THEN
      RAISE EXCEPTION 'cannot change own role' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF r = 'admin' AND (OLD.role NOT IN ('planner','assistant') OR NEW.role NOT IN ('planner','assistant')) THEN
    RAISE EXCEPTION 'admin may change only planner/assistant memberships' USING ERRCODE = '42501';
  END IF;
  IF OLD.role = 'owner' AND OLD.status = 'active' AND (NEW.status <> 'active' OR NEW.role <> 'owner')
     AND NOT EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = OLD.tenant_id AND m.id <> OLD.id
                     AND m.role = 'owner' AND m.status = 'active') THEN
    RAISE EXCEPTION 'cannot demote or remove the last active owner' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

-- ───────── ⑤ 직책(대표·관리자) ─────────
CREATE TABLE app.tenant_officer (
  tenant_id    uuid NOT NULL,
  user_id      uuid NOT NULL,
  office       text NOT NULL CHECK (office IN ('owner','admin')),
  appointed_by uuid REFERENCES app.app_user(id),
  appointed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app.membership(tenant_id, user_id) ON DELETE CASCADE
);
CREATE INDEX tenant_officer_office ON app.tenant_officer(tenant_id, office);

-- 지금 있는 대표·관리자. 테넌트 컨텍스트 없이 소유자로 읽으므로 membership 의 FORCE 를 잠시 푼다(0040 과 같은 방식)
ALTER TABLE app.membership NO FORCE ROW LEVEL SECURITY;
INSERT INTO app.tenant_officer (tenant_id, user_id, office, appointed_at)
SELECT m.tenant_id, m.user_id, m.role::text, COALESCE(m.joined_at, m.created_at)
  FROM app.membership m WHERE m.role IN ('owner','admin');
ALTER TABLE app.membership FORCE ROW LEVEL SECURITY;

-- membership.role → 직책 거울. 임명한 사람 = 그 변경을 한 사용자 컨텍스트(가입이면 본인, 시드·운영 작업이면 비움)
CREATE FUNCTION app.membership_sync_officer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_prev text := current_setting('app.tenant_id', true);
BEGIN
  PERFORM set_config('app.tenant_id', NEW.tenant_id::text, true);
  IF NEW.role IN ('owner','admin') THEN
    INSERT INTO app.tenant_officer (tenant_id, user_id, office, appointed_by)
    VALUES (NEW.tenant_id, NEW.user_id, NEW.role::text, app.current_user_id())
    ON CONFLICT (tenant_id, user_id) DO UPDATE
      SET office = EXCLUDED.office, appointed_by = EXCLUDED.appointed_by, appointed_at = now()
      WHERE app.tenant_officer.office <> EXCLUDED.office;
  ELSE
    DELETE FROM app.tenant_officer o WHERE o.tenant_id = NEW.tenant_id AND o.user_id = NEW.user_id;
  END IF;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev, ''), true);
  RETURN NULL;
END $$;
CREATE TRIGGER membership_sync_officer AFTER INSERT OR UPDATE OF role ON app.membership
  FOR EACH ROW EXECUTE FUNCTION app.membership_sync_officer();

-- 팀을 지우면 그 팀장은 플래너로(이끄는 팀 없는 팀장을 남기지 않는다)
CREATE FUNCTION app.team_demote_leader() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_prev text := current_setting('app.tenant_id', true);
BEGIN
  PERFORM set_config('app.tenant_id', OLD.tenant_id::text, true);
  UPDATE app.membership m SET role = 'planner'
   WHERE m.tenant_id = OLD.tenant_id AND m.user_id = OLD.leader_user_id AND m.role = 'team_lead';
  PERFORM set_config('app.tenant_id', COALESCE(v_prev, ''), true);
  RETURN NULL;
END $$;
CREATE TRIGGER team_demote_leader AFTER DELETE ON app.team
  FOR EACH ROW WHEN (OLD.leader_user_id IS NOT NULL) EXECUTE FUNCTION app.team_demote_leader();

-- ───────── RLS·정책 ─────────
ALTER TABLE app.tenant_join_code ENABLE ROW LEVEL SECURITY; ALTER TABLE app.tenant_join_code FORCE ROW LEVEL SECURITY;
ALTER TABLE app.team             ENABLE ROW LEVEL SECURITY; ALTER TABLE app.team             FORCE ROW LEVEL SECURITY;
ALTER TABLE app.tenant_officer   ENABLE ROW LEVEL SECURITY; ALTER TABLE app.tenant_officer   FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.tenant_join_code
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.team
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.tenant_officer
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

-- 조직 코드: 보조는 못 본다(시트), 다시 발급은 대표만이고 발급한 사람은 자기 자신으로만 남긴다
CREATE POLICY code_read ON app.tenant_join_code AS RESTRICTIVE FOR SELECT TO bz_app
  USING (app.current_role() IN ('owner','admin','team_lead','planner'));
CREATE POLICY owner_insert ON app.tenant_join_code AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.current_role() = 'owner' AND rotated_by = app.current_user_id());
CREATE POLICY owner_rotate ON app.tenant_join_code AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.current_role() = 'owner')
  WITH CHECK (app.current_role() = 'owner' AND rotated_by = app.current_user_id());
-- 로그인 전 코드 조회(app.join_tenant_of 전용): 그 함수가 트랜잭션 로컬로 건 코드와 같은 행 하나만 보인다(0002 초대 조회와 같은 방식)
CREATE POLICY code_lookup ON app.tenant_join_code FOR SELECT TO bz_owner
  USING (code = NULLIF(current_setting('app.join_code', true), ''));

-- 팀: 만들기·지우기는 대표·관리자(만들 때 팀장 없이), 이름·설명은 팀장도 자기 팀만
CREATE POLICY team_manage_ins ON app.team AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.current_role() IN ('owner','admin') AND leader_user_id IS NULL);
CREATE POLICY team_manage_del ON app.team AS RESTRICTIVE FOR DELETE TO bz_app
  USING (app.current_role() IN ('owner','admin'));
CREATE POLICY team_update ON app.team AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.current_role() IN ('owner','admin')
         OR (app.current_role() = 'team_lead' AND leader_user_id = app.current_user_id()))
  WITH CHECK (app.current_role() IN ('owner','admin')
              OR (app.current_role() = 'team_lead' AND leader_user_id = app.current_user_id()));

-- 승인할 사람은 승인 대기자의 이름·이메일을 본다(대표·관리자는 전체, 팀장은 자기 팀으로 신청한 사람만)
CREATE POLICY join_applicant_read ON app.app_user FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.membership m
           WHERE m.user_id = app_user.id AND m.tenant_id = app.current_tenant() AND m.status = 'pending'
             AND (app.current_role() IN ('owner','admin')
                  OR (app.current_role() = 'team_lead' AND m.team_id IS NOT NULL AND EXISTS (
                        SELECT 1 FROM app.team t WHERE t.id = m.team_id AND t.leader_user_id = app.current_user_id())))));
-- 참여 신청 화면의 상위자 고르기(app.join_team_members): DEFINER 함수가 건 그 조직의 활성 구성원 이름만
CREATE POLICY definer_member_read ON app.app_user FOR SELECT TO bz_owner USING (
  EXISTS (SELECT 1 FROM app.membership m WHERE m.user_id = app_user.id AND m.tenant_id = app.current_tenant()
          AND m.status = 'active'));

GRANT SELECT, INSERT (tenant_id, code, rotated_by), UPDATE (code, rotated_by, rotated_at) ON app.tenant_join_code TO bz_app;
GRANT SELECT, INSERT (tenant_id, name, description), UPDATE (name, description), DELETE ON app.team TO bz_app;
GRANT SELECT ON app.tenant_officer TO bz_app;
GRANT SELECT ON app.team, app.tenant_officer TO bz_jobs;

-- ───────── 함수: 가입·참여·승인·배치·임명 ─────────
-- 거부 이유를 구분해 내지 않는 곳(코드 조회)은 P0001 하나로, 권한 위반은 42501.

-- 코드 → 조직 id(내부용, EXECUTE 없음). 조직 상태 확인은 부르는 쪽이 컨텍스트를 건 뒤에 한다
CREATE FUNCTION app.join_tenant_of(p_code text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_tenant uuid;
BEGIN
  PERFORM set_config('app.join_code', COALESCE(p_code, ''), true);
  SELECT c.tenant_id INTO v_tenant FROM app.tenant_join_code c WHERE c.code = p_code;
  PERFORM set_config('app.join_code', '', true);
  RETURN v_tenant;
END $$;

-- 참여 신청 행 넣기(내부용). 처음이면 새로, 거절·이탈(left)했던 사람은 다시 승인 대기로, 이미 대기면 고른 팀·상위자만 바꾼다
CREATE FUNCTION app.join_put_pending(p_tenant uuid, p_user uuid, p_team uuid, p_parent uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_mid uuid;
BEGIN
  PERFORM app.org_lock(p_tenant);
  IF p_parent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = p_tenant
                                            AND m.user_id = p_parent AND m.status = 'active') THEN
    RAISE EXCEPTION 'join request not acceptable';
  END IF;
  -- 같은 사람의 첫 신청 두 건이 동시에 와도 두 번째는 순차 재신청처럼 처리한다(ON CONFLICT 가 기존 행을 잠근다)
  INSERT INTO app.membership AS m (tenant_id, user_id, role, status, team_id, parent_user_id, requested_at)
  VALUES (p_tenant, p_user, 'planner', 'pending', p_team, p_parent, now())
  ON CONFLICT (tenant_id, user_id) DO UPDATE
     SET role = 'planner', status = 'pending', left_at = NULL, team_id = EXCLUDED.team_id,
         parent_user_id = EXCLUDED.parent_user_id,
         -- 거절·이탈 뒤 다시 신청하면 새 신청 시각, 대기 중에 팀만 바꾸면 순서는 그대로
         requested_at = CASE WHEN m.status = 'left' THEN now() ELSE m.requested_at END
   WHERE m.status IN ('left','pending')
  RETURNING m.id INTO v_mid;
  IF v_mid IS NULL THEN
    RAISE EXCEPTION 'join request not acceptable';   -- 이미 구성원·초대됨·정지
  END IF;
END $$;

-- 조직 만들기 가입: 사람 + 조직(kind=org) + 대표 + 조직 코드. 코드는 API 가 만들어 넘기고 겹치면(23505) 새 코드로 다시 부른다
CREATE FUNCTION app.signup_org(p_email citext, p_password_hash text, p_name text, p_org_name text, p_code text)
RETURNS TABLE (user_id uuid, tenant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := gen_random_uuid(); v_tenant uuid := gen_random_uuid();
BEGIN
  IF NULLIF(current_setting('app.tenant_id', true), '') IS NOT NULL
     OR NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'signup_org must run without tenant/user context';
  END IF;
  IF char_length(btrim(COALESCE(p_org_name, ''))) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'invalid organization name' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true),
          set_config('app.user_id', v_user::text, true),
          set_config('app.role', 'owner', true);
  INSERT INTO app.app_user (id, email, password_hash, name) VALUES (v_user, p_email, p_password_hash, p_name);
  INSERT INTO app.tenant (id, kind, name) VALUES (v_tenant, 'org', btrim(p_org_name));
  INSERT INTO app.membership (tenant_id, user_id, role, status, joined_at) VALUES (v_tenant, v_user, 'owner', 'active', now());
  INSERT INTO app.tenant_join_code (tenant_id, code, rotated_by) VALUES (v_tenant, p_code, v_user);
  PERFORM set_config('app.tenant_id', '', true), set_config('app.user_id', '', true), set_config('app.role', '', true);
  RETURN QUERY SELECT v_user, v_tenant;
END $$;

-- 로그인 전 코드 미리보기: 조직 이름과 팀 목록(첫 줄은 팀 없음). 없는 코드·활동 중이 아닌 조직이면 빈 결과
CREATE FUNCTION app.join_preview(p_code text)
RETURNS TABLE (tenant_id uuid, tenant_name text, team_id uuid, team_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_tenant uuid; v_name text;
BEGIN
  IF app.current_tenant() IS NOT NULL THEN
    RAISE EXCEPTION 'join_preview must run without tenant context';
  END IF;
  v_tenant := app.join_tenant_of(p_code);
  IF v_tenant IS NULL THEN RETURN; END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true);
  SELECT t.name INTO v_name FROM app.tenant t WHERE t.id = v_tenant AND t.status = 'active' AND t.kind = 'org';
  IF v_name IS NOT NULL THEN
    RETURN QUERY
      SELECT v_tenant, v_name, NULL::uuid, NULL::text
      UNION ALL
      SELECT v_tenant, v_name, tm.id, tm.name FROM app.team tm WHERE tm.tenant_id = v_tenant
      ORDER BY 4 NULLS FIRST;
  END IF;
  PERFORM set_config('app.tenant_id', '', true);
END $$;

-- 참여 신청 화면의 상위자 후보: 그 팀(없으면 조직 전체)의 활성 구성원 이름만. 이메일·연락처는 주지 않는다
CREATE FUNCTION app.join_team_members(p_code text, p_team uuid)
RETURNS TABLE (user_id uuid, name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_tenant uuid;
BEGIN
  IF app.current_tenant() IS NOT NULL THEN
    RAISE EXCEPTION 'join_team_members must run without tenant context';
  END IF;
  v_tenant := app.join_tenant_of(p_code);
  IF v_tenant IS NULL THEN RETURN; END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true);
  IF EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = v_tenant AND t.status = 'active' AND t.kind = 'org') THEN
    RETURN QUERY
      SELECT m.user_id, u.name FROM app.membership m JOIN app.app_user u ON u.id = m.user_id
       WHERE m.tenant_id = v_tenant AND m.status = 'active' AND (p_team IS NULL OR m.team_id = p_team)
       ORDER BY u.name;
  END IF;
  PERFORM set_config('app.tenant_id', '', true);
END $$;

-- 조직 참여 가입: 사람 + 승인 대기 구성원. 개인 조직은 만들지 않는다
CREATE FUNCTION app.signup_join(p_email citext, p_password_hash text, p_name text, p_code text, p_team uuid, p_parent uuid)
RETURNS TABLE (user_id uuid, tenant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := gen_random_uuid(); v_tenant uuid;
BEGIN
  IF NULLIF(current_setting('app.tenant_id', true), '') IS NOT NULL
     OR NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'signup_join must run without tenant/user context';
  END IF;
  v_tenant := app.join_tenant_of(p_code);
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'join request not acceptable'; END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true),
          set_config('app.user_id', v_user::text, true),
          set_config('app.role', '', true);
  IF NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = v_tenant AND t.status = 'active' AND t.kind = 'org') THEN
    RAISE EXCEPTION 'join request not acceptable';
  END IF;
  INSERT INTO app.app_user (id, email, password_hash, name) VALUES (v_user, p_email, p_password_hash, p_name);
  PERFORM app.join_put_pending(v_tenant, v_user, p_team, p_parent);
  PERFORM set_config('app.tenant_id', '', true), set_config('app.user_id', '', true);
  RETURN QUERY SELECT v_user, v_tenant;
END $$;

-- 이미 가입한 사람의 참여 신청(로그인한 본인, 사용자 컨텍스트만)
CREATE FUNCTION app.request_join(p_code text, p_team uuid, p_parent uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); v_tenant uuid;
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN
    RAISE EXCEPTION 'request_join requires user context only';
  END IF;
  v_tenant := app.join_tenant_of(p_code);
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'join request not acceptable'; END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true), set_config('app.role', '', true);
  IF NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = v_tenant AND t.status = 'active' AND t.kind = 'org')
     OR NOT EXISTS (SELECT 1 FROM app.app_user u WHERE u.id = v_user AND u.status = 'active') THEN
    RAISE EXCEPTION 'join request not acceptable';
  END IF;
  PERFORM app.join_put_pending(v_tenant, v_user, p_team, p_parent);
  PERFORM set_config('app.tenant_id', '', true);
  RETURN v_tenant;
END $$;

-- 호출자(테넌트 컨텍스트의 사용자)의 실제 역할과 이끄는 팀. 컨텍스트의 role 만 믿지 않는다(0002 대리 접속 승인과 같은 이유)
CREATE FUNCTION app.org_actor(OUT v_role text, OUT v_led uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF app.current_tenant() IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'tenant context required' USING ERRCODE = '42501';
  END IF;
  SELECT m.role::text INTO v_role FROM app.membership m
   WHERE m.tenant_id = app.current_tenant() AND m.user_id = app.current_user_id() AND m.status = 'active';
  SELECT t.id INTO v_led FROM app.team t
   WHERE t.tenant_id = app.current_tenant() AND t.leader_user_id = app.current_user_id();
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'not an active member' USING ERRCODE = '42501';
  END IF;
END $$;

-- 승인: 대표는 관리자까지, 관리자·팀장은 플래너·보조. 팀장은 자기 팀으로 신청한 사람만 자기 팀으로(도메인 approval.ts 와 같다).
-- 상위자: 넘겨준 값 > (신청한 팀 그대로면) 가입자가 고른 상위자 > 그 팀 팀장 > (팀이 없고 활성 대표가 1명이면) 대표.
-- 대표가 여럿이면 누구 아래인지 정할 수 없어 최상위로 둔다. 비활성이 된 상위자는 쓰지 않는다(넘겨준 값이면 23514)
CREATE FUNCTION app.approve_join(p_user uuid, p_role app.tenant_role, p_team uuid, p_parent uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a record; v_m app.membership%ROWTYPE; v_parent uuid;
BEGIN
  PERFORM app.org_lock(app.current_tenant());
  -- 잠금 순서는 팀 → 구성원(appoint_team_lead 와 같다). 관련 팀(넘긴 팀, 신청한 팀, 내가 이끄는 팀)을 먼저 공유 잠금해
  -- 팀장 교체와 앞뒤를 정한다. 그래야 승인 권한과 기본 상위자(팀장)가 교체 전이든 후든 한쪽 상태로 맞는다
  PERFORM 1 FROM app.team t
   WHERE t.tenant_id = app.current_tenant()
     AND (t.id = p_team OR t.leader_user_id = app.current_user_id()
          OR t.id = (SELECT m.team_id FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id = p_user))
   ORDER BY t.id FOR SHARE;
  SELECT * INTO a FROM app.org_actor();   -- 잠근 뒤에 읽는다(교체가 먼저 커밋됐으면 새 상태)
  SELECT * INTO v_m FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id = p_user FOR UPDATE;
  IF v_m.id IS NULL OR v_m.status <> 'pending' THEN
    RAISE EXCEPTION 'join request not found';
  END IF;
  IF p_user = app.current_user_id()
     OR NOT ((a.v_role = 'owner' AND p_role IN ('admin','planner','assistant'))
             OR (a.v_role IN ('admin','team_lead') AND p_role IN ('planner','assistant')))
     OR (a.v_role = 'team_lead' AND (a.v_led IS NULL OR v_m.team_id IS DISTINCT FROM a.v_led OR p_team IS DISTINCT FROM a.v_led)) THEN
    RAISE EXCEPTION 'not permitted to approve this request' USING ERRCODE = '42501';
  END IF;
  IF p_parent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = app.current_tenant()
                                            AND m.user_id = p_parent AND m.status = 'active') THEN
    RAISE EXCEPTION 'parent must be an active member' USING ERRCODE = '23514';
  END IF;
  v_parent := p_parent;
  IF v_parent IS NULL AND p_team IS NOT DISTINCT FROM v_m.team_id THEN
    SELECT m.user_id INTO v_parent FROM app.membership m WHERE m.tenant_id = app.current_tenant()
       AND m.user_id = v_m.parent_user_id AND m.status = 'active';
  END IF;
  IF v_parent IS NULL AND p_team IS NOT NULL THEN
    SELECT t.leader_user_id INTO v_parent FROM app.team t WHERE t.tenant_id = app.current_tenant() AND t.id = p_team;
  END IF;
  IF v_parent IS NULL AND p_team IS NULL THEN
    SELECT CASE WHEN count(*) = 1 THEN (array_agg(m.user_id))[1] END INTO v_parent FROM app.membership m
     WHERE m.tenant_id = app.current_tenant() AND m.role = 'owner' AND m.status = 'active';
  END IF;
  UPDATE app.membership
     SET role = p_role, status = 'active', joined_at = now(), left_at = NULL, team_id = p_team,
         parent_user_id = NULLIF(v_parent, p_user)
   WHERE id = v_m.id;
END $$;

CREATE FUNCTION app.reject_join(p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a record; v_m app.membership%ROWTYPE;
BEGIN
  PERFORM app.org_lock(app.current_tenant());
  SELECT * INTO a FROM app.org_actor();
  SELECT * INTO v_m FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id = p_user FOR UPDATE;
  IF v_m.id IS NULL OR v_m.status <> 'pending' THEN
    RAISE EXCEPTION 'join request not found';
  END IF;
  IF NOT (a.v_role IN ('owner','admin')
          OR (a.v_role = 'team_lead' AND a.v_led IS NOT NULL AND v_m.team_id IS NOT DISTINCT FROM a.v_led)) THEN
    RAISE EXCEPTION 'not permitted to reject this request' USING ERRCODE = '42501';
  END IF;
  UPDATE app.membership SET status = 'left', left_at = now() WHERE id = v_m.id;
END $$;

-- 배치(팀·상위자 바꾸기): 대표·관리자는 전체(관리자는 대표 제외), 팀장은 자기 팀 안에서만(자기 자신 제외).
-- 팀장을 다른 팀으로 옮기는 일은 임명(app.appoint_team_lead)으로만
CREATE FUNCTION app.place_member(p_user uuid, p_team uuid, p_parent uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a record; v_m app.membership%ROWTYPE; v_leads uuid;
BEGIN
  PERFORM app.org_lock(app.current_tenant());
  SELECT * INTO a FROM app.org_actor();
  SELECT * INTO v_m FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id = p_user FOR UPDATE;
  IF v_m.id IS NULL OR v_m.status <> 'active' THEN
    RAISE EXCEPTION 'member not found';
  END IF;
  IF NOT ((a.v_role = 'owner')
          OR (a.v_role = 'admin' AND v_m.role <> 'owner')
          OR (a.v_role = 'team_lead' AND p_user <> app.current_user_id() AND a.v_led IS NOT NULL
              AND v_m.team_id IS NOT DISTINCT FROM a.v_led AND p_team IS NOT DISTINCT FROM a.v_led)) THEN
    RAISE EXCEPTION 'not permitted to place this member' USING ERRCODE = '42501';
  END IF;
  SELECT t.id INTO v_leads FROM app.team t WHERE t.tenant_id = app.current_tenant() AND t.leader_user_id = p_user;
  IF v_leads IS NOT NULL AND p_team IS DISTINCT FROM v_leads THEN
    RAISE EXCEPTION 'a team lead moves only by appointment' USING ERRCODE = '42501';
  END IF;
  IF p_parent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = app.current_tenant()
                                            AND m.user_id = p_parent AND m.status = 'active') THEN
    RAISE EXCEPTION 'parent must be an active member' USING ERRCODE = '23514';
  END IF;
  UPDATE app.membership SET team_id = p_team, parent_user_id = p_parent WHERE id = v_m.id;
END $$;

-- 팀장 임명·해제(대표만). 새 팀장은 그 팀 소속이 되고, 이전 팀장은 플래너로. 대표·관리자는 팀장이 될 수 없다(역할은 하나).
-- 임명하면 그 팀 팀원이 새 팀장 아래로 들어간다(2026-12-11 결정)
CREATE FUNCTION app.appoint_team_lead(p_team uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a record; v_prev uuid; v_found boolean; v_up uuid;
BEGIN
  PERFORM app.org_lock(app.current_tenant());
  SELECT * INTO a FROM app.org_actor();
  IF a.v_role <> 'owner' THEN
    RAISE EXCEPTION 'only an owner appoints team leads' USING ERRCODE = '42501';
  END IF;
  SELECT true, t.leader_user_id INTO v_found, v_prev FROM app.team t
   WHERE t.tenant_id = app.current_tenant() AND t.id = p_team FOR UPDATE;
  IF v_found IS NULL THEN
    RAISE EXCEPTION 'team not found';
  END IF;
  -- 잠금 순서: 팀 → 구성원(사람 id 순). 직책 변경(set_officer)도 팀을 먼저 잠근다. 후보 자격은 잠근 뒤에 본다
  PERFORM 1 FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id IN (v_prev, p_user)
    ORDER BY m.user_id FOR UPDATE;
  IF p_user IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id = p_user
          AND m.status = 'active' AND m.role IN ('planner','assistant','team_lead')) THEN
    RAISE EXCEPTION 'team lead must be an active planner, assistant or team lead' USING ERRCODE = '42501';
  END IF;
  -- 다른 팀을 이끄는 사람이면 UNIQUE(tenant_id, leader_user_id) 가 23505 로 막는다
  UPDATE app.team SET leader_user_id = p_user WHERE tenant_id = app.current_tenant() AND id = p_team;
  IF v_prev IS NOT NULL AND v_prev IS DISTINCT FROM p_user THEN
    UPDATE app.membership SET role = 'planner'
     WHERE tenant_id = app.current_tenant() AND user_id = v_prev AND role = 'team_lead';
  END IF;
  IF p_user IS NULL THEN
    RETURN;
  END IF;
  -- 새 팀장의 상위자는 팀 밖에서 가장 가까운 윗사람. 팀원 아래에 두면 아래 재배치에서 순환이 된다
  SELECT m.parent_user_id INTO v_up FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id = p_user;
  FOR i IN 1..1000 LOOP
    EXIT WHEN v_up IS NULL OR NOT EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = app.current_tenant()
                                            AND m.user_id = v_up AND m.team_id = p_team);
    SELECT m.parent_user_id INTO v_up FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id = v_up;
  END LOOP;
  UPDATE app.membership SET role = 'team_lead', team_id = p_team, parent_user_id = v_up
   WHERE tenant_id = app.current_tenant() AND user_id = p_user;
  -- 그 팀의 플래너·보조 중 상위자가 없거나, 이전 팀장이거나, 팀 밖 사람인 사람은 새 팀장 아래로.
  -- 팀 안에서 이미 다른 팀원 아래에 있는 사람(팀 안 하이어라키)은 그대로 둔다. 새 팀장의 윗사람은 순환이라 뺀다
  UPDATE app.membership m SET parent_user_id = p_user
   WHERE m.tenant_id = app.current_tenant() AND m.team_id = p_team AND m.user_id <> p_user
     AND m.status = 'active' AND m.role IN ('planner','assistant')
     AND (m.parent_user_id IS NULL OR m.parent_user_id = v_prev
          OR NOT EXISTS (SELECT 1 FROM app.membership p WHERE p.tenant_id = m.tenant_id
                           AND p.user_id = m.parent_user_id AND p.team_id = p_team))
     AND m.user_id NOT IN (
       WITH RECURSIVE up(uid, depth) AS (
         SELECT v_up, 1 WHERE v_up IS NOT NULL
         UNION ALL
         SELECT x.parent_user_id, up.depth + 1 FROM app.membership x
           JOIN up ON x.tenant_id = app.current_tenant() AND x.user_id = up.uid
          WHERE x.parent_user_id IS NOT NULL AND up.depth < 1000)
       SELECT uid FROM up);
END $$;

-- 직책 임명·해임(대표만): 'owner'·'admin' 또는 NULL(해임 → 플래너). 자기 자신은 바꾸지 못하고, 활성 대표는 늘 1명 이상(제약 트리거).
-- 팀장을 직책으로 올리면 팀장 자리를 비운다. 대표는 상위자가 없다(membership_owner_root)
CREATE FUNCTION app.set_officer(p_user uuid, p_office text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a record; v_m app.membership%ROWTYPE;
BEGIN
  PERFORM app.org_lock(app.current_tenant());
  SELECT * INTO a FROM app.org_actor();
  IF a.v_role <> 'owner' THEN
    RAISE EXCEPTION 'only an owner appoints officers' USING ERRCODE = '42501';
  END IF;
  IF p_office IS NOT NULL AND p_office NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'unknown office' USING ERRCODE = '22023';
  END IF;
  IF p_user = app.current_user_id() THEN
    RAISE EXCEPTION 'cannot change own office' USING ERRCODE = '42501';
  END IF;
  -- 팀장 임명과 같은 잠금 순서(팀 → 구성원). 반대로 잡으면 이전 팀장 교체와 승진이 서로를 기다린다
  PERFORM 1 FROM app.team t WHERE t.tenant_id = app.current_tenant() AND t.leader_user_id = p_user FOR UPDATE;
  SELECT * INTO v_m FROM app.membership m WHERE m.tenant_id = app.current_tenant() AND m.user_id = p_user FOR UPDATE;
  IF v_m.id IS NULL OR v_m.status <> 'active' THEN
    RAISE EXCEPTION 'member not found';
  END IF;
  IF v_m.role = 'team_lead' AND p_office IS NOT NULL THEN
    UPDATE app.team SET leader_user_id = NULL WHERE tenant_id = app.current_tenant() AND leader_user_id = p_user;
  END IF;
  UPDATE app.membership
     SET role = COALESCE(p_office, CASE WHEN v_m.role IN ('owner','admin') THEN 'planner' ELSE v_m.role::text END)::app.tenant_role,
         parent_user_id = CASE WHEN p_office = 'owner' THEN NULL ELSE parent_user_id END
   WHERE id = v_m.id;
END $$;

-- 본인의 승인 대기 신청(사용자 컨텍스트). 승인 전에는 조직·팀 행을 읽을 수 없어(member_read·tenant_isolation) 이름만 여기서 준다
CREATE FUNCTION app.my_join_requests()
RETURNS TABLE (tenant_id uuid, tenant_name text, team_name text, requested_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r record;
BEGIN
  IF app.current_user_id() IS NULL OR app.current_tenant() IS NOT NULL THEN
    RAISE EXCEPTION 'my_join_requests requires user context only';
  END IF;
  FOR r IN SELECT m.tenant_id, m.team_id, COALESCE(m.requested_at, m.created_at) AS at FROM app.membership m
            WHERE m.user_id = app.current_user_id() AND m.status = 'pending' ORDER BY 3 LOOP
    PERFORM set_config('app.tenant_id', r.tenant_id::text, true);
    RETURN QUERY SELECT t.id, t.name, (SELECT tm.name FROM app.team tm WHERE tm.id = r.team_id), r.at
                   FROM app.tenant t WHERE t.id = r.tenant_id;
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
END $$;

-- 0002 초대 수락 + 승인 대기(pending) 행. 이메일·토큰·만료·한 번만 쓰기 검사는 그대로
CREATE OR REPLACE FUNCTION app.accept_invitation(p_token_hash bytea)
RETURNS TABLE (tenant_id uuid, membership_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); v_inv app.invitation%ROWTYPE; v_email app.app_user.email%TYPE;
        v_mid uuid; v_status text;
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN
    RAISE EXCEPTION 'accept_invitation requires user context only';
  END IF;
  PERFORM set_config('app.invite_token_hash', encode(p_token_hash, 'hex'), true);
  SELECT * INTO v_inv FROM app.invitation i WHERE i.token_hash = p_token_hash;   -- 잠금은 아래 조건부 UPDATE가 맡는다
  PERFORM set_config('app.invite_token_hash', '', true);
  SELECT u.email INTO v_email FROM app.app_user u WHERE u.id = v_user AND u.status = 'active';
  IF v_inv.id IS NULL OR v_inv.accepted_at IS NOT NULL OR v_inv.expires_at <= now()
     OR v_email IS NULL OR lower(v_inv.email::text) <> lower(v_email::text) THEN  -- citext 연산자는 search_path 밖(public)이라 명시
    RAISE EXCEPTION 'invitation not acceptable';
  END IF;
  -- 이 테넌트 행에만 쓰도록 컨텍스트를 건다(FORCE RLS가 bz_owner에도 걸림). role은 비워 둔다.
  PERFORM set_config('app.tenant_id', v_inv.tenant_id::text, true), set_config('app.role', '', true);
  IF NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = v_inv.tenant_id AND t.status = 'active') THEN
    RAISE EXCEPTION 'invitation not acceptable';
  END IF;
  PERFORM app.org_lock(v_inv.tenant_id);
  SELECT m.id, m.status INTO v_mid, v_status FROM app.membership m
   WHERE m.tenant_id = v_inv.tenant_id AND m.user_id = v_user FOR UPDATE;
  IF v_mid IS NULL THEN
    INSERT INTO app.membership (tenant_id, user_id, role, status, invited_by, joined_at)
    VALUES (v_inv.tenant_id, v_user, v_inv.role, 'active', v_inv.created_by, now()) RETURNING id INTO v_mid;
  ELSIF v_status IN ('invited','left','pending') THEN
    -- 코드로 먼저 신청(pending)한 사람도 유효한 초대로 바로 들어온다. 역할은 초대의 것, 신청 때 고른 팀·상위자는 그대로 둔다
    UPDATE app.membership SET role = v_inv.role, status = 'active', joined_at = now(), left_at = NULL,
                              invited_by = v_inv.created_by
     WHERE id = v_mid;
  ELSE
    RAISE EXCEPTION 'invitation not acceptable';   -- 이미 active·suspended
  END IF;
  -- 동시 수락 경합: 먼저 커밋한 쪽만 accepted_at을 채운다. 0행이면 전체 롤백.
  UPDATE app.invitation SET accepted_at = now() WHERE id = v_inv.id AND accepted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invitation not acceptable';
  END IF;
  PERFORM set_config('app.tenant_id', '', true);
  RETURN QUERY SELECT v_inv.tenant_id, v_mid;
END $$;

-- 0055 쿠폰 수령 자격 + 팀장(팀장은 플래너 업무를 그대로 한다)
CREATE OR REPLACE FUNCTION app.coupon_member_ok(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM app.membership m JOIN app.app_user u ON u.id = m.user_id
                  WHERE m.tenant_id = p_tenant AND m.user_id = p_user AND m.status = 'active'
                    AND m.role IN ('owner', 'admin', 'team_lead', 'planner') AND u.status = 'active')
$$;

-- ───────── ⑥ 권한 이름·팀장 시드 ─────────
INSERT INTO ref.permission (name, sensitive, mfa) VALUES
  ('join_code.read', false, false), ('join_code.rotate', false, false), ('team.manage', false, false),
  ('team.update', false, false), ('team.lead.appoint', false, false), ('member.approve', false, false),
  ('member.place', false, false);
INSERT INTO ref.role_permission (role, permission)
SELECT 'owner'::app.tenant_role, x FROM unnest(ARRAY['join_code.read','join_code.rotate','team.manage','team.update',
  'team.lead.appoint','member.approve','member.place']) x
UNION ALL
SELECT 'admin'::app.tenant_role, x FROM unnest(ARRAY['join_code.read','team.manage','team.update','member.approve','member.place']) x
UNION ALL
SELECT 'planner'::app.tenant_role, 'join_code.read'
UNION ALL
-- 팀장 = 플래너 권한 + 자기 팀 관리(범위는 함수·정책이 본다)
SELECT 'team_lead'::app.tenant_role, rp.permission FROM ref.role_permission rp WHERE rp.role = 'planner'
UNION ALL
SELECT 'team_lead'::app.tenant_role, x FROM unnest(ARRAY['join_code.read','team.update','member.approve','member.place']) x;

INSERT INTO audit.action_code (code, description) VALUES
  ('join_request', '조직 참여 신청'), ('join_approve', '조직 참여 승인'), ('join_reject', '조직 참여 거절'),
  ('join_code_rotate', '조직 코드 다시 발급'), ('team_change', '팀 만들기·고치기·지우기'),
  ('team_lead_appoint', '팀장 임명·해제'), ('member_place', '구성원 팀·상위자 바꾸기'), ('officer_change', '대표·관리자 임명·해임');

-- ───────── 소유자·EXECUTE ─────────
ALTER TABLE app.tenant_join_code OWNER TO bz_owner;
ALTER TABLE app.team OWNER TO bz_owner;
ALTER TABLE app.tenant_officer OWNER TO bz_owner;
DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION app.org_lock(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.org_lock(uuid) TO bz_app;   -- 팀 삭제(API 의 DELETE)도 먼저 잡는다
REVOKE EXECUTE ON FUNCTION app.membership_parent_check(), app.membership_keeps_owner(), app.membership_sync_officer(),
  app.team_demote_leader(), app.join_tenant_of(text), app.join_put_pending(uuid, uuid, uuid, uuid),
  app.signup_org(citext, text, text, text, text), app.join_preview(text), app.join_team_members(text, uuid),
  app.signup_join(citext, text, text, text, uuid, uuid), app.request_join(text, uuid, uuid), app.my_join_requests(), app.org_actor(),
  app.approve_join(uuid, app.tenant_role, uuid, uuid), app.reject_join(uuid), app.place_member(uuid, uuid, uuid),
  app.appoint_team_lead(uuid, uuid), app.set_officer(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.signup_org(citext, text, text, text, text), app.join_preview(text),
  app.join_team_members(text, uuid), app.signup_join(citext, text, text, text, uuid, uuid),
  app.request_join(text, uuid, uuid), app.my_join_requests(), app.approve_join(uuid, app.tenant_role, uuid, uuid), app.reject_join(uuid),
  app.place_member(uuid, uuid, uuid), app.appoint_team_lead(uuid, uuid), app.set_officer(uuid, text) TO bz_app;
