-- M9 보험사 팩스 접수 방식 (D-053 T2-3, FN-041·065, D-052 ⑤): ref.insurer_line에 claim_fax_mode·call_center_phone을 더한다.
--  · claim_fax_mode: fixed(고정번호) | customer_issued(고객이 가상팩스 발급) | online_only(팩스 접수 없음) | unknown(확인 전). 기본 unknown
--  · fixed는 팩스번호 필수, 나머지(customer_issued·online_only·unknown)는 번호 NULL만(양방향 CHECK. 기존 CHECK 유지: 번호가 있으면 verified_at 필수·8~12자리 숫자)
--  · call_center_phone: 고객센터 전화(숫자만 8~12자리, NULL 허용). 시드는 보험사 단위라 import가 각 줄에 같은 값을 둔다
--  · faxSource·kind·mergedInto 등 나머지 시드 필드는 DB 컬럼을 만들지 않는다(D-052 ⑤)
-- ref는 테넌트 컬럼이 없는 공용 참조라 RLS 대상이 아니다. 쓰기는 시드 import(소유자 연결)와 운영자 콘솔(컬럼 UPDATE).
ALTER TABLE ref.insurer_line
  ADD COLUMN claim_fax_mode text NOT NULL DEFAULT 'unknown'
    CONSTRAINT insurer_line_claim_fax_mode_check CHECK (claim_fax_mode IN ('fixed','customer_issued','online_only','unknown')),
  ADD COLUMN call_center_phone text
    CONSTRAINT insurer_line_call_center_phone_check CHECK (call_center_phone IS NULL OR call_center_phone ~ '^[0-9]{8,12}$');

-- 기존 행: 번호가 있으면 고정번호 방식이다(추가 CHECK 전에 맞춘다)
UPDATE ref.insurer_line SET claim_fax_mode = 'fixed' WHERE claim_fax_number IS NOT NULL;

ALTER TABLE ref.insurer_line
  ADD CONSTRAINT insurer_line_fax_mode_number CHECK ((claim_fax_mode = 'fixed') = (claim_fax_number IS NOT NULL));

-- 운영자 콘솔: 접수 정보 컬럼 수정 권한에 새 컬럼을 포함(0006과 같은 범위)
GRANT UPDATE (claim_fax_mode, call_center_phone) ON ref.insurer_line TO bz_operator;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

-- ───────── 소유자 = bz_owner (0017·0020과 같은 블록) ─────────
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
