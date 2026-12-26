import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@yuzu/db';
import type { SeedFile } from '@yuzu/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { verifyChain } from '../src/tasks/audit-verify';
import { dispatchOnce, runDispatch, type OutboxEvent } from '../src/tasks/outbox-dispatch';
import { importSeed, isOldPath, SeedImportError } from '../src/tasks/seed-import';

vi.setConfig({ testTimeout: 60_000 });
let pg: PGlite;
beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
}, 120_000);
afterAll(async () => {
  await pg?.close();
});

const DATA = fileURLToPath(new URL('../../../data', import.meta.url));
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const repoFiles = (): SeedFile[] =>
  walk(DATA)
    .filter((p) => p.endsWith('.json'))
    .map((p) => ({ path: relative(DATA, p).split(sep).join('/'), data: JSON.parse(readFileSync(p, 'utf8')) as unknown }));

describe('data/ 시드 import(TASK-052)', () => {
  it('저장소 data/를 그대로 반영하고, 다시 돌리면 바뀌는 것이 없다(멱등)', async () => {
    const files = repoFiles();
    // .old 표식 경로는 importSeed 가 거른다(files 에는 남겨 두어 그 필터를 함께 검사한다)
    const n = files.filter((f) => f.path.startsWith('claim-templates/') && !isOldPath(f.path)).length;
    expect(await importSeed(pg, files)).toMatchObject({ templates: { inserted: n, updated: 0, unchanged: 0 } });
    expect(await importSeed(pg, files)).toMatchObject({ templates: { inserted: 0, updated: 0, unchanged: n } });
    expect((await pg.query<{ n: number }>(`select count(*)::int n from ref.claim_template`)).rows[0]!.n).toBe(n);
  });

  const nonLife = () => repoFiles().find((f) => f.path === 'claim-templates/non_life/v1.json')!;
  // 실제 data/ 보험사 id(손보 1~99·생명 101~199·공제 201~)와 겹치지 않게 — 앞 테스트가 실제 시드(양식 배치 포함)를 이미 넣어 둔다
  const insurer = { path: 'insurers/ganada.json', data: { schemaVersion: 1, id: 9001, code: 'ganada', name: '가나다손해보험', shortName: '가나다', callCenterPhone: '15881234', kind: 'mutual_aid', lines: [{ line: 'non_life', claimFaxNumber: '0212345678', claimFaxMode: 'fixed', faxSource: 'official', sourceUrl: 'https://example.com', verifiedAt: '2026-11-01' }] } };
  const layout = (status: string) => ({
    path: 'claim-forms/non_life/ganada/v1.json',
    data: { schemaVersion: 1, templateLine: 'non_life', templateVersion: 1, insurer: 'ganada', version: 1, status, basePdf: null, fieldMap: [{ source: 'field.accident_detail_mode', kind: 'check', page: 1, x: 1, y: 1, value: 'attached' }] },
  });

  const formDocs = (documents: unknown[], tags = [{ group: 'doc', key: 'claim_form', label: '보험금 청구서' }, { group: 'state', key: 'unused', label: '미사용' }]) => ({
    path: 'claim-forms/documents.json',
    data: { schemaVersion: 1, tags, documents },
  });

  it('원본 양식 등록부: 문서·태그를 넣고, 다시 돌리면 태그 집합을 파일대로 맞춘다. 등록부에 없는 원본 PDF 를 쓰는 배치는 거부', async () => {
    const sha = 'cd'.repeat(32);
    const doc = (tags: string[]) => ({ sha256: sha, title: '가나다 확인서', insurer: 'ganada', bytes: 1234, file: 'dental/가나다.pdf', tags });
    const tagsOf = async () =>
      (
        await pg.query<{ t: string }>(
          `select t.grp || ':' || t.key t from ref.form_document_tag dt join ref.form_tag t on t.id = dt.tag_id where dt.sha256 = decode($1, 'hex') order by 1`,
          [sha],
        )
      ).rows.map((r) => r.t);
    const r = await importSeed(pg, [nonLife(), insurer, formDocs([doc(['doc:claim_form', 'state:unused'])])]);
    expect(r.formDocuments).toEqual({ documents: 1, tags: 2 });
    expect(await tagsOf()).toEqual(['doc:claim_form', 'state:unused']);
    await importSeed(pg, [nonLife(), insurer, formDocs([{ ...doc(['doc:claim_form']), title: '가나다 청구서' }])]);
    expect(await tagsOf()).toEqual(['doc:claim_form']);
    const row = await pg.query<{ title: string; insurer_id: number; byte_size: number }>(
      `select title, insurer_id, byte_size from ref.form_document where sha256 = decode($1, 'hex')`,
      [sha],
    );
    expect(row.rows[0]).toEqual({ title: '가나다 청구서', insurer_id: 9001, byte_size: 1234 });
    const orphan = { ...layout('draft'), data: { ...layout('draft').data, basePdf: { key: 'x.pdf', sha256: 'ef'.repeat(32) } } };
    await expect(importSeed(pg, [nonLife(), insurer, orphan, formDocs([])])).rejects.toThrow(/documents\.json에 없다/);
  });

  it('보험사·업권 접수 정보·양식 배치를 넣고, 팩스번호를 고치면 반영한다', async () => {
    const tpl = nonLife();
    const r = await importSeed(pg, [tpl, insurer, layout('draft')]);
    expect(r).toMatchObject({ insurers: 1, insurerLines: 1, layouts: { inserted: 1 } });
    const changed = { ...insurer, data: { ...insurer.data, lines: [{ ...insurer.data.lines[0], claimFaxNumber: '0299998888' }] } };
    await importSeed(pg, [tpl, changed, layout('draft')]);
    expect((await pg.query<{ f: string }>(`select claim_fax_number f from ref.insurer_line where insurer_id = 9001`)).rows[0]!.f).toBe('0299998888');
    // draft 양식의 원본 PDF 만 바뀌어도 반영한다(배치만 비교·갱신하면 놓쳤다)
    const pdf = { key: 'forms/ganada-v1.pdf', sha256: 'ab'.repeat(32) };
    const withPdf = { ...layout('draft'), data: { ...layout('draft').data, basePdf: pdf } };
    const docs = formDocs([{ sha256: pdf.sha256, title: '가나다 청구서', insurer: 'ganada', bytes: 10, file: 'ganada.pdf', tags: [] }]);
    expect((await importSeed(pg, [tpl, changed, withPdf, docs])).layouts).toMatchObject({ updated: 1 });
    const row = await pg.query<{ k: string; h: string }>(
      `select base_pdf_key k, encode(base_pdf_sha256, 'hex') h from ref.claim_form_layout l join ref.insurer i on i.id = l.insurer_id where i.code = 'ganada'`,
    );
    expect(row.rows[0]).toEqual({ k: pdf.key, h: pdf.sha256 });
  });

  it('실제 data/ 보험사 시드를 적재하고 mode별 건수·고객센터 번호가 시드와 일치한다(D-053 T2-3)', async () => {
    const files = repoFiles().filter((f) => f.path.startsWith('insurers/') && !isOldPath(f.path));
    const want: Record<string, number> = {};
    for (const f of files)
      for (const l of (f.data as { lines: { claimFaxMode?: string; claimFaxNumber: string | null }[] }).lines) {
        const m = l.claimFaxMode ?? (l.claimFaxNumber ? 'fixed' : 'unknown');
        want[m] = (want[m] ?? 0) + 1;
      }
    await importSeed(pg, [nonLife(), ...files]);
    const ids = files.map((f) => (f.data as { id: number }).id);
    const rows = (await pg.query<{ m: string; n: number }>(`select claim_fax_mode m, count(*)::int n from ref.insurer_line where insurer_id = any($1::int[]) group by 1`, [ids])).rows;
    const phones = (await pg.query<{ c: string | null }>(`select call_center_phone c from ref.insurer_line where insurer_id = any($1::int[])`, [ids])).rows.map((r) => r.c).sort();
    const wantPhones = files.flatMap((f) => { const d = f.data as { callCenterPhone?: string | null; lines: unknown[] }; return d.lines.map(() => d.callCenterPhone ?? null); }).sort();
    expect(phones).toEqual(wantPhones);
    expect(Object.fromEntries(rows.map((r) => [r.m, r.n]))).toEqual(want);
    expect((await pg.query<{ n: number }>(`select count(*)::int n from ref.insurer_line where insurer_id = any($1::int[]) and claim_fax_mode = 'fixed' and claim_fax_number is null`, [ids])).rows[0]!.n).toBe(0);
    expect((await pg.query<{ n: number }>(`select count(*)::int n from ref.insurer_line where insurer_id = any($1::int[]) and claim_fax_mode = 'customer_issued' and claim_fax_number is not null`, [ids])).rows[0]!.n).toBe(0);
  });

  it('두 컬럼 CHECK: fixed는 팩스 필수, customer_issued는 NULL 허용, 고객센터 번호 형식', async () => {
    await importSeed(pg, [nonLife(), insurer]);
    expect((await pg.query<{ m: string; c: string }>(`select claim_fax_mode m, call_center_phone c from ref.insurer_line where insurer_id = 9001`)).rows[0]).toEqual({ m: 'fixed', c: '15881234' });
    await pg.query(`update ref.insurer_line set claim_fax_mode = 'customer_issued', claim_fax_number = null where insurer_id = 9001`);
    await expect(pg.query(`update ref.insurer_line set claim_fax_mode = 'fixed' where insurer_id = 9001`)).rejects.toThrow(/insurer_line_fax_mode_number/);
    await expect(pg.query(`update ref.insurer_line set claim_fax_number = '0212345678' where insurer_id = 9001`)).rejects.toThrow(/insurer_line_fax_mode_number/);
    await expect(pg.query(`update ref.insurer_line set call_center_phone = '02-1' where insurer_id = 9001`)).rejects.toThrow(/call_center_phone_check/);
  });

  it('검증 실패면 아무것도 쓰지 않는다, 게시된 템플릿 내용을 바꾸면 실패(새 버전 필요)', async () => {
    const bad = { ...insurer, data: { ...insurer.data, lines: [{ line: 'non_life', claimFaxNumber: '02-1234' }] } };
    await expect(importSeed(pg, [nonLife(), bad])).rejects.toThrow(SeedImportError);
    const pub = { ...nonLife(), data: { ...(nonLife().data as object), status: 'published' } };
    await importSeed(pg, [pub]);
    const edited = { ...pub, data: { ...(pub.data as object), title: '바뀐 제목' } };
    await expect(importSeed(pg, [edited])).rejects.toThrow(/새 버전/);
    // 중첩 속성만 바뀐 경우(최상위 키 목록에 없는 label)도 바뀐 것으로 본다
    const d = pub.data as unknown as { sections: { label: string }[] };
    const nested = { ...pub, data: { ...d, sections: [{ ...d.sections[0]!, label: '바뀐 섹션' }, ...d.sections.slice(1)] } };
    await expect(importSeed(pg, [nested])).rejects.toThrow(/새 버전/);
  });

  it('--forms-insert-only: 양식은 없는 것만 넣고, DB 에서 고친 템플릿·배치·등록부·태그는 그대로 둔다(정본은 DB)', async () => {
    const pub = { ...nonLife(), data: { ...(nonLife().data as object), status: 'published' } };
    const sha = '9a'.repeat(32);
    const doc = { sha256: sha, title: '파일 제목', insurer: null, bytes: 5, file: 'x.pdf', tags: ['doc:claim_form'] };
    await importSeed(pg, [pub, insurer, layout('published'), formDocs([doc])]);
    // 내부 작업자 도구가 고친 것처럼
    await pg.query(`update ref.form_document set title = 'DB 제목' where sha256 = decode($1, 'hex')`, [sha]);
    await pg.query(`delete from ref.form_document_tag where sha256 = decode($1, 'hex')`, [sha]);
    await pg.query(`update ref.form_tag set label = 'DB 라벨' where grp = 'doc' and key = 'claim_form'`);
    // 파일 쪽 내용이 달라도(게시본이라 원래면 "새 버전" 오류) 건드리지 않는다
    const edited = { ...pub, data: { ...(pub.data as object), title: '바뀐 제목' } };
    const changedLayout = { ...layout('published'), data: { ...layout('published').data, fieldMap: [] } };
    const newSha = '9b'.repeat(32);
    const r = await importSeed(
      pg,
      [edited, insurer, changedLayout, formDocs([{ ...doc, title: '파일 제목2' }, { ...doc, sha256: newSha, title: '새 양식' }])],
      { formsInsertOnly: true },
    );
    expect(r).toMatchObject({ templates: { updated: 0 }, layouts: { updated: 0, inserted: 0 } });
    const title = async (h: string) =>
      (await pg.query<{ t: string }>(`select title t from ref.form_document where sha256 = decode($1, 'hex')`, [h])).rows[0]?.t;
    expect(await title(sha)).toBe('DB 제목');
    expect(await title(newSha)).toBe('새 양식');
    const tags = await pg.query(`select 1 from ref.form_document_tag where sha256 = decode($1, 'hex')`, [sha]);
    expect(tags.rows).toHaveLength(0);
    const label = await pg.query<{ l: string }>(`select label l from ref.form_tag where grp = 'doc' and key = 'claim_form'`);
    expect(label.rows[0]!.l).toBe('DB 라벨');
    await expect(importSeed(pg, [pub], { formsInsertOnly: true, overwritePublished: true })).rejects.toThrow(/함께 쓸 수 없다/);
  });

  it('--forms-insert-only: DB 템플릿이 저장소 파일과 다르면 그 템플릿에 새 배치를 넣지 않는다(파일 기준으로만 검사했으므로)', async () => {
    const pub = { ...nonLife(), data: { ...(nonLife().data as object), status: 'published' } };
    await importSeed(pg, [pub, insurer, layout('published')]);
    const v2 = { path: 'claim-forms/non_life/ganada/v2.json', data: { ...layout('draft').data, version: 2 } };
    // 파일과 DB 가 같으면 새 배치를 넣는다(상태 차이는 --publish-drafts 때문일 수 있어 보지 않는다)
    const asDraft = { ...pub, data: { ...(pub.data as object), status: 'draft' } };
    expect(await importSeed(pg, [asDraft, insurer, v2], { formsInsertOnly: true, publishDrafts: true })).toMatchObject({ layouts: { inserted: 1 } });
    // 내부 도구가 같은 번호 템플릿 내용을 바꾼 것처럼(파일과 달라짐)
    const v3 = { path: 'claim-forms/non_life/ganada/v3.json', data: { ...layout('published').data, version: 3 } };
    const edited = { ...pub, data: { ...(pub.data as object), title: '파일 제목' } };
    await expect(importSeed(pg, [edited, insurer, v3], { formsInsertOnly: true })).rejects.toThrow(/저장소 파일과 다르다/);
    const n = await pg.query(`select 1 from ref.claim_form_layout where version = 3`);
    expect(n.rows).toHaveLength(0);
  });
});

