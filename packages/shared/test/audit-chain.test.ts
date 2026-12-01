import { describe, expect, it } from 'vitest';
import golden from './fixtures/audit-chain-golden.json' with { type: 'json' };
import { auditCanonicalText, pgInetHost, pgJsonbText, pgTimestampUs, type AuditRowFields } from '../src/audit-chain/canonical.js';

import {
  AUDIT_GENESIS_HASH,
  appendAuditRow,
  checkAuditMetaKeys,
  computeAuditRowHash,
  verifyAuditChain,
  type AuditLogRow,
} from '../src/audit-chain/chain.js';
import { verifyAuditChain as rootVerify } from '../src/index.js';

type GoldenInput = (typeof golden.rows)[number]['input'];
const toFields = (i: GoldenInput): AuditRowFields => ({
  chainId: i.chain,
  chainSeq: i.seq,
  tenantId: i.tenant,
  actorType: i.actor_type as AuditRowFields['actorType'],
  actorId: i.actor_id,
  action: i.action,
  entityType: i.entity_type,
  entityId: i.entity_id,
  field: i.field,
  purpose: i.purpose,
  requestId: i.request_id,
  ip: i.ip,
  userAgent: i.ua,
  credentialIdHex: i.cred,
  meta: i.meta as AuditRowFields['meta'],
  at: i.at,
});

describe('PG 정규화 재현(골든)', () => {
  it('jsonb::text', () => {
    for (const m of golden.metas) expect(pgJsonbText(m.input as never)).toBe(m.text);
  });
  it('host(inet)', () => {
    for (const x of golden.ips) expect(pgInetHost(x.input), x.input).toBe(x.host);
  });
  it('to_char(at UTC, ...US): 6자리까지는 PG와 같고, 7자리 이상은 PG 반올림(double rint)을 재현할 수 없어 거부', () => {
    for (const x of golden.ats) {
      const digits = /\.(\d+)/.exec(x.input)?.[1]?.length ?? 0;
      if (digits <= 6) expect(pgTimestampUs(x.input), x.input).toBe(x.text);
      else expect(() => pgTimestampUs(x.input), x.input).toThrow(/bad_time/);
    }
  });
  it('audit.append v2의 jsonb_build_array 문자열(NULL은 null로 자리 유지)', () => {
    for (const r of golden.rows) expect(auditCanonicalText(toFields(r.input))).toBe(r.canon);
  });
  it('재현할 수 없는 값은 오류(근사 금지)', () => {
    expect(() => pgJsonbText({ x: 1.5 })).toThrow(/unsupported_meta/);
    expect(() => pgJsonbText({ x: 1e21 })).toThrow(/unsupported_meta/);
    expect(() => pgJsonbText({ x: undefined } as never)).toThrow(/unsupported_meta/);
    expect(() => pgInetHost('300.1.1.1')).toThrow(/bad_ip/);
    expect(() => pgInetHost('1::2::3')).toThrow(/bad_ip/);
    expect(() => pgTimestampUs('2026-11-18T10:00:00')).toThrow(/bad_time/);
    expect(() => pgTimestampUs('2026-02-30T10:00:00Z')).toThrow(/bad_time/);
  });
});

const CHAIN = '11111111-2222-3333-4444-555555555555';
const base = (seqAt: string, over: Partial<Omit<AuditLogRow, 'chainSeq' | 'prevHash' | 'rowHash'>> = {}) => ({
  chainId: CHAIN,
  tenantId: CHAIN,
  actorType: 'user' as const,
  actorId: 'aaaaaaaa-0000-0000-0000-000000000001',
  action: 'sensitive_fetch',
  entityType: 'customer',
  entityId: 'bbbbbbbb-0000-0000-0000-000000000002',
  field: 'rrn',
  purpose: null,
  requestId: null,
  ip: '203.0.113.7',
  userAgent: 'test',
  credentialIdHex: null,
  meta: { count: 1 },
  at: seqAt,
  ...over,
});
async function chainOf(n: number): Promise<AuditLogRow[]> {
  const rows: AuditLogRow[] = [];
  let head = { lastSeq: 0, lastHash: AUDIT_GENESIS_HASH };
  for (let i = 0; i < n; i++) {
    const row = await appendAuditRow(head, base(`2026-11-18T10:00:0${i}.000001Z`));
    rows.push(row);
    head = { lastSeq: row.chainSeq, lastHash: row.rowHash };
  }
  return rows;
}

describe('row_hash', () => {
  it('골든: sha256(prev ‖ 정규화 문자열)', async () => {
    for (const r of golden.rows) {
      expect(await computeAuditRowHash(r.input.prev, toFields(r.input))).toBe(r.rowHash);
    }
  });
  it('첫 행 prev는 0x00×32', () => {
    expect(AUDIT_GENESIS_HASH).toBe('0'.repeat(64));
  });
});

