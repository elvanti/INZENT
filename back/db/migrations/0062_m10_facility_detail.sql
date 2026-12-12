-- M10 병원·약국 세부정보(진료시간·점심·휴진·응급실·주차·위치), 교통 안내, 전문병원 지정분야(2026-12-12 사용자 결정).
--  · 심평원 '의료기관별상세정보서비스' 파일데이터(분기 스냅숏)를 저장소 data/public-reference/hira-<기준월>/ 에 넣고
--    배포의 seed:import(마이그레이터 연결)가 기준월이 바뀌었을 때만 통째로 바꾼다. 앱(bz_app)은 읽기만 한다.
--  · 기본목록(ref.medical_facility, API 동기화)과는 요양기호로만 잇는다. 따로 바꾸므로 외래키는 두지 않는다.
-- 0000–0061은 수정하지 않는다.

CREATE TABLE ref.public_file_import (
  dataset     text PRIMARY KEY CHECK (dataset IN ('hira_detail')),
  source      text NOT NULL,        -- 넣은 자료 폴더 이름(hira-2026-09). 같으면 다시 넣지 않는다
  imported_at timestamptz NOT NULL DEFAULT now(),
  row_count   integer NOT NULL DEFAULT 0
);

CREATE TABLE ref.medical_facility_detail (
  ykiho          text PRIMARY KEY,
  hours          jsonb,               -- 요일별 [시작,끝] 'HHMM' 7칸(0=일요일), 모르는 날은 null. 전부 모르면 NULL
  lunch          text NOT NULL DEFAULT '',
  lunch_sat      text NOT NULL DEFAULT '',
  reception      text NOT NULL DEFAULT '',
  reception_sat  text NOT NULL DEFAULT '',
  closed_sun     text NOT NULL DEFAULT '',
  closed_holiday text NOT NULL DEFAULT '',
  er_day         boolean NOT NULL DEFAULT false,
  er_night       boolean NOT NULL DEFAULT false,
  er_phone       text NOT NULL DEFAULT '',
  parking_spaces integer,
  parking_fee    text CHECK (parking_fee IN ('paid','free')),
  parking_note   text NOT NULL DEFAULT '',
  place          text NOT NULL DEFAULT '',
  CHECK (hours IS NULL OR (jsonb_typeof(hours) = 'array' AND jsonb_array_length(hours) = 7))
);

CREATE TABLE ref.medical_facility_transit (
  ykiho     text NOT NULL,
  seq       integer NOT NULL,         -- 파일에 나온 순서
  mode      text NOT NULL DEFAULT '', -- 지하철·시내버스·마을버스 등
  route     text NOT NULL DEFAULT '',
  stop      text NOT NULL DEFAULT '',
  direction text NOT NULL DEFAULT '',
  distance  text NOT NULL DEFAULT '',
  note      text NOT NULL DEFAULT '',
  PRIMARY KEY (ykiho, seq)
);

CREATE TABLE ref.medical_facility_specialty (
  ykiho text NOT NULL,
  field text NOT NULL,                -- 척추·관절 등 지정분야 이름
  PRIMARY KEY (ykiho, field)
);

ALTER TABLE ref.public_file_import OWNER TO bz_owner;
ALTER TABLE ref.medical_facility_detail OWNER TO bz_owner;
ALTER TABLE ref.medical_facility_transit OWNER TO bz_owner;
ALTER TABLE ref.medical_facility_specialty OWNER TO bz_owner;

GRANT SELECT ON ref.public_file_import, ref.medical_facility_detail, ref.medical_facility_transit,
  ref.medical_facility_specialty TO bz_app, bz_jobs, bz_operator;
