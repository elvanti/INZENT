-- 팀장 역할(2026-12-09, docs/superpowers/specs/2026-12-09-org-signup-design.md §1).
-- 열거형에 더한 값은 같은 트랜잭션에서 쓸 수 없어(ADD VALUE) 이 파일에 따로 두고, 쓰는 일은 0053 이 한다.
-- 0000–0051 은 고치지 않는다.
ALTER TYPE app.tenant_role ADD VALUE 'team_lead' AFTER 'admin';
