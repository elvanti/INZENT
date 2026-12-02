// 감사 체인 검증 잡(TASK-017, D-032 done_when): 체인을 처음부터(또는 마지막 앵커부터) hash_version별 정규화로 다시 계산한다.
// - 행은 meta::text 원문과 to_char(at AT TIME ZONE 'UTC', …US)||'Z'로 읽는다(드라이버가 숫자·시각 표기를 바꾸지 않게)
// - 중간부터 검증할 때 start.prevHash는 앵커에서만 가져온다(행 자체의 prev_hash는 믿지 않음)
// - chain_head(마지막 순번·해시)와 대조한다 — 끝 행 삭제·잘림을 잡는다
// 한계(문서화): 마지막 앵커 이후에 체인 끝을 잘라내고 chain_head까지 함께 고치면(DB 소유자 권한 필요) 다음 앵커 전까지는 탐지 공백이다.
// 실행 역할: bz_jobs(0004·0014 정책: 컨텍스트 테넌트 체인의 audit_log·anchor·chain_head 읽기), 플랫폼 체인은 0…0 컨텍스트.
import { verifyAuditChain, type AuditAnchor, type AuditChainProblem, type AuditLogRow } from '@bozone/shared';
import { inJobTenant, PLATFORM_CHAIN, type Sql } from '../sql.js';

export interface ChainVerifyResult {
  chainId: string;
  ok: boolean;
  checked: number;
  problems: (AuditChainProblem | { seq: number; code: 'head_mismatch'; message: string })[];
}

const hex = (b: Uint8Array | null) => (b ? Buffer.from(b).toString('hex') : null);

export async function verifyChain(
  db: Sql,
  chainId: string,
  opts: { role?: 'bz_jobs'; fromLastAnchor?: boolean } = {},
): Promise<ChainVerifyResult> {
  return inJobTenant(
    db,
    chainId,
    async () => {
      const anchors = (
        await db.query<{ chain_seq: string | number; row_hash: Uint8Array }>(
          `select chain_seq, row_hash from audit.anchor where chain_id = $1 order by chain_seq`,
          [chainId],
        )
      ).rows.map((a): AuditAnchor => ({ chainId, chainSeq: Number(a.chain_seq), rowHash: hex(a.row_hash)! }));
      const start = opts.fromLastAnchor && anchors.length ? anchors.at(-1)! : null;
      const rows = (
        await db.query<{
          chain_id: string;
          chain_seq: string | number;
          tenant_id: string | null;
          actor_type: AuditLogRow['actorType'];
          actor_id: string | null;
          action: string;
          entity_type: string | null;
          entity_id: string | null;
          field: string | null;
          purpose: string | null;
          request_id: string | null;
          ip: string | null;
          user_agent: string | null;
          cred: string | null;
          meta_text: string;
          at_text: string;
          hash_version: number;
          prev_hash: Uint8Array;
          row_hash: Uint8Array;
        }>(
          `select chain_id, chain_seq, tenant_id, actor_type, actor_id, action, entity_type, entity_id, field, purpose, request_id,
                host(ip) as ip, user_agent, encode(credential_id, 'hex') as cred, meta::text as meta_text,
                to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || 'Z' as at_text, hash_version, prev_hash, row_hash
           from audit.audit_log where chain_id = $1 and chain_seq > $2 order by chain_seq`,
          [chainId, start ? start.chainSeq : 0],
        )
      ).rows;
      const logRows: AuditLogRow[] = rows.map((r) => ({
        chainId: r.chain_id,
        chainSeq: Number(r.chain_seq),
        tenantId: r.tenant_id,
        actorType: r.actor_type,
        actorId: r.actor_id,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        field: r.field,
        purpose: r.purpose,
        requestId: r.request_id,
        ip: r.ip,
        userAgent: r.user_agent,
        credentialIdHex: r.cred,
        meta: null,
        metaText: r.meta_text,
        at: r.at_text,
        hashVersion: r.hash_version,
        prevHash: hex(r.prev_hash)!,
        rowHash: hex(r.row_hash)!,
      }));
      const v = await verifyAuditChain(logRows, {
        chainId,
        ...(start && { start: { seq: start.chainSeq + 1, prevHash: start.rowHash } }),
        anchors: start ? anchors.filter((a) => a.chainSeq > start.chainSeq) : anchors,
      });
      const problems: ChainVerifyResult['problems'] = [...v.problems];
      if (v.ok) {
        const head = (
          await db.query<{ last_seq: string | number; last_hash: Uint8Array }>(
            `select last_seq, last_hash from audit.chain_head where chain_id = $1`,
            [chainId],
          )
        ).rows[0];
        const last = logRows.at(-1);
        const lastSeq = last?.chainSeq ?? start?.chainSeq ?? 0;
        const lastHash = last?.rowHash ?? start?.rowHash ?? '0'.repeat(64);
        if (head && (Number(head.last_seq) !== lastSeq || hex(head.last_hash) !== lastHash))
          problems.push({
            seq: Number(head.last_seq),
            code: 'head_mismatch',
            message: `체인 끝(${lastSeq})이 chain_head(${Number(head.last_seq)})와 다릅니다(끝 행 삭제·잘림 의심).`,
          });
      }
      return { chainId, ok: problems.length === 0, checked: v.checked, problems };
    },
    opts.role,
    // 감사 행과 chain_head 를 같은 시점에서 읽는다: READ COMMITTED 면 두 읽기 사이에 정상 추가가 커밋돼 head_mismatch 로 오판한다
    true,
  );
}

/** audit:verify 명령: 플랫폼 체인과 모든 테넌트 체인을 처음부터 검증한다. 접속 역할 bz_jobs(테넌트 목록은 jobs_read 정책). */
export async function verifyAllChains(db: Sql): Promise<ChainVerifyResult[]> {
  const tenants = await inJobTenant(db, '', async () =>
    (await db.query<{ id: string }>(`select id from app.tenant order by id`)).rows.map((r) => r.id),
  );
  const out: ChainVerifyResult[] = [];
  for (const chainId of [PLATFORM_CHAIN, ...tenants]) out.push(await verifyChain(db, chainId));
  return out;
}
