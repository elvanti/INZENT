-- M9 jobs support (TASK-017 검증 잡·TASK-052 시드 import)
-- 1) 체인 검증이 chain_head(체인 끝 순번·해시)와 대조할 수 있게 bz_jobs에 읽기만 연다.
--    범위는 audit_log·anchor와 같다 — 컨텍스트 테넌트의 체인만(플랫폼 체인은 app.tenant_id = 0…0 컨텍스트). 쓰기는 여전히 audit.append만.
GRANT SELECT ON audit.chain_head TO bz_jobs;
CREATE POLICY verify_read ON audit.chain_head FOR SELECT TO bz_jobs USING (chain_id = app.current_tenant());

-- 2) 청구 템플릿 버전 0 허용: 0007에서 version >= 1로 막았는데 shared TemplateSchema(nonnegative)와 data/claim-templates/liability/v0.json
--    (배상책임 양식 미확정 초안)이 0을 쓴다. 시드 import가 이 파일에서 실패해 DB를 shared 규칙에 맞춘다(게시는 여전히 별도 상태).
ALTER TABLE ref.claim_template DROP CONSTRAINT claim_template_version_check;
ALTER TABLE ref.claim_template ADD CONSTRAINT claim_template_version_check CHECK (version >= 0);
