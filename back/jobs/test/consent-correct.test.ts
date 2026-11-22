import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import { resolveConsentStatus, type ConsentRecord } from '@bozone/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { correctConsent, ConsentCorrectError } from '../src/tasks/consent-correct';

// R66: consent:correct 태스크. bz_migrator(bz_owner 구성원)로 실행해 UPDATE 상속·audit.append EXECUTE·RLS 컨텍스트를 함께 확인한다.
vi.setConfig({ testTimeout: 60_000 });
const u = (n: string) => `00000000-0000-4000-8000-0000000066${n}`;
const [T1, T2, U1, U2, C1, C2, DOC] = [u('a1'), u('a2'), u('b1'), u('b2'), u('d1'), u('d2'), u('f1')];
const [R_FUT, R_PAST, R_OTHER, R_FUT2, R_FUT3] = [u('e1'), u('e2'), u('e3'), u('e4'), u('e5')];

let pg: PGlite;
// 검증 조회는 슈퍼유저(RLS 우회)로, 태스크는 bz_migrator 로 돌린다
const q = async <T>(s: string, p: unknown[] = []) => {
  await pg.exec('reset role');
  try {
    return (await pg.query<T>(s, p)).rows;
  } finally {
    await pg.exec('set role bz_migrator');
  }
};
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const input = (o: Partial<Parameters<typeof correctConsent>[1]> = {}) => ({
  tenantId: T1,
  recordId: R_FUT,
  grantedAt: ago(1),
  reason: '이관 시 시각 오입력',
  operator: 'ops-kim',
  ...o,
});
const auditRows = () =>
  q<{ tenant_id: string; actor_type: string; entity_id: string; meta: Record<string, string> }>(
    `select tenant_id, actor_type, entity_id, meta from audit.audit_log where action = 'consent_correct'`,
  );
const status = async (recordId: string) => {
  const r = (await q<{ g: string; c: string }>(
    `select granted_at::text g, created_at::text c from app.consent_record where id = $1`, [recordId]))[0]!;
  const rec: ConsentRecord = {
    id: recordId, customerId: C1, consentDocumentId: DOC, granted: true, method: 'paper_upload',
    evidenceFileId: u('99'),
    collectedByUserId: U1, grantedAt: new Date(r.g).toISOString(), createdAt: new Date(r.c).toISOString(),
  };
  return resolveConsentStatus(C1, 'collect_use', [rec],
    [{ id: DOC, consentType: 'collect_use', version: '1', effectiveAt: ago(24 * 365) }], new Date().toISOString()).state;
};

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  await pg.exec(`
    insert into app.tenant (id, kind, name) values ('${T1}', 'solo', 'A'), ('${T2}', 'solo', 'B');
    insert into app.app_user (id, email, password_hash, name) values ('${U1}', 'u1@x.com', 'h', '가'), ('${U2}', 'u2@x.com', 'h', '나');
    insert into app.membership (tenant_id, user_id, role, status, joined_at) values
      ('${T1}', '${U1}', 'owner', 'active', now()), ('${T2}', '${U2}', 'owner', 'active', now());
    insert into app.customer (id, tenant_id, owner_user_id, created_by_user_id, name, created_via) values
      ('${C1}', '${T1}', '${U1}', '${U1}', '고객1', 'manual'), ('${C2}', '${T2}', '${U2}', '${U2}', '고객2', 'manual');
    insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, effective_at)
      values ('${DOC}', 'collect_use', '1', '\\x00', 'k', now() - interval '1 year');
    insert into app.consent_record (id, tenant_id, customer_id, consent_document_id, granted, method, collected_by_user_id, granted_at) values
      ('${R_FUT}', '${T1}', '${C1}', '${DOC}', true, 'paper_upload', '${U1}', now() + interval '30 days'),
      ('${R_FUT2}', '${T1}', '${C1}', '${DOC}', true, 'paper_upload', '${U1}', now() + interval '30 days'),
      ('${R_PAST}', '${T1}', '${C1}', '${DOC}', true, 'paper_upload', '${U1}', now() - interval '2 days'),
      ('${R_FUT3}', '${T1}', '${C1}', '${DOC}', true, 'paper_upload', '${U1}', now() + interval '30 days'),
      ('${R_OTHER}', '${T2}', '${C2}', '${DOC}', true, 'paper_upload', '${U2}', now() + interval '30 days');
    update app.consent_record set created_at = now() - interval '2 hours' where id = '${R_FUT3}';
    create role bz_migrator login nosuperuser nobypassrls nocreaterole nocreatedb in role bz_owner;
    set role bz_migrator;
  `);
}, 120_000);
afterAll(async () => {
  await pg?.close();
});

