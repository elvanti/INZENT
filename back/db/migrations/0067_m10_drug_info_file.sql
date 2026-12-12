-- M10 e약은요(식약처 의약품개요정보) 설명도 파일 자료로 넣는다(2026-12-12 사용자 결정).
--  · 외부 API 의존을 없앤 뒤(0066) 설명을 새로 채울 길이 없어서, 사람이 한 번 받아 둔 파일
--    (tooling/public-data/easy-drug-download.mjs → hira-files.mjs easy → data/public-reference/easy-<기준일>/)을
--    배포의 seed:import 가 ref.drug_info 에 통째로 넣는다. 넣은 기록은 'drug_info' 이름으로 남긴다.
-- 0000–0066은 수정하지 않는다.

ALTER TABLE ref.public_file_import DROP CONSTRAINT public_file_import_dataset_check;
ALTER TABLE ref.public_file_import ADD CONSTRAINT public_file_import_dataset_check
  CHECK (dataset IN ('hira_detail', 'disease', 'hospital_dept', 'drug_product', 'hospital', 'pharmacy', 'drug_info'));
