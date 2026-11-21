import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from '../support';

// 멱등성 리뷰(refactor/idempotency-review.md I-2): reclaimClaim·createClaim 재전송.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let token: string;
const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const body = { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } };

beforeAll(async () => {
  t = await startTestApp();
  const tpl = readFileSync(fileURLToPath(new URL('../../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나손해보험', '가나');
                   insert into ref.insurer_line (insurer_id, line, claim_fax_number, source_url, verified_at) values (1, 'non_life', '0200000000', 'https://x', now())`);
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'own@idem-rc.com', password: PW, name: 'o' } });
  const ol = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'own@idem-rc.com', password: PW } });
  const ownerTok = (await t.app.inject({ method: 'POST', url: '/v1/me/active-tenant', headers: bearer(ol.json().accessToken), payload: { tenantId: s.json().tenantId } })).json().accessToken;
  await t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(ownerTok), payload: { email: 'p@idem-rc.com', role: 'planner' } });
  const inv = mailToken(t.mails.at(-1)!);
  await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'p@idem-rc.com', password: PW, name: 'p' } });
  const pl = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'p@idem-rc.com', password: PW } })).json().accessToken;
  await t.app.inject({ method: 'POST', url: '/v1/auth/invitations/accept', headers: bearer(pl), payload: { token: inv } });
  token = (await t.app.inject({ method: 'POST', url: '/v1/me/active-tenant', headers: bearer(pl), payload: { tenantId: s.json().tenantId } })).json().accessToken;
}, 120_000);
afterAll(async () => {
  await t?.close();
});

const reclaimsOf = async (id: string) =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from app.claim where reclaim_of_id = $1`, [id])).rows[0]!.n;

describe('reclaimClaim 재전송', () => {
  it('현재 동작(결함 후보): 같은 원본을 두 번 재청구하면 둘 다 201, 서로 다른 draft 2건(번호도 2개)', async () => {
    const o = (await call('POST', '/claims', body)).json();
    await call('PUT', `/claims/${o.id}/targets`, { targets: [{ insurerId: 1 }] });
    // 전송 완료 흐름은 API가 없어 DB에서 상태만 옮긴다(claims.test.ts와 같은 방식, 테스트 전용)
    await t.pg.exec(`alter table app.claim disable trigger claim_before_update; update app.claim set status = 'sent' where id = '${o.id}';
                     alter table app.claim enable trigger claim_before_update`);
    const r1 = await call('POST', `/claims/${o.id}/reclaim`);
    const r2 = await call('POST', `/claims/${o.id}/reclaim`);
    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
    expect(r1.json().id).not.toBe(r2.json().id);
    expect(r2.json().claimNo).toBe(r1.json().claimNo + 1);
    expect(await reclaimsOf(o.id)).toBe(2);
    // Promise.all(PGlite 직렬)도 같다 → 합계 4
    const rs = await Promise.all([1, 2].map(() => call('POST', `/claims/${o.id}/reclaim`)));
    expect(rs.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(await reclaimsOf(o.id)).toBe(4);
  });
});

describe('createClaim 재전송', () => {
  it('현재 동작: 자연 키가 없어 같은 본문 2회 = 청구 2건(서로 다른 claimNo). 클라이언트 중복 방지에만 기댄다', async () => {
    const before = (await t.pg.query<{ n: number }>(`select count(*)::int n from app.claim`)).rows[0]!.n;
    const [a, b] = await Promise.all([call('POST', '/claims', body), call('POST', '/claims', body)]);
    expect([a!.statusCode, b!.statusCode]).toEqual([201, 201]);
    expect(a!.json().claimNo).not.toBe(b!.json().claimNo);
    expect((await t.pg.query<{ n: number }>(`select count(*)::int n from app.claim`)).rows[0]!.n).toBe(before + 2);
  });
});
