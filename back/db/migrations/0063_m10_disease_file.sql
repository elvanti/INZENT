-- M10 질병코드를 심평원 상병마스터 파일로 넣는다(2026-12-12 사용자 결정: API 로는 코드 앞부분 검색이 안 돼 다 받지 못한다).
--  · 한 코드에 이름이 여럿이라(동의어) 첫 이름을 대표로, 나머지를 aliases 에 두고 둘 다로 찾는다.
--  · 파일로 넣은 자료(ref.public_file_import 에 있는 것)는 API 동기화가 다시 받지 않는다(앱 코드가 맡기에서 뺀다).
-- 0000–0062는 수정하지 않는다.

ALTER TABLE ref.public_file_import DROP CONSTRAINT public_file_import_dataset_check;
ALTER TABLE ref.public_file_import ADD CONSTRAINT public_file_import_dataset_check
  CHECK (dataset IN ('hira_detail', 'disease'));

ALTER TABLE ref.disease_code ADD COLUMN aliases text NOT NULL DEFAULT '';  -- 다른 이름들(' / ' 로 잇는다)
CREATE INDEX disease_code_aliases_trgm ON ref.disease_code USING gin (aliases gin_trgm_ops);
