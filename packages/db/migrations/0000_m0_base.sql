-- M0 base: 확장·스키마·DB 역할·헬퍼·enc_blob 도메인·ENUM (schema.md §3-0)
-- 전진 수정만 허용: 적용된 이 파일은 고치지 않는다(러너가 체크섬으로 거부). 변경은 새 번호 파일로.
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- digest(): 감사 해시 체인
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- 이름 부분 검색
CREATE SCHEMA ref;
CREATE SCHEMA app;
CREATE SCHEMA audit;

-- DB 역할 (BYPASSRLS 금지). 역할은 클러스터 전역이라 다른 DB·재구축에서 이미 있을 수 있다 → 없을 때만 만든다.
-- 비밀번호는 마이그레이션에 두지 않는다(DB1: 접속 정보는 시크릿으로 주입).
DO $$
DECLARE r record; bad text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('bz_owner',    false),   -- 모든 객체 소유, 마이그레이션 전용 (NOLOGIN)
      ('bz_app',      true),    -- 웹 API
      ('bz_crypto',   true),    -- 민감 경로(modules/sensitive) 전용 풀. 유일하게 암호문·data_key_wrap SELECT
      ('bz_jobs',     true),    -- 배치. 테넌트별로 컨텍스트 설정 후 처리
      ('bz_operator', true)     -- 운영자 콘솔 API. 고객·청구 테이블 권한 없음
    ) AS v(name, login)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r.name) THEN
      EXECUTE format('CREATE ROLE %I %s NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB',
                     r.name, CASE WHEN r.login THEN 'LOGIN' ELSE 'NOLOGIN' END);
    END IF;
    -- 이미 있던 역할이면 속성이 설계와 같은지 확인하고, 다르면 멈춘다(조용히 넘어가면 DB3 '역할은 SQL로 재현' 위반).
    -- 고치지 않고 멈추는 이유: SUPERUSER 회수 등은 슈퍼유저 권한이 필요하고, 누가 왜 바꿨는지 사람이 봐야 한다.
    SELECT string_agg(x, ', ') INTO bad FROM (
      SELECT 'SUPERUSER' x FROM pg_roles WHERE rolname = r.name AND rolsuper
      UNION ALL SELECT 'BYPASSRLS' FROM pg_roles WHERE rolname = r.name AND rolbypassrls
      UNION ALL SELECT 'CREATEROLE' FROM pg_roles WHERE rolname = r.name AND rolcreaterole
      UNION ALL SELECT 'CREATEDB' FROM pg_roles WHERE rolname = r.name AND rolcreatedb
      UNION ALL SELECT CASE WHEN r.login THEN 'NOLOGIN' ELSE 'LOGIN' END FROM pg_roles
                WHERE rolname = r.name AND rolcanlogin <> r.login
      UNION ALL SELECT 'member of ' || g.rolname FROM pg_auth_members m
                JOIN pg_roles g ON g.oid = m.roleid JOIN pg_roles u ON u.oid = m.member WHERE u.rolname = r.name
    ) t;
    IF bad IS NOT NULL THEN
      RAISE EXCEPTION 'existing role % has unexpected attributes: %', r.name, bad;
    END IF;
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA ref, app, audit TO bz_app, bz_crypto, bz_jobs, bz_operator;

CREATE FUNCTION app.current_tenant() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app.current_user_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app.current_role() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.role', true), '') $$;

CREATE FUNCTION app.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

CREATE DOMAIN app.enc_blob AS bytea
  CHECK (octet_length(VALUE) >= 49 AND substring(VALUE FROM 1 FOR 2) = '\x425a'::bytea);

-- 시스템 상태 ENUM
CREATE TYPE app.insurance_line AS ENUM ('non_life','life','pet','liability');
CREATE TYPE app.tenant_role    AS ENUM ('owner','admin','planner','assistant');
CREATE TYPE app.claim_status   AS ENUM ('draft','awaiting_signature','signed','document_ready',
                                        'sending','sent','partially_failed','failed','canceled');
CREATE TYPE app.target_status  AS ENUM ('pending','document_ready','queued','sending','delivered','failed','canceled');
CREATE TYPE app.fax_status     AS ENUM ('queued','submitting','submitted','sending','delivered',
                                        'failed','cancel_requested','canceled');
CREATE TYPE app.sigreq_status  AS ENUM ('pending','opened','submitted','expired','revoked','locked');
CREATE TYPE app.party_role     AS ENUM ('insured','guardian_father','guardian_mother','contractor',
                                        'beneficiary','reward_recipient','claimant','account_holder','vet');
CREATE TYPE app.file_purpose   AS ENUM ('claim_attachment','claim_document','policy_certificate',
                                        'consent_evidence','id_card','signature_image','excel_import','thumbnail');
CREATE TYPE app.usage_kind     AS ENUM ('fax_page','sms','lms','alimtalk','storage_gb_day','ocr_page');
