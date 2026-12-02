import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { bearer, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// 보험사 참조 목록: 업권별, 비활성 제외, 팩스번호 원문은 내보내지 않음(있음/없음만)
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let P: KeyedUser;
beforeAll(async () => {
  t = await startTestApp();
  ({ planner: P } = await orgWithKeyedPlanner(t, 'in'));
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name, active) values (1, 'ga', '가나손해보험', '가나', true), (2, 'da', '다라생명', '다라', true), (3, 'old', '옛손해', '옛', false);
    insert into ref.insurer_line (insurer_id, line, claim_fax_number, verified_at, supports_group_insurance, claim_fax_mode, call_center_phone) values
      (1, 'non_life', '0212345678', '2026-11-01', true, 'fixed', '15881234'), (2, 'life', null, null, false, 'customer_issued', null), (3, 'non_life', null, null, false, 'unknown', null)`);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('GET /v1/insurers', () => {
  it('업권별 활성 보험사만, 팩스는 있음/없음만', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/v1/insurers?line=non_life', headers: bearer(P.fresh) });
    expect(r.json()).toEqual({ items: [{ id: 1, code: 'ga', name: '가나손해보험', shortName: '가나', faxAvailable: true, supportsGroupInsurance: true, claimFaxMode: 'fixed', callCenterPhone: '15881234' }] });
    expect(r.body).not.toContain('0212345678');
    expect((await t.app.inject({ method: 'GET', url: '/v1/insurers?line=life', headers: bearer(P.fresh) })).json().items.map((i: { id: number }) => i.id)).toEqual([2]);
    expect((await t.app.inject({ method: 'GET', url: '/v1/insurers?line=car', headers: bearer(P.fresh) })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: '/v1/insurers?line=life' })).statusCode).toBe(401);
  });
});

describe('GET /v1/claim-form-layouts/:id(·/pdf)', () => {
  // 원본 양식 PDF 는 내용 해시로 찾는다(양식 버킷·BZ_FORMS_DIR). 게시 양식만, 원본이 없으면 basePdfAvailable false·pdf 404
  const PDF = new TextEncoder().encode('%PDF-1.4 test');
  const SHA = createHash('sha256').update(PDF).digest('hex');
  let app: TestApp;
  let U: KeyedUser;
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    app = await startTestApp({
      formPdf: { get: async (sha) => (sha === SHA ? PDF : null), has: async (sha) => sha === SHA },
    });
    ({ planner: U } = await orgWithKeyedPlanner(app, 'fl'));
    await app.pg.exec(`insert into ref.insurer (id, code, name, short_name, active) values (1, 'ga', '가나손해보험', '가나', true)`);
    await app.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', '{}'::jsonb, now())`);
    for (const sha of [SHA, '0'.repeat(64)])
      await app.pg.query(`insert into ref.form_document (sha256, title) values (decode($1, 'hex'), 'ga')`, [sha]);
    const q = async (sha: string | null, status: string, version: number) =>
      (
        await app.pg.query<{ id: string }>(
          `insert into ref.claim_form_layout (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
           select id, 1, $3, $4, decode($1, 'hex'), '[{"source":"field.a","kind":"text","page":1,"x":1,"y":2}]'::jsonb, $2 from ref.claim_template limit 1 returning id`,
          [sha, status, version, sha ? 'ga/general.pdf' : null],
        )
      ).rows[0]!.id;
    ids.ok = await q(SHA, 'published', 1);
    ids.missing = await q('0'.repeat(64), 'published', 2);
    ids.draft = await q(SHA, 'draft', 3);
  }, 180_000);
  afterAll(async () => {
    await app?.close();
  });
  const get = (url: string) => app.app.inject({ method: 'GET', url, headers: bearer(U.fresh) });
  it('배치와 원본 PDF 유무, 원본 PDF 바이트', async () => {
    const r = await get(`/v1/claim-form-layouts/${ids.ok}`);
    expect(r.json()).toEqual({ id: ids.ok, fieldMap: [{ source: 'field.a', kind: 'text', page: 1, x: 1, y: 2 }], basePdfAvailable: true });
    const pdf = await get(`/v1/claim-form-layouts/${ids.ok}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(new Uint8Array(pdf.rawPayload)).toEqual(PDF);
  });
  it('원본이 서버에 없으면 basePdfAvailable false·pdf 404, draft 는 404, 로그인 필요', async () => {
    expect((await get(`/v1/claim-form-layouts/${ids.missing}`)).json().basePdfAvailable).toBe(false);
    expect((await get(`/v1/claim-form-layouts/${ids.missing}/pdf`)).statusCode).toBe(404);
    expect((await get(`/v1/claim-form-layouts/${ids.draft}`)).statusCode).toBe(404);
    expect((await app.app.inject({ method: 'GET', url: `/v1/claim-form-layouts/${ids.ok}/pdf` })).statusCode).toBe(401);
  });
});
