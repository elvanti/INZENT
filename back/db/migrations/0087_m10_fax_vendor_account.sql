-- 팩스 전송을 맡긴 팝빌 계정(사업자번호·테스트 모드)을 전송 기록에 남긴다.
-- 업체 응답을 못 받은 뒤(queued) 조직이 사업자번호를 바꾸면 결과 확인(jobs fax:poll)이 새 계정으로 물어 "업체에 없음"으로 보고
-- failed(재시도 가능) 처리해, 실제로 접수된 팩스를 한 번 더 보내게 된다. 기록을 만든 계정으로 묻게 한다.
-- 칸은 삽입 때만 쓴다(bz_app 은 INSERT 권한만, UPDATE 권한은 누구에게도 주지 않는다). 예전 기록은 비워 두고 지금 설정으로 묻는다.
ALTER TABLE app.claim_transmission
  ADD COLUMN vendor_corp_num text CHECK (vendor_corp_num ~ '^[0-9]{10}$'),
  ADD COLUMN vendor_test_mode boolean,
  ADD CONSTRAINT claim_transmission_vendor_account_only
    CHECK (channel = 'popbill_fax' OR (vendor_corp_num IS NULL AND vendor_test_mode IS NULL));

GRANT INSERT (vendor_corp_num, vendor_test_mode) ON app.claim_transmission TO bz_app;
-- bz_app·bz_jobs 는 테이블 SELECT 권한이 이미 있다(0020·0047)
