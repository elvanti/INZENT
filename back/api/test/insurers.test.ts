import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