describe('consent:correct 태스크(bz_migrator)', () => {
  it('거부: 미래가 아닌 기록, 미래 시각 입력, 다른 테넌트 기록, 잘못된 입력 — 변경·감사 없음', async () => {
    const bad = (o: Parameters<typeof input>[0]) => expect(correctConsent(pg, input(o))).rejects.toThrow(ConsentCorrectError);
    await bad({ recordId: R_PAST });
    await bad({ grantedAt: new Date(Date.now() + 3600_000).toISOString() });
    await bad({ recordId: R_OTHER }); // T1 컨텍스트에서 T2 기록
    await bad({ grantedAt: 'nope' });
    await bad({ reason: 'x'.repeat(501) });
    await bad({ operator: ' ' });
    expect(await auditRows()).toEqual([]);
    expect(await status(R_FUT)).toBe('invalid');
  });

  it('거부(C1·C3·C4): 느슨한 날짜·타임존 없음·동의서 효력 이전·created_at 이후·개인정보 reason·UUID 형식', async () => {
    const bad = (o: Parameters<typeof input>[0], re: RegExp) =>
      expect(correctConsent(pg, input(o))).rejects.toThrow(re);
    await bad({ grantedAt: '1' }, /ISO 8601/);
    await bad({ grantedAt: '2026-01-01' }, /ISO 8601/);
    await bad({ grantedAt: '2026-01-01T00:00:00' }, /ISO 8601/);
    await bad({ grantedAt: ago(24 * 400) }, /효력 기간/); // 동의서 effective_at(1년 전) 이전
    await bad({ recordId: R_FUT3, grantedAt: ago(1) }, /created_at/); // created_at 이 2시간 전
    await bad({ reason: '연락처 010-1234-5678' }, /개인정보/);
    await bad({ reason: '주민 900101-1234567' }, /개인정보/);
    await bad({ reason: 'a@b.com' }, /개인정보/);
    await bad({ grantedAt: '2026-02-30T00:00:00Z' }, /없는 날짜/);
    await bad({ reason: '주민 9001011234567' }, /개인정보/);
    await bad({ reason: '전화 01012345678' }, /개인정보/);
    await bad({ tenantId: 'abc' }, /UUID/);
    await bad({ recordId: 'abc' }, /UUID/);
    expect(await auditRows()).toEqual([]);
  });

  it('위양성 방지(C7): 문서·일시·13자리 숫자 reason 은 PII 로 보지 않는다(정정 단계까지 간다)', async () => {
    for (const reason of ['OPS-20261123-0042', '20261101 0900', '1234567890123', '티켓 2026110109001'])
      await expect(correctConsent(pg, input({ reason, dryRun: true }))).resolves.toMatchObject({ dryRun: true });
  });

  it('dry-run: 변경 0·감사 0, 바뀔 값만 보고', async () => {
    const r = await correctConsent(pg, input({ dryRun: true }));
    expect(r).toMatchObject({ record: R_FUT, dryRun: true, applied: false });
    expect(await status(R_FUT)).toBe('invalid');
    expect(await auditRows()).toEqual([]);
  });

  it('성공: granted_at 정정, status invalid → valid, 감사 1행(meta 정확, 개인정보 없음)', async () => {
    const at = ago(1);
    const r = await correctConsent(pg, input({ grantedAt: at }));
    expect(r).toMatchObject({ record: R_FUT, after: at, applied: true });
    expect(await status(R_FUT)).toBe('valid');
    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenant_id: T1, actor_type: 'operator', entity_id: R_FUT });
    expect(rows[0]!.meta).toEqual({ record: R_FUT, before: r.before, after: at, reason: '이관 시 시각 오입력', operator: 'ops-kim' });
    expect(new Date(r.before).getTime()).toBeGreaterThan(Date.now());
  });

  it('이미 정정된 기록은 재실행 거부(멱등: 두 번째는 미래가 아님)', async () => {
    await expect(correctConsent(pg, input())).rejects.toThrow(/미래 시각 기록이 아니다/);
    expect(await auditRows()).toHaveLength(1);
  });

  it('다른 테넌트 기록은 그 테넌트로만 정정된다', async () => {
    await expect(correctConsent(pg, input({ tenantId: T2, recordId: R_OTHER }))).resolves.toMatchObject({ applied: true });
    expect((await auditRows()).map((r) => r.tenant_id).sort()).toEqual([T1, T2].sort());
  });
});
