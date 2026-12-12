-- M10 병원 진료과목·의약품 목록을 파일로 넣는다(2026-12-12 사용자 결정: 사용자가 준 심평원 마스터 파일).
--  · 진료과목: API 로 과목마다 전국 목록을 받던 것(hospital_dept)을 파일로 바꾼다. 거르기용 ref.medical_facility_dept(코드)는
--    그대로 쓰고, 화면에 보일 과목·전문의 수 원문을 ref.medical_facility_subject 에 둔다.
--  · 의약품: 처방약까지 담은 제품 목록(ref.drug_product). 효능·사용법은 e약은요(ref.drug_info, 같은 품목기준코드)에 있는 것만 붙인다.
--  · 둘 다 배포의 seed:import(마이그레이터)가 넣고 앱(bz_app)은 읽기만 한다. 파일로 넣은 자료는 API 동기화가 맡지 않는다.
-- 0000–0063은 수정하지 않는다.

ALTER TABLE ref.public_file_import DROP CONSTRAINT public_file_import_dataset_check;
ALTER TABLE ref.public_file_import ADD CONSTRAINT public_file_import_dataset_check
  CHECK (dataset IN ('hira_detail', 'disease', 'hospital_dept', 'drug_product'));

CREATE TABLE ref.medical_facility_subject (
  ykiho    text PRIMARY KEY,
  subjects text NOT NULL            -- '내과|정형외과(2)' (괄호 = 전문의 수)
);

CREATE TABLE ref.drug_product (
  item_seq text PRIMARY KEY,        -- 품목기준코드(e약은요 itemSeq 와 같다)
  name     text NOT NULL,
  company  text NOT NULL DEFAULT '',
  rx_type  text NOT NULL DEFAULT '', -- 전문의약품·일반의약품·한약재 등
  form     text NOT NULL DEFAULT '', -- 정·캡슐 등
  atc      text NOT NULL DEFAULT ''
);
CREATE INDEX drug_product_name_trgm ON ref.drug_product USING gin (name gin_trgm_ops);

ALTER TABLE ref.medical_facility_subject OWNER TO bz_owner;
ALTER TABLE ref.drug_product OWNER TO bz_owner;
GRANT SELECT ON ref.medical_facility_subject, ref.drug_product TO bz_app, bz_jobs, bz_operator;
