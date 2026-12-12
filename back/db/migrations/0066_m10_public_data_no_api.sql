-- M10 공공데이터 검색 자료에서 외부 API 의존을 없앤다(2026-12-12 사용자 결정).
--  · 모든 검색 자료는 배포의 seed:import 가 파일로 넣는다(0062~0065). API 프로세스의 동기화(0061)는 없앴으므로
--    동기화 상태 표를 지우고, 앱(bz_app)이 0061 자료 표에 쓰던 권한을 거둔다(이제 읽기만).
--  · ref.drug_info(e약은요 설명)는 남긴다: 예전에 받아 둔 설명은 약 검색에 그대로 붙는다.
-- 0000–0065는 수정하지 않는다.

DROP TABLE ref.public_data_sync;
REVOKE INSERT, DELETE ON ref.medical_facility, ref.medical_facility_dept, ref.drug_info, ref.disease_code FROM bz_app;
