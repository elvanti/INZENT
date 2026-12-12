-- M10 공공데이터 검색 자료를 DB에 받아 두기(2026-12-12 사용자 결정: 실시간 API 가 느려 서버가 API로 모아 저장).
--  · 심평원 병원·약국 기본목록, 병원 진료과목, 식약처 e약은요, 심평원 질병 코드를 API 서버가 주기적으로(7일) 통째로 받아 바꾼다.
--  · 모두 누구나 받는 공공 자료라 테넌트·RLS 가 없다. 앱(bz_app)이 동기화하므로 이 표들에만 쓰기 권한을 준다.
--  · 동기화 상태(sync)는 여러 API 프로세스가 같은 자료를 동시에 받지 않게 하는 '맡기' 줄이기도 하다.
-- 0000–0060은 수정하지 않는다.

CREATE TABLE ref.public_data_sync (
  dataset     text PRIMARY KEY CHECK (dataset IN ('hospital','pharmacy','hospital_dept','drug','disease')),
  status      text NOT NULL DEFAULT 'idle' CHECK (status IN ('idle','running','failed')),
  started_at  timestamptz,
  synced_at   timestamptz,          -- 마지막으로 다 받아 바꾼 때. NULL 이면 아직 없다(검색은 실시간 API)
  row_count   integer NOT NULL DEFAULT 0,
  fail_reason text                  -- 업체 원인 코드(hospital_22 등). 인증키·응답 본문은 싣지 않는다
);
INSERT INTO ref.public_data_sync (dataset) VALUES ('hospital'), ('pharmacy'), ('hospital_dept'), ('drug'), ('disease');

CREATE TABLE ref.medical_facility (
  ykiho      text PRIMARY KEY,      -- 업체가 암호화한 요양기호(열쇠로만 쓴다)
  kind       text NOT NULL CHECK (kind IN ('hospital','pharmacy')),
  name       text NOT NULL,
  cl_cd      text NOT NULL DEFAULT '',
  cl_nm      text NOT NULL DEFAULT '',
  sido_cd    text NOT NULL DEFAULT '',
  emdong     text NOT NULL DEFAULT '',
  address    text NOT NULL DEFAULT '',
  phone      text NOT NULL DEFAULT '',
  homepage   text NOT NULL DEFAULT '',
  post_no    text NOT NULL DEFAULT '',
  opened_on  text NOT NULL DEFAULT '',
  doctors    integer,
  lat        double precision,
  lng        double precision
);
CREATE INDEX medical_facility_name_trgm ON ref.medical_facility USING gin (name gin_trgm_ops);
CREATE INDEX medical_facility_area ON ref.medical_facility (kind, sido_cd, emdong);
CREATE INDEX medical_facility_pos ON ref.medical_facility (kind, lat, lng);

CREATE TABLE ref.medical_facility_dept (
  ykiho text NOT NULL,              -- 병원 자료와 따로 바꾸므로 외래키는 두지 않는다
  dept  text NOT NULL,
  PRIMARY KEY (dept, ykiho)
);

CREATE TABLE ref.drug_info (
  item_seq    text PRIMARY KEY,
  name        text NOT NULL,
  company     text NOT NULL DEFAULT '',
  efficacy    text NOT NULL DEFAULT '',
  usage       text NOT NULL DEFAULT '',
  warning     text NOT NULL DEFAULT '',
  caution     text NOT NULL DEFAULT '',
  interaction text NOT NULL DEFAULT '',
  side_effect text NOT NULL DEFAULT '',
  storage     text NOT NULL DEFAULT ''
);
CREATE INDEX drug_info_name_trgm ON ref.drug_info USING gin (name gin_trgm_ops);

CREATE TABLE ref.disease_code (
  code text PRIMARY KEY,            -- 점 없이(K358)
  name text NOT NULL
);
CREATE INDEX disease_code_name_trgm ON ref.disease_code USING gin (name gin_trgm_ops);
CREATE INDEX disease_code_prefix ON ref.disease_code (code text_pattern_ops);

ALTER TABLE ref.public_data_sync OWNER TO bz_owner;
ALTER TABLE ref.medical_facility OWNER TO bz_owner;
ALTER TABLE ref.medical_facility_dept OWNER TO bz_owner;
ALTER TABLE ref.drug_info OWNER TO bz_owner;
ALTER TABLE ref.disease_code OWNER TO bz_owner;

GRANT SELECT ON ref.public_data_sync, ref.medical_facility, ref.medical_facility_dept, ref.drug_info, ref.disease_code
  TO bz_app, bz_jobs, bz_operator;
-- 동기화는 API 프로세스(bz_app)가 한다: 자료 표는 통째로 지우고 넣고, 상태 표는 바꾸기만
GRANT INSERT, DELETE ON ref.medical_facility, ref.medical_facility_dept, ref.drug_info, ref.disease_code TO bz_app;
GRANT UPDATE (status, started_at, synced_at, row_count, fail_reason) ON ref.public_data_sync TO bz_app;