const T1 = '00000000-0000-4000-8000-0000000000a1';
const T2 = '00000000-0000-4000-8000-0000000000b2';
describe('아웃박스 디스패처(TASK-017)', () => {
  beforeAll(async () => {
    await pg.exec(`insert into app.tenant (id, kind, name) values ('${T1}', 'solo', 'A'), ('${T2}', 'solo', 'B');
      insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id, payload) values
        ('${T1}', 'claim.signed', 'claim', gen_random_uuid(), '{"n":1}'), ('${T2}', 'claim.signed', 'claim', gen_random_uuid(), '{"n":2}'),
        ('${T2}', 'claim.sent', 'claim', gen_random_uuid(), '{}'), ('${T1}', 'unknown.thing', 'x', gen_random_uuid(), '{}')`);
  });

  it('bz_jobs로 테넌트마다 처리: 성공은 dispatched_at, 실패는 attempts·last_error, 핸들러 없는 종류는 남김', async () => {
    const seen: OutboxEvent[] = [];
    let failSent = true;
    const handlers = {
      'claim.signed': async (e: OutboxEvent) => void seen.push(e),
      'claim.sent': async () => {
        if (failSent) throw new Error('vendor down');
      },
    };
    expect(await dispatchOnce(pg, handlers, { role: 'bz_jobs' })).toEqual({ dispatched: 2, failed: 1, skippedNoHandler: 1, failedTenants: 0 });
    expect(seen.map((e) => e.tenantId).sort()).toEqual([T1, T2]);
    const failed = (await pg.query<{ attempts: number; last_error: string }>(`select attempts, last_error from app.outbox_event where type = 'claim.sent'`)).rows[0]!;
    expect(failed).toEqual({ attempts: 1, last_error: 'Error: vendor down' });
    failSent = false;
    expect(await dispatchOnce(pg, handlers, { role: 'bz_jobs' })).toEqual({ dispatched: 1, failed: 0, skippedNoHandler: 1, failedTenants: 0 });
    expect(await dispatchOnce(pg, handlers, { role: 'bz_jobs' })).toEqual({ dispatched: 0, failed: 0, skippedNoHandler: 1, failedTenants: 0 });
  });

  it('처리기 없는 이벤트가 배치를 채워도 뒤의 처리 가능한 이벤트를 막지 않는다', async () => {
    await pg.exec(`insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id, created_at) values
      ('${T1}', 'nobody.handles', 'x', gen_random_uuid(), now() - interval '1 hour'),
      ('${T1}', 'nobody.handles', 'x', gen_random_uuid(), now() - interval '1 hour'),
      ('${T1}', 'late.event', 'x', gen_random_uuid(), now())`);
    const r = await dispatchOnce(pg, { 'late.event': async () => undefined }, { role: 'bz_jobs', batch: 1 });
    expect(r.dispatched).toBe(1);
    expect(r.skippedNoHandler).toBeGreaterThanOrEqual(2);
  });

  it('처리기가 DB 오류로 트랜잭션을 중단시켜도 그 이벤트만 실패로 기록하고 같은 테넌트의 다음 이벤트를 처리한다', async () => {
    await pg.exec(`insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id, created_at) values
      ('${T2}', 'db.breaks', 'x', gen_random_uuid(), now() - interval '1 minute'),
      ('${T2}', 'db.ok', 'x', gen_random_uuid(), now())`);
    const r = await dispatchOnce(
      pg,
      {
        'db.breaks': async () => void (await pg.query('select * from no_such_table')),
        'db.ok': async () => undefined,
      },
      { role: 'bz_jobs' },
    );
    expect(r).toMatchObject({ dispatched: 1, failed: 1, failedTenants: 0 });
    const broke = (
      await pg.query<{ attempts: number; last_error: string }>(
        `select attempts, last_error from app.outbox_event where type = 'db.breaks'`,
      )
    ).rows[0]!;
    expect(broke.attempts).toBe(1);
    expect(broke.last_error).toContain('no_such_table');
  });

  it('테넌트 트랜잭션이 롤백되면 그 안의 성공 건은 보고에 넣지 않는다(이벤트도 그대로 남음)', async () => {
    await pg.exec(`insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id, created_at) values
      ('${T1}', 'rb.ok', 'x', gen_random_uuid(), now() - interval '1 minute'),
      ('${T1}', 'rb.break', 'x', gen_random_uuid(), now())`);
    const r = await dispatchOnce(
      pg,
      {
        'rb.ok': async () => undefined,
        // savepoint 를 먼저 풀어 버려 실패 처리의 rollback to savepoint 까지 실패 → 테넌트 트랜잭션 롤백
        'rb.break': async () => {
          await pg.query('release savepoint outbox_event');
          throw new Error('boom');
        },
      },
      { role: 'bz_jobs' },
    );
    expect(r).toMatchObject({ dispatched: 0, failed: 0, failedTenants: 1 });
    expect(r.tenantErrors).toEqual([{ tenantId: expect.any(String), error: expect.any(String) }]); // 원인을 남긴다
    const left = await pg.query<{ n: number }>(
      `select count(*)::int as n from app.outbox_event where type = 'rb.ok' and dispatched_at is null`,
    );
    expect(left.rows[0]!.n).toBe(1);
    await pg.exec(`delete from app.outbox_event where type in ('rb.ok', 'rb.break')`);
  });

  it('loop 중 DB 연결이 끊기면(쿼리 전부 실패) 같은 연결로 재시도하지 않고 던진다(프로세스 재시작)', async () => {
    const dead = { query: () => Promise.reject(new Error('Connection terminated')) };
    await expect(runDispatch(dead, { loop: true, intervalMs: 1, onReport: () => undefined })).rejects.toThrow(
      'Connection terminated',
    );
  });

  it('최대 시도에 닿은 이벤트는 더 잡지 않는다', async () => {
    await pg.exec(`insert into app.outbox_event (tenant_id, type, aggregate_type, aggregate_id, attempts) values ('${T1}', 'claim.sent', 'claim', gen_random_uuid(), 8)`);
    expect((await dispatchOnce(pg, { 'claim.sent': async () => undefined }, { role: 'bz_jobs', maxAttempts: 8 })).dispatched).toBe(0);
  });
});