describe('verifyAuditChain', () => {
  it('정상 체인은 통과', async () => {
    const rows = await chainOf(4);
    expect(rows.map((r) => r.chainSeq)).toEqual([1, 2, 3, 4]);
    expect(rows[1]!.prevHash).toBe(rows[0]!.rowHash);
    expect(await verifyAuditChain(rows, { chainId: CHAIN })).toEqual({ ok: true, checked: 4, problems: [] });
  });
  it('중간 행 내용을 바꾸면 그 행에서 hash_mismatch', async () => {
    const rows = await chainOf(4);
    rows[2] = { ...rows[2]!, field: 'account' };
    const r = await verifyAuditChain(rows, { chainId: CHAIN });
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toMatchObject({ seq: 3, code: 'hash_mismatch' });
  });
  it('행을 지우면 seq_gap, 순서가 뒤섞여 들어와도 순번으로 정렬해 검사', async () => {
    const rows = await chainOf(4);
    expect((await verifyAuditChain([rows[0]!, rows[1]!, rows[3]!], { chainId: CHAIN })).problems[0]).toMatchObject({ seq: 4, code: 'seq_gap' });
    expect((await verifyAuditChain([rows[2]!, rows[0]!, rows[3]!, rows[1]!], { chainId: CHAIN })).ok).toBe(true);
  });
  it('행과 해시를 함께 고쳐도 다음 행의 prev_hash가 어긋남(prev_mismatch)', async () => {
    const rows = await chainOf(3);
    const forged = { ...rows[1]!, field: 'account' };
    forged.rowHash = await computeAuditRowHash(forged.prevHash, forged);
    const r = await verifyAuditChain([rows[0]!, forged, rows[2]!], { chainId: CHAIN });
    expect(r.problems[0]).toMatchObject({ seq: 3, code: 'prev_mismatch' });
  });
  it('끝까지 다시 쓰면 체인 안에서는 못 잡고 앵커가 잡음(anchor_mismatch)', async () => {
    const rows = await chainOf(3);
    const anchor = { chainId: CHAIN, chainSeq: 2, rowHash: rows[1]!.rowHash };
    let head = { lastSeq: 0, lastHash: AUDIT_GENESIS_HASH };
    const rewritten: AuditLogRow[] = [];
    for (const r of rows) {
      const n = await appendAuditRow(head, { ...base(r.at), field: 'account' });
      rewritten.push(n);
      head = { lastSeq: n.chainSeq, lastHash: n.rowHash };
    }
    expect((await verifyAuditChain(rewritten, { chainId: CHAIN })).ok).toBe(true);
    const r = await verifyAuditChain(rewritten, { chainId: CHAIN, anchors: [anchor] });
    expect(r.ok).toBe(false);
    expect(r.problems).toContainEqual(expect.objectContaining({ seq: 2, code: 'anchor_mismatch' }));
    expect((await verifyAuditChain(rows, { chainId: CHAIN, anchors: [anchor, { ...anchor, chainSeq: 9 }] })).problems).toContainEqual(
      expect.objectContaining({ seq: 9, code: 'anchor_missing_row' }),
    );
  });
  it('다른 체인이 섞이거나, 같은 순번이 두 번이거나, 1번부터가 아니면 실패', async () => {
    const rows = await chainOf(2);
    expect((await verifyAuditChain([rows[0]!, { ...rows[1]!, chainId: '00000000-0000-0000-0000-000000000000' }], { chainId: CHAIN })).problems[0]).toMatchObject({ code: 'chain_mixed' });
    expect((await verifyAuditChain([rows[0]!, rows[0]!, rows[1]!], { chainId: CHAIN })).problems[0]).toMatchObject({ code: 'seq_duplicate' });
    expect((await verifyAuditChain([rows[1]!], { chainId: CHAIN })).problems[0]).toMatchObject({ seq: 2, code: 'seq_gap' });
  });
  it('중간부터 검증: 시작 순번·앞 해시를 주면 그 뒤만 검사', async () => {
    const rows = await chainOf(4);
    expect(await verifyAuditChain(rows.slice(2), { chainId: CHAIN, start: { seq: 3, prevHash: rows[1]!.rowHash } })).toEqual({ ok: true, checked: 2, problems: [] });
  });
  it('재현할 수 없는 행은 bad_row로 실패(통과 처리 안 함), 빈 목록은 통과', async () => {
    const rows = await chainOf(2);
    const r = await verifyAuditChain([rows[0]!, { ...rows[1]!, at: 'later' }], { chainId: CHAIN });
    expect(r.problems[0]).toMatchObject({ seq: 2, code: 'bad_row' });
    expect(await rootVerify([], { chainId: CHAIN })).toEqual({ ok: true, checked: 0, problems: [] });
  });
});

