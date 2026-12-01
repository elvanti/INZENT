import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OPEN_RECLAIM_STATUSES } from '../../src/modules/claims/routes';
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
                   insert into ref.insurer_line (insurer_id, line, claim_fax_number, source_url, verified_at, claim_fax_mode) values (1, 'non_life', '0200000000', 'https://x', now(), 'fixed')`);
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

describe('reclaimClaim 재전송(I-2 수정: 같은 원본의 열린 재청구 draft 1개)', () => {
  const sentClaim = async () => {
    const o = (await call('POST', '/claims', body)).json();
    await call('PUT', `/claims/${o.id}/targets`, { targets: [{ insurerId: 1 }] });
    // 전송 완료 흐름은 API가 없어 DB에서 상태만 옮긴다(claims.test.ts와 같은 방식, 테스트 전용)
    await t.pg.exec(`alter table app.claim disable trigger claim_before_update; update app.claim set status = 'sent' where id = '${o.id}';
                     alter table app.claim enable trigger claim_before_update`);
    return o as { id: string };
  };
  it('같은 원본을 두 번 재청구하면 둘 다 201이고 같은 draft(같은 id·번호)를 돌려준다. Promise.all 2건을 더해도 재청구는 1건', async () => {
    const o = await sentClaim();
    const r1 = await call('POST', `/claims/${o.id}/reclaim`);
    const r2 = await call('POST', `/claims/${o.id}/reclaim`);
    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
    expect(r2.json().id).toBe(r1.json().id);
    expect(r2.json().claimNo).toBe(r1.json().claimNo);
    expect(await reclaimsOf(o.id)).toBe(1);
    const rs = await Promise.all([1, 2].map(() => call('POST', `/claims/${o.id}/reclaim`)));
    expect(rs.map((r) => [r.statusCode, r.json().id])).toEqual([
      [201, r1.json().id],
      [201, r1.json().id],
    ]);
    expect(await reclaimsOf(o.id)).toBe(1);
  });
  // B-1(review/R17-0018_review.md): "열림"이 draft 뿐이면 서명 대기 중 재전송이 새 draft 를 만들고, 그 뒤 원래 재청구를 되돌리면 막혔다
  const toStatus = (id: string, s: string) =>
    t.pg.exec(`alter table app.claim disable trigger user; update app.claim set status = '${s}' where id = '${id}';
               alter table app.claim enable trigger user`);
  it('B-1 ①: 재청구 R1 이 서명 대기(awaiting_signature)여도 다시 재청구하면 R1 을 그대로 돌려준다(새 draft 없음)', async () => {
    const o = await sentClaim();
    const r1 = (await call('POST', `/claims/${o.id}/reclaim`)).json();
    for (const s of ['awaiting_signature', 'signed', 'document_ready', 'sending', 'failed', 'partially_failed']) {
      await toStatus(r1.id, s);
      const r = await call('POST', `/claims/${o.id}/reclaim`);
      expect([s, r.statusCode, r.json().id]).toEqual([s, 201, r1.id]);
    }
    expect(await reclaimsOf(o.id)).toBe(1);
  });
  it('B-1 ②: 서명 대기 중 재전송 뒤에도 R1 을 draft 로 되돌릴 수 있다(409 reclaim_exists 회귀 없음)', async () => {
    const o = await sentClaim();
    const r1 = (await call('POST', `/claims/${o.id}/reclaim`)).json();
    await toStatus(r1.id, 'awaiting_signature');
    expect((await call('POST', `/claims/${o.id}/reclaim`)).json().id).toBe(r1.id);
    const cur = (await call('GET', `/claims/${r1.id}`)).json();
    const patch = await t.app.inject({
      method: 'PATCH',
      url: `/v1/claims/${r1.id}`,
      headers: bearer(token),
      payload: { version: cur.version, revertToDraft: true, signMode: cur.signMode, insuredName: cur.insuredName, accidentType: cur.accidentType, values: cur.values },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().status).toBe('draft');
  });
  it('R17-8: R1 이 partially_failed 일 때 재전송하면 같은 R1 이 오고, R1 재발송(→ sending)이 막히지 않는다', async () => {
    const o = await sentClaim();
    const r1 = (await call('POST', `/claims/${o.id}/reclaim`)).json();
    await toStatus(r1.id, 'partially_failed');
    const again = await call('POST', `/claims/${o.id}/reclaim`);
    expect([again.statusCode, again.json().id]).toEqual([201, r1.id]);
    await toStatus(r1.id, 'sending'); // 새 재청구가 없으니 0019 인덱스에 걸리지 않는다
    expect((await call('GET', `/claims/${r1.id}`)).json().status).toBe('sending');
    expect(await reclaimsOf(o.id)).toBe(1);
  });
  it('끝난 재청구(sent·canceled)가 있으면 새 재청구를 연다', async () => {
    const o = await sentClaim();
    let prev = (await call('POST', `/claims/${o.id}/reclaim`)).json().id as string;
    for (const s of ['sent', 'canceled']) {
      await toStatus(prev, s);
      const r = await call('POST', `/claims/${o.id}/reclaim`);
      expect([s, r.statusCode]).toEqual([s, 201]);
      expect(r.json().id).not.toBe(prev);
      prev = r.json().id;
    }
  });
  it('API 의 OPEN_RECLAIM_STATUSES 와 0019 인덱스 WHERE 의 상태 집합이 같다', async () => {
    const def = (await t.pg.query<{ d: string }>(`select indexdef d from pg_indexes where indexname = 'claim_one_open_reclaim'`)).rows[0]!.d;
    expect([...def.matchAll(/'([a-z_]+)'::app\.claim_status/g)].map((m) => m[1]).sort()).toEqual([...OPEN_RECLAIM_STATUSES].sort());
  });

  it('열린 재청구를 삭제하면 다시 재청구할 수 있다(새 draft)', async () => {
    const o = await sentClaim();
    const r1 = (await call('POST', `/claims/${o.id}/reclaim`)).json();
    expect((await t.app.inject({ method: 'DELETE', url: `/v1/claims/${r1.id}`, headers: bearer(token) })).statusCode).toBe(204);
    const r2 = await call('POST', `/claims/${o.id}/reclaim`);
    expect(r2.statusCode).toBe(201);
    expect(r2.json().id).not.toBe(r1.id);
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