describe('감사 체인 검증(TASK-017, D-032)', () => {
  const append = (meta: string) =>
    pg.query(`select audit.append($1::uuid, 'system', null, 'purge', 'customer', gen_random_uuid(), null, null, null, '203.0.113.7', 'ua', null, $2::jsonb)`, [T2, meta]);
  beforeAll(async () => {
    for (const m of ['{"n": 1}', '{"n": 1.0, "k": "가"}', '{}', '{"x": [1, 2]}']) await append(m);
  });

  it('처음부터 다시 계산하면 일치(meta::text 원문·UTC 마이크로초 시각), bz_jobs 권한으로', async () => {
    expect(await verifyChain(pg, T2, { role: 'bz_jobs' })).toMatchObject({ ok: true, checked: 4, problems: [] });
  });

  it('행 내용을 바꾸면 그 순번에서 hash_mismatch', async () => {
    await pg.exec(`alter table audit.audit_log disable trigger audit_no_update;
      update audit.audit_log set meta = '{"n": 2}' where chain_id = '${T2}' and chain_seq = 2;`);
    const r = await verifyChain(pg, T2, { role: 'bz_jobs' });
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toMatchObject({ seq: 2, code: 'hash_mismatch' });
    await pg.exec(`update audit.audit_log set meta = '{"n": 1.0, "k": "가"}' where chain_id = '${T2}' and chain_seq = 2;
      alter table audit.audit_log enable trigger audit_no_update;`);
    expect((await verifyChain(pg, T2, { role: 'bz_jobs' })).ok).toBe(true);
  });

  it('끝 행을 지우면 chain_head와 맞지 않아 head_mismatch', async () => {
    await pg.exec(`alter table audit.audit_log disable trigger audit_no_update;
      delete from audit.audit_log where chain_id = '${T2}' and chain_seq = 4;
      alter table audit.audit_log enable trigger audit_no_update;`);
    const r = await verifyChain(pg, T2, { role: 'bz_jobs' });
    expect(r.problems).toEqual([expect.objectContaining({ code: 'head_mismatch' })]);
  });

  it('앵커부터 검증할 때 시작 해시는 앵커에서만 가져온다', async () => {
    await append('{"again": true}'); // seq 5(4가 지워져 체인은 이미 깨진 상태)
    const h2 = (await pg.query<{ h: Uint8Array }>(`select row_hash h from audit.audit_log where chain_id = $1 and chain_seq = 2`, [T2])).rows[0]!.h;
    await pg.query(`insert into audit.anchor (chain_id, chain_seq, row_hash, s3_object_key) values ($1, 2, $2, 'test')`, [T2, h2]);
    const r = await verifyChain(pg, T2, { role: 'bz_jobs', fromLastAnchor: true });
    expect(r.problems[0]).toMatchObject({ code: 'seq_gap', seq: 5 }); // 3 다음 4가 없음
  });
});

