-- M10 공공데이터 주간 갱신(2026-12-12 사용자 결정: 검색은 DB 에서만, 자료는 주 1회 data.go.kr API 로 갱신).
--  · 0066 이 없앤 것은 검색 중 실시간 API 대체와 API 프로세스 안 동기화다. 갱신은 호스트 cron 이 jobs 컨테이너
--    (public:refresh, bz_jobs)를 한 번 띄워 병원·약국 기본목록과 e약은요 설명을 받아 통째로 바꾼다.
--  · 앱(bz_app)은 계속 읽기만 한다. 쓰기는 bz_jobs 에만 준다.
--  · 마지막 갱신 시도 시각·실패 원인(원인 코드만)을 남긴다. 성공하면 원인을 비운다.
-- 0000–0067은 수정하지 않는다.

ALTER TABLE ref.public_file_import
  ADD COLUMN refresh_attempted_at timestamptz,
  ADD COLUMN refresh_error text CHECK (refresh_error IS NULL OR length(refresh_error) <= 60);

GRANT SELECT, INSERT, UPDATE ON ref.public_file_import TO bz_jobs;
GRANT INSERT, DELETE ON ref.medical_facility, ref.drug_info TO bz_jobs;
