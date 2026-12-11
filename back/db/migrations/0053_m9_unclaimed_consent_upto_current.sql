-- 0052 재동의 판정을 shared resolveConsentStatus 와 맞춘다(CodeRabbit 리뷰 2026-12-10, elvanti/INZENT#21).
-- 0052 는 받은 문서 뒤에 시행된 재동의 요구 개정을 "지금까지" 찾아, 지금 쓰이는 문서보다 늦게 시행됐다가
-- 은퇴한 개정까지 셌다. 그 개정은 지금 쓰이지 않으므로 지금 문서(p_current)의 시행 시각까지만 본다.

CREATE OR REPLACE FUNCTION app.unclaimed_consent_granted(p_customer uuid, p_type text, p_current uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT COALESCE((SELECT cr.granted AND cr.revoked_at IS NULL AND (cr.expires_at IS NULL OR cr.expires_at > now())
                          AND (cr.consent_document_id = p_current OR NOT EXISTS (
                                SELECT 1 FROM ref.consent_document x
                                 WHERE x.consent_type = d.consent_type AND x.requires_reconsent
                                   AND x.effective_at <= now() AND x.effective_at > d.effective_at
                                   AND x.effective_at <= (SELECT c.effective_at FROM ref.consent_document c WHERE c.id = p_current)))
                     FROM app.consent_record cr JOIN ref.consent_document d ON d.id = cr.consent_document_id
                    WHERE cr.customer_id = p_customer AND d.consent_type::text = p_type AND cr.granted_at <= now()
                    ORDER BY cr.granted_at DESC, cr.created_at DESC, cr.granted ASC
                    LIMIT 1), false)
$$;

REVOKE EXECUTE ON FUNCTION app.unclaimed_consent_granted(uuid, text, uuid) FROM PUBLIC;
ALTER FUNCTION app.unclaimed_consent_granted(uuid, text, uuid) OWNER TO bz_owner;