describe('약관류 문서 시드(FN-070, 0027)', () => {
  const legal = () => repoFiles().filter((f) => f.path.startsWith('legal/'));
  it('data/legal을 넣고 다시 돌리면 그대로, 본문 해시는 DB CHECK와 같다', async () => {
    const files = legal();
    expect(files.length).toBe(18); // 설계사 약관 v0~v3 + 처리방침 v0~v2 + 처리 위탁 v0~v3 + 고객 동의서 5종 v1 + 수집·이용 v2 + 고유식별 v2
    await importSeed(pg, files);
    expect((await importSeed(pg, files)).legal).toEqual({ inserted: 0, unchanged: files.length });
    const rows = (
      await pg.query<{ ok: boolean }>(
        `select body_sha256 = sha256(convert_to(body_text, 'UTF8')) ok from ref.consent_document where body_text is not null`,
      )
    ).rows;
    expect(rows.length).toBe(files.length);
    expect(rows.every((r) => r.ok)).toBe(true);
  });

  it('이미 넣은 버전의 본문을 바꾸면 실패한다(새 버전 파일을 추가해야), 행 직접 수정도 DB가 막는다', async () => {
    const f = legal().find((x) => x.path === 'legal/planner_terms/v0.json')!;
    const data = f.data as { body: string[] };
    await expect(importSeed(pg, [{ ...f, data: { ...data, body: [...data.body, '추가 문단'] } }])).rejects.toThrow(/새 버전/);
    await expect(
      pg.query(`update ref.consent_document set body_object_key = 'x' where consent_type = 'planner_terms'`),
    ).rejects.toThrow(/immutable/);
  });
});
