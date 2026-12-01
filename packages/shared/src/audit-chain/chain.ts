// 감사 로그 해시 체인(S03). row_hash = sha256(prev_hash ‖ utf8(auditCanonicalText)), 첫 prev = 0x00×32.
// 정규화는 hash_version별(D-032, 현재 v2 = jsonb_build_array::text).
// 근거: plan/schema.md §3 audit.append·audit.anchor, "검증 잡: 체인을 처음부터 재계산해 row_hash·anchor 일치 확인".
import { auditCanonicalText, type AuditJson, type AuditRowFields } from './canonical.js';

interface MinimalWebCrypto {
  subtle: { digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer> };
}
interface MinimalTextEncoder {
  encode(input: string): Uint8Array;
}
const g = globalThis as unknown as { crypto: MinimalWebCrypto; TextEncoder: new () => MinimalTextEncoder };

export const AUDIT_GENESIS_HASH = '0'.repeat(64);

/** audit.audit_log 한 행(해시 칸은 16진수). */
export interface AuditLogRow extends AuditRowFields {
  prevHash: string;
  rowHash: string;
}

const HEX64 = /^[0-9a-fA-F]{64}$/;
function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function computeAuditRowHash(prevHashHex: string, fields: AuditRowFields): Promise<string> {
  if (!HEX64.test(prevHashHex)) throw new Error('bad_hex: prev_hash는 sha256 16진수 64자리');
  const canon = new g.TextEncoder().encode(auditCanonicalText(fields));
  const prev = hexToBytes(prevHashHex);
  const data = new Uint8Array(prev.length + canon.length);
  data.set(prev);
  data.set(canon, prev.length);
  const digest = await g.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 체인 머리(audit.chain_head) 다음 행을 만든다. 테스트·검증 도구·PoC용(실제 기록은 DB 함수). */
export async function appendAuditRow(
  head: { lastSeq: number; lastHash: string },
  fields: Omit<AuditRowFields, 'chainSeq'>,
): Promise<AuditLogRow> {
  const row = { ...fields, chainSeq: head.lastSeq + 1 };
  return { ...row, prevHash: head.lastHash, rowHash: await computeAuditRowHash(head.lastHash, row) };
}

export interface AuditChainProblem {
  seq: number;
  code:
    | 'chain_mixed'
    | 'seq_duplicate'
    | 'seq_gap'
    | 'prev_mismatch'
    | 'hash_mismatch'
    | 'bad_row'
    | 'anchor_mismatch'
    | 'anchor_missing_row'
    | 'anchor_other_chain';
  message: string;
}

export interface AuditAnchor {
  chainId: string;
  chainSeq: number;
  rowHash: string;
}

/**
 * 체인을 처음부터(또는 start부터) 재계산해 검사한다. 처음 깨진 곳에서 멈추고 그 위치·이유를 돌려준다.
 * 체인 전체를 다시 쓴 경우는 체인 안에서 잡을 수 없으므로 외부 앵커(anchors)로 확인한다.
 */
export async function verifyAuditChain(
  rows: AuditLogRow[],
  opts: {
    /** 검증할 체인(tenant_id, 플랫폼 = 0…0). 다른 체인의 행·앵커가 섞이면 문제로 보고한다. */
    chainId: string;
    /** 중간부터 검증할 때. prevHash는 앵커처럼 검증된 출처에서 가져와야 한다(행 자체에서 가져오면 의미 없음). */
    start?: { seq: number; prevHash: string };
    anchors?: AuditAnchor[];
  },
): Promise<{ ok: boolean; checked: number; problems: AuditChainProblem[] }> {
  const problems: AuditChainProblem[] = [];
  let checked = 0;
  const sorted = [...rows].sort((a, b) => a.chainSeq - b.chainSeq);
  const chainId = opts.chainId.toLowerCase();

  const scan = async () => {
    const mixed = sorted.find((r) => r.chainId.toLowerCase() !== chainId);
    if (mixed) {
      problems.push({ seq: mixed.chainSeq, code: 'chain_mixed', message: '다른 체인의 행이 섞여 있습니다.' });
      return;
    }
    const dup = sorted.find((r, i) => i > 0 && sorted[i - 1]!.chainSeq === r.chainSeq);
    if (dup) {
      problems.push({ seq: dup.chainSeq, code: 'seq_duplicate', message: '같은 순번이 두 번 있습니다.' });
      return;
    }
    let expected = opts.start?.seq ?? 1;
    let prev = (opts.start?.prevHash ?? AUDIT_GENESIS_HASH).toLowerCase();
    for (const r of sorted) {
      if (r.chainSeq !== expected) {
        problems.push({ seq: r.chainSeq, code: 'seq_gap', message: `${expected}번 행이 없습니다(삭제 의심).` });
        return;
      }
      if (r.prevHash.toLowerCase() !== prev) {
        problems.push({ seq: r.chainSeq, code: 'prev_mismatch', message: '앞 행의 해시와 이어지지 않습니다.' });
        return;
      }
      let hash: string;
      try {
        hash = await computeAuditRowHash(r.prevHash.toLowerCase(), r);
      } catch (e) {
        problems.push({
          seq: r.chainSeq,
          code: 'bad_row',
          message: `행을 정규화할 수 없습니다: ${(e as Error).message}`,
        });
        return;
      }
      if (hash !== r.rowHash.toLowerCase()) {
        problems.push({
          seq: r.chainSeq,
          code: 'hash_mismatch',
          message: '행 내용이 기록 당시와 다릅니다(변조 의심).',
        });
        return;
      }
      prev = hash;
      expected += 1;
      checked += 1;
    }
  };
  if (sorted.length > 0) await scan();

  // 앵커는 건너뛰지 않는다: 행이 없거나(통째 삭제·끝 잘림) 다른 체인 것이면 문제로 보고한다.
  const startSeq = opts.start?.seq ?? 1;
  // 순번 → 행(같은 순번이 여럿이면 find 와 같이 첫 행). 앵커마다 전체를 훑지 않게 한 번만 만든다
  const bySeq = new Map<number, (typeof sorted)[number]>();
  for (const x of sorted) if (!bySeq.has(x.chainSeq)) bySeq.set(x.chainSeq, x);
  for (const a of opts.anchors ?? []) {
    if (a.chainId.toLowerCase() !== chainId) {
      problems.push({ seq: a.chainSeq, code: 'anchor_other_chain', message: '다른 체인의 앵커가 섞여 있습니다.' });
      continue;
    }
    if (a.chainSeq < startSeq) continue; // 이번 검증 범위 밖
    const r = bySeq.get(a.chainSeq);
    if (!r) {
      problems.push({
        seq: a.chainSeq,
        code: 'anchor_missing_row',
        message: '앵커가 가리키는 행이 없습니다(삭제·잘림 의심).',
      });
    } else if (r.rowHash.toLowerCase() !== a.rowHash.toLowerCase()) {
      problems.push({
        seq: a.chainSeq,
        code: 'anchor_mismatch',
        message: '외부 앵커와 해시가 다릅니다(체인 재작성 의심).',
      });
    }
  }
  return { ok: problems.length === 0, checked, problems };
}

/** meta에서 허용 목록 밖의 키(중첩은 'a.b')를 돌려준다(schema: meta 개인정보 금지, 허용 키 목록으로 검사). */
export function checkAuditMetaKeys(meta: { [key: string]: AuditJson }, allowed: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (v: AuditJson, path: string) => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x, path);
      return;
    }
    if (v === null || typeof v !== 'object') return;
    for (const [k, child] of Object.entries(v)) {
      const p = path ? `${path}.${k}` : k;
      // 점이 든 키는 중첩 경로(a → b)와 같은 'a.b' 가 되어 허용 목록을 속일 수 있다 — 허용하지 않는다
      if (k.includes('.') || !allowed.includes(p)) out.push(p);
      else walk(child, p);
    }
  };
  walk(meta, '');
  return out;
}
