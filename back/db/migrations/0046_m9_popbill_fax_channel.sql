-- M9 팩스 자동 전송 채널(N19 결정 2026-12-04: 팝빌). 값만 추가한다 — 새 값을 쓰는 정책·검사는 0047(ADD VALUE 는 같은 트랜잭션에서 새 값을 쓸 수 없다).
ALTER TYPE app.delivery_channel ADD VALUE 'popbill_fax';
