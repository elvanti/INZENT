import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MailMessage } from '@bozone/shared';
import { bearer, PW, startTestApp, type TestApp } from '../support';

// 멱등성 리뷰(refactor/idempotency-review.md I-3): createInvitation 재전송, 메일 실패 후 재시도.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let owner: string;
let tenantId: string;
const sent: MailMessage[] = [];
let failMail = false;

const invite = (email: string) =>
  t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(owner), payload: { email, role: 'planner' } });
const invitations = async (email: string) =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from app.invitation where email = $1 and accepted_at is null`, [email])).rows[0]!.n;
const inviteAudits = async () =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log where action = 'member_invite' and tenant_id = $1`, [tenantId])).rows[0]!.n;

beforeAll(async () => {
  t = await startTestApp({
    mailer: {
      send: async (m) => {
        if (failMail) throw Object.assign(new Error('smtp down'), { code: 'ECONNREFUSED' });
        sent.push(m);
        return { messageId: String(sent.length) };
      },
    },
  });
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'own@idem-inv.com', password: PW, name: 'o' } });
  tenantId = s.json().tenantId;
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'own@idem-inv.com', password: PW } });
  owner = (await t.app.inject({ method: 'POST', url: '/v1/me/active-tenant', headers: bearer(l.json().accessToken), payload: { tenantId } })).json().accessToken;
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('createInvitation 재전송', () => {
  it('현재 동작(결함 후보): 같은 email·role 2회 = 초대 2건(링크 2개 모두 유효), 메일 2통, member_invite 감사 2행', async () => {
    const a0 = await inviteAudits();
    const [r1, r2] = await Promise.all([invite('x@idem-inv.com'), invite('x@idem-inv.com')]);
    expect([r1!.statusCode, r2!.statusCode]).toEqual([201, 201]);
    expect(r1!.json().invitationId).not.toBe(r2!.json().invitationId);
    expect(await invitations('x@idem-inv.com')).toBe(2);
    expect(sent.filter((m) => m.to === 'x@idem-inv.com')).toHaveLength(2);
    expect(await inviteAudits()).toBe(a0 + 2);
  });

  it('현재 동작(결함 후보): 메일 발송이 실패하면 500인데 초대 행·감사 행은 커밋돼 남는다 → 사용자가 재시도하면 초대가 쌓인다', async () => {
    const a0 = await inviteAudits();
    failMail = true;
    const r = await invite('y@idem-inv.com');
    failMail = false;
    expect([r.statusCode, r.json().error.code]).toEqual([500, 'internal_error']);
    expect(await invitations('y@idem-inv.com')).toBe(1);
    expect(await inviteAudits()).toBe(a0 + 1);
    const retry = await invite('y@idem-inv.com');
    expect(retry.statusCode).toBe(201);
    expect(await invitations('y@idem-inv.com')).toBe(2);
    expect(sent.filter((m) => m.to === 'y@idem-inv.com')).toHaveLength(1);
  });
});
