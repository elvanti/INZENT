-- M9 file reentry checks (FN-057 파일 재입력 검토 M1·L2): 잃은 키 파일의 재입력 표시를 닫기 전 판정을 RLS와 상관없이 한다.
--  · app.file_slot_live(file): 이 파일을 아직 쓰는 살아 있는 자리가 있는가 — 진행 중 청구(draft·awaiting_signature·signed·document_ready,
--    삭제 안 됨)의 살아 있는 첨부, 살아 있는 계약(고객도 살아 있음)의 증권. 표시는 파일당 하나라 한 자리만 바꿔도 다른 자리가 남으면 닫지 않는다.
--    보낸 청구의 첨부는 이력이라 0018 표시 규칙처럼 세지 않는다. 동의 증빙은 동의 종류별 재수집 규칙(API)이 따로 판정한다.
--  · app.dek_unrecoverable(dek): 그 DEK에 복구 불가 표식(0025)이 있는가 — 표식은 소유자 본인만 읽히므로(self_read) 배정 assistant 요청에서도
--    같은 답을 내도록 DEFINER로 본다.
-- 둘 다 호출자 테넌트(app.current_tenant()) 안의 id에만 답하고 불리언만 돌려준다. 0000–0027은 수정하지 않는다.

CREATE FUNCTION app.file_slot_live(p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM app.claim_attachment x JOIN app.claim c ON c.id = x.claim_id
                  WHERE x.file_id = p_file AND x.tenant_id = app.current_tenant() AND x.deleted_at IS NULL
                    AND c.deleted_at IS NULL AND c.status IN ('draft','awaiting_signature','signed','document_ready'))
      OR EXISTS (SELECT 1 FROM app.policy p JOIN app.customer cu ON cu.id = p.customer_id
                  WHERE p.certificate_file_id = p_file AND p.tenant_id = app.current_tenant()
                    AND p.deleted_at IS NULL AND cu.deleted_at IS NULL)
$$;

CREATE FUNCTION app.dek_unrecoverable(p_dek uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM app.data_key_unrecoverable u JOIN app.data_key k ON k.id = u.data_key_id
                  WHERE u.data_key_id = p_dek AND k.tenant_id = app.current_tenant())
$$;

ALTER FUNCTION app.file_slot_live(uuid) OWNER TO bz_owner;
ALTER FUNCTION app.dek_unrecoverable(uuid) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.file_slot_live(uuid), app.dek_unrecoverable(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.file_slot_live(uuid), app.dek_unrecoverable(uuid) TO bz_app;
