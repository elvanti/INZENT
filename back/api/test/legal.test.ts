import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, PW, startTestApp, type TestApp } from './support';

// FN-070 약관·처리방침·위탁 동의 버전: 공개 문서·버전 이력, 본인 동의 상태(/me/legal, /me.legalPending), 재동의, 격리
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tokA: string;
let tokB: string;
const ids: Record<string, string> = {};

async function addDoc(type: string, version: string, effectiveAt: string, body: string, requiresReconsent = false): Promise<string> {
  const r = await t.pg.query<{ id: string }>(
    `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, requires_reconsent, effective_at)
     values ($1, $2, sha256(convert_to($3, 'UTF8')), 'seed:test', $3, $4, $5) returning id`,
    [type, version, body, requiresReconsent, effectiveAt],
  );
  return r.rows[0]!.id;
}
async function login(tag: string): Promise<string> {
  const email = `${tag}@legal.com`;
  await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: tag } });
  return (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } })).json().accessToken;
}
const call = (method: 'GET' | 'POST', url: string, token?: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const myLegal = async (tok: string) => (await call('GET', '/me/legal', tok)).json();

beforeAll(async () => {
  t = await startTestApp();
  ids.terms = await addDoc('planner_terms', 'v0', '2026-01-01', '## 제1조\n키 분실 시 민감정보 복구 불가\n웹 코드 공급망 한계');
  ids.privacy = await addDoc('privacy_policy', 'v0', '2026-01-01', '처리방침 본문');
  ids.entrust = await addDoc('processing_entrustment', 'v0', '2026-01-01', '위탁 본문');
  ids.future = await addDoc('planner_terms', 'v9', '2099-01-01', '미래 본문', true);
  // 고객용 동의서(본문 없음)는 약관 목록에 나오지 않는다
  await t.pg.query(
    `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, effective_at) values ('collect_use', '1', '\\x00', 'k', '2026-01-01')`,
  );
  tokA = await login('a');
  tokB = await login('b');
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('공개 문서', () => {
  it('로그인 없이 시행 중 3종의 본문·해시와 시행된 버전 이력을 받는다(시행 전·고객용 제외)', async () => {
    const r = await call('GET', '/legal/documents');
    expect(r.statusCode).toBe(200);
    const b = r.json();
    expect(b.items.map((d: { consentType: string }) => d.consentType).sort()).toEqual(['planner_terms', 'privacy_policy', 'processing_entrustment']);
    const terms = b.items.find((d: { consentType: string }) => d.consentType === 'planner_terms');
    expect(terms).toMatchObject({ id: ids.terms, title: '서비스 이용약관', version: 'v0' });
    expect(terms.body).toContain('키 분실 시 민감정보 복구 불가');
    expect(terms.body).toContain('웹 코드 공급망');
    expect(terms.bodySha256).toMatch(/^[0-9a-f]{64}$/);
    expect(b.versions.map((v: { id: string }) => v.id)).not.toContain(ids.future);
  });

  it('버전 하나를 id로 받는다. 시행 전·없는 문서는 404', async () => {
    expect((await call('GET', `/legal/documents/${ids.privacy}`)).json().body).toBe('처리방침 본문');
    expect((await call('GET', `/legal/documents/${ids.future}`)).statusCode).toBe(404);
    expect((await call('GET', '/legal/documents/00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
  });
});

describe('본인 동의', () => {
  it('처음에는 3종 모두 pending이고 /me.legalPending도 true, 로그인 없이는 401', async () => {
    const s = await myLegal(tokA);
    expect(s.pending).toBe(true);
    expect(s.items.every((i: { pending: boolean }) => i.pending)).toBe(true);
    expect((await call('GET', '/me', tokA)).json().legalPending).toBe(true);
    expect((await call('GET', '/me/legal')).statusCode).toBe(401);
  });

  it('시행 중이 아닌 문서·고객용 문서에는 동의할 수 없다(400)', async () => {
    const r = await call('POST', '/me/legal/acceptances', tokA, { consentDocumentIds: [ids.future] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('not_current');
  });

  it('3종에 동의하면 pending이 풀리고, 다시 보내도 그대로(멱등), 다른 사람에게는 영향 없다', async () => {
    const all = [ids.terms, ids.privacy, ids.entrust];
    const r = await call('POST', '/me/legal/acceptances', tokA, { consentDocumentIds: all });
    expect(r.statusCode).toBe(200);
    expect(r.json().pending).toBe(false);
    expect(r.json().items[0]).toMatchObject({ acceptedVersion: 'v0', acceptedAt: expect.any(String) });
    expect((await call('POST', '/me/legal/acceptances', tokA, { consentDocumentIds: all })).json().pending).toBe(false);
    expect((await call('GET', '/me', tokA)).json().legalPending).toBe(false);
    expect((await myLegal(tokB)).pending).toBe(true);
    // 동의 기록은 사람 단위·추가만: 앱 역할은 수정·삭제할 수 없다
    const n = await t.pg.query<{ n: number }>(`select count(*)::int n from app.user_legal_acceptance`);
    expect(n.rows[0]!.n).toBe(3);
  });

  it('재동의가 필요 없는 개정은 이전 동의로 충족, 재동의 필요 개정은 다시 pending', async () => {
    const minor = await addDoc('privacy_policy', 'v1', '2026-06-01', '처리방침 v1');
    expect((await myLegal(tokA)).pending).toBe(false);
    const major = await addDoc('privacy_policy', 'v2', '2026-11-01', '처리방침 v2', true);
    const s = await myLegal(tokA);
    expect(s.pending).toBe(true);
    expect(s.items.find((i: { consentType: string }) => i.consentType === 'privacy_policy')).toMatchObject({
      pending: true,
      acceptedVersion: 'v0',
      current: { id: major, version: 'v2' },
    });
    // 지난 버전(v1)에는 이제 동의할 수 없다
    expect((await call('POST', '/me/legal/acceptances', tokA, { consentDocumentIds: [minor] })).statusCode).toBe(400);
    expect((await call('POST', '/me/legal/acceptances', tokA, { consentDocumentIds: [major] })).json().pending).toBe(false);
  });
});

describe('DB 강제(0027)', () => {
  it('문서 버전 내용은 바꿀 수 없고 은퇴 시각만 바꿀 수 있다', async () => {
    await expect(t.pg.query(`update ref.consent_document set body_text = 'x', body_sha256 = sha256('x') where id = $1`, [ids.terms])).rejects.toMatchObject({ code: 'P0001' });
    await t.pg.query(`update ref.consent_document set retired_at = '2099-01-01' where id = $1`, [ids.entrust]);
  });

  it('본문 해시가 맞지 않는 문서는 넣을 수 없다', async () => {
    await expect(
      t.pg.query(
        `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, effective_at) values ('planner_terms', 'bad', '\\x00', 'k', 'x', now())`,
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('은퇴한 문서에는 API도 DB도 동의를 받지 않는다(not_current / P0001)', async () => {
    const gone = await addDoc('processing_entrustment', 'v5', '2026-02-01', '곧 은퇴');
    await t.pg.query(`update ref.consent_document set retired_at = '2026-03-01' where id = $1`, [gone]);
    const r = await call('POST', '/me/legal/acceptances', tokB, { consentDocumentIds: [gone] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('not_current');
  });
});

describe('조직 업무 API 강제(검토 M1)', () => {
  it('동의 전에는 requireTenant를 거치는 API가 403 legal_pending, /me·/me/legal·공개 문서는 열려 있고, 동의하면 풀린다', async () => {
    const email = 'org@legal.com';
    const tenantId = (await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: 'org' } })).json().tenantId;
    const raw = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } })).json().accessToken;
    const tok = (await call('POST', '/me/active-tenant', raw, { tenantId })).json().accessToken as string;
    const blocked = await call('GET', '/customers', tok);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('legal_pending');
    expect((await call('GET', '/tenant/members', tok)).json().error.code).toBe('legal_pending');
    expect((await call('GET', '/me', tok)).statusCode).toBe(200);
    expect((await call('GET', '/me/legal', tok)).statusCode).toBe(200);
    expect((await call('GET', '/legal/documents')).statusCode).toBe(200);
    const current = (await call('GET', '/legal/documents')).json().items.map((d: { id: string }) => d.id);
    const acc = await call('POST', '/me/legal/acceptances', tok, { consentDocumentIds: current });
    expect(acc.json()).toMatchObject({ pending: false });
    expect((await call('GET', '/customers', tok)).statusCode).toBe(200);
    // 재동의 필요 개정이 시행되면 열린 세션의 다음 요청부터 다시 막힌다
    await addDoc('planner_terms', 'v3', '2026-11-10', '## 제1조\n키 분실 시 민감정보 복구 불가\n웹 코드 공급망 한계\n개정', true);
    expect((await call('GET', '/customers', tok)).json().error.code).toBe('legal_pending');
  });
});
