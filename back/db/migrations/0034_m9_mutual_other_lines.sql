-- M9 공제·기타 업권(2026-11-27 사용자 구성안 "보험사 분류": 생명·손해·치아·공제·기타 5분류로 청구).
--  · app.insurance_line 에 mutual(공제: 교직원공제·우정사업본부·수협·신협·새마을금고·예별손해), other(기타: 라이프플래닛·신한EZ·카카오) 추가.
--  · 이들 보험사 양식은 생명용·손해용이 섞여 있어 템플릿(mutual/v1·other/v1)은 생명 v2 + 손해 자동차보험 처리 항목을 합친 것.
--  · 팩스는 보험사마다 기존 업권과 같은 번호 — ref.insurer_line 시드가 넣는다. 값만 추가(같은 트랜잭션에서 쓰지 않음).
ALTER TYPE app.insurance_line ADD VALUE 'mutual';
ALTER TYPE app.insurance_line ADD VALUE 'other';
