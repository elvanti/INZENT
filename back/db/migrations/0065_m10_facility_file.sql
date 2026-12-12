-- M10 병원·약국 기본목록도 심평원 파일(병원정보서비스·약국정보서비스)로 넣는다(2026-12-12 사용자 결정).
--  · API 전체 받기가 끝나지 않아 검색이 실시간 API(느리고 시간 초과)로 돌았다. 파일로 넣으면 세부정보·진료과목 파일과
--    요양기호도 같은 묶음이라 맞는다. 넣은 기록은 'hospital'·'pharmacy' 이름으로 남겨 API 동기화가 맡지 않게 한다.
-- 0000–0064는 수정하지 않는다.

ALTER TABLE ref.public_file_import DROP CONSTRAINT public_file_import_dataset_check;
ALTER TABLE ref.public_file_import ADD CONSTRAINT public_file_import_dataset_check
  CHECK (dataset IN ('hira_detail', 'disease', 'hospital_dept', 'drug_product', 'hospital', 'pharmacy'));
