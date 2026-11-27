-- M9 치아보험 업권(2026-11-27 사용자 지시: "치아 파트로 누르면 치과치료확인서로 작성되게, 일반 청구서처럼 따로").
--  · app.insurance_line 에 dental 추가. 청구서 대신 보험사별 치과치료확인서 양식(data/claim-forms/dental/)을 채운다.
--  · 팩스는 보험사마다 일반 청구와 같은 번호(2026-11-25 사용자 지시: 양식만 다르고 발송 팩스는 같다) — ref.insurer_line 시드가 넣는다.
--  · ADD VALUE 는 같은 트랜잭션에서 새 값을 쓰지 않으면 트랜잭션 안에서도 된다(PG 12+). 이 파일은 값만 추가한다.
ALTER TYPE app.insurance_line ADD VALUE 'dental';