describe('checkAuditMetaKeys', () => {
  it('허용 목록 밖의 키(중첩 포함)를 돌려줌', () => {
    expect(checkAuditMetaKeys({ count: 1, field: 'rrn' }, ['count', 'field'])).toEqual([]);
    expect(checkAuditMetaKeys({ count: 1, name: '김민준', nested: { phone: '010' } }, ['count', 'nested'])).toEqual(['name', 'nested.phone']);
  });
});

describe('리뷰 반영', () => {
  it('행이 하나도 없는데 앵커가 있으면 anchor_missing_row(체인 통째 삭제 탐지)', async () => {
    const r = await verifyAuditChain([], { chainId: CHAIN, anchors: [{ chainId: CHAIN, chainSeq: 5, rowHash: 'a'.repeat(64) }] });
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toMatchObject({ seq: 5, code: 'anchor_missing_row' });
  });
  it('기대한 체인이 아닌 행은 chain_mixed, 다른 체인 앵커는 anchor_other_chain', async () => {
    const rows = await chainOf(2);
    const other = '00000000-0000-0000-0000-000000000000';
    expect((await verifyAuditChain(rows, { chainId: other })).problems[0]).toMatchObject({ code: 'chain_mixed' });
    const r = await verifyAuditChain(rows, { chainId: CHAIN, anchors: [{ chainId: other, chainSeq: 1, rowHash: rows[0]!.rowHash }] });
    expect(r.problems).toContainEqual(expect.objectContaining({ code: 'anchor_other_chain' }));
  });
  it('start 이전 순번의 앵커는 검사 범위 밖(오탐 없음)', async () => {
    const rows = await chainOf(4);
    const r = await verifyAuditChain(rows.slice(2), {
      chainId: CHAIN,
      start: { seq: 3, prevHash: rows[1]!.rowHash },
      anchors: [{ chainId: CHAIN, chainSeq: 1, rowHash: rows[0]!.rowHash }],
    });
    expect(r.ok).toBe(true);
  });
  it('DB의 meta::text를 그대로 받으면(metaText) 1.0 같은 값도 PG와 같은 바이트', () => {
    const f = toFields(golden.rows[0]!.input);
    expect(auditCanonicalText({ ...f, meta: { a: 1 }, metaText: '{"a": 1.0}' })).toContain(', {"a": 1.0}, ');
  });
  it('1970년 이전 소수 초도 올바르게', () => {
    expect(pgTimestampUs('1969-12-31T23:59:59.5Z')).toBe('1969-12-31T23:59:59.500000');
    expect(pgTimestampUs('1969-12-31T23:59:59.000001Z')).toBe('1969-12-31T23:59:59.000001');
  });
});

describe('해시 v2(D-032) — 칸 귀속이 해시에 묶인다', () => {
  const f = (over: Partial<AuditRowFields>): AuditRowFields => ({ ...toFields(golden.rows[1]!.input), ...over });
  it('field↔purpose 맞바꿈, NULL 위치 이동은 다른 해시(v1 concat_ws에서는 같았음)', async () => {
    const p = AUDIT_GENESIS_HASH;
    const a = await computeAuditRowHash(p, f({ field: 'rrn', purpose: null }));
    expect(await computeAuditRowHash(p, f({ field: null, purpose: 'rrn' }))).not.toBe(a);
    const b = await computeAuditRowHash(p, f({ entityType: null, field: 'x' }));
    expect(await computeAuditRowHash(p, f({ entityType: 'x', field: null }))).not.toBe(b);
  });
  it('값 안의 구분자·따옴표는 이스케이프되어 칸 경계를 흐리지 못한다', async () => {
    const p = AUDIT_GENESIS_HASH;
    const a = await computeAuditRowHash(p, f({ userAgent: 'a", "b', field: null }));
    expect(await computeAuditRowHash(p, f({ userAgent: 'a', field: 'b' }))).not.toBe(a);
  });
  it('hash_version: 생략 = 2, 2 외는 bad_version(검증은 bad_row로 보고)', async () => {
    expect(auditCanonicalText(f({ hashVersion: 2 }))).toBe(auditCanonicalText(f({})));
    expect(auditCanonicalText(f({})).startsWith('[2, ')).toBe(true);
    expect(() => auditCanonicalText(f({ hashVersion: 1 }))).toThrow(/bad_version/);
    const row = await appendAuditRow({ lastSeq: 0, lastHash: AUDIT_GENESIS_HASH }, { ...f({}), chainId: golden.rows[1]!.input.chain });
    const r = await verifyAuditChain([{ ...row, hashVersion: 1 }], { chainId: row.chainId });
    expect(r.problems[0]).toMatchObject({ code: 'bad_row' });
  });
});
