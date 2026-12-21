import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  isPushEndpoint,
  WebPushSender,
  type PushMessage,
  type PushResult,
  type PushSender,
  type PushTarget,
} from '../src/adapters/web-push/sender.js';
import { PRUNE_EVERY_MS, reminderMessage, reminderTick, sendDueReminders } from '../src/modules/push/reminders.js';
import { MAX_SUBSCRIPTIONS } from '../src/modules/push/routes.js';
import { bearer, PW, startTestApp, type TestApp } from './support';

// 0080 상담 일정 알림(웹 푸시): 구독(본인만, 알려진 푸시 서비스만)·시험 알림·미리 알림 발송(때가 되면 한 번, 고객 이름 없이)
vi.setConfig({ testTimeout: 60_000 });

class FakePush implements PushSender {
  readonly publicKey = 'B' + 'k'.repeat(86);
  sent: { to: PushTarget; msg: PushMessage }[] = [];
  results = new Map<string, PushResult>();
  async send(to: PushTarget, msg: PushMessage): Promise<PushResult> {
    this.sent.push({ to, msg });
    return this.results.get(to.endpoint) ?? 'sent';
  }
}

const KEY = 'B' + 'x'.repeat(86);
const AUTH = 'a'.repeat(22);
const ep = (n: string) => `https://fcm.googleapis.com/fcm/send/${n}`;
const sub = (endpoint: string) => ({ endpoint, p256dh: KEY, auth: AUTH });

let t: TestApp;
let off: TestApp;
const push = new FakePush();
let token: string;
let offToken: string;

async function login(app: TestApp, email: string) {
  const s = await app.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: '예시' } });
  const l = await app.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } });
  const r = await app.app.inject({
    method: 'POST',
    url: '/v1/me/active-tenant',
    headers: bearer(l.json().accessToken),
    payload: { tenantId: s.json().tenantId },
  });
  return r.json().accessToken as string;
}
const call = (app: TestApp, tok: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH', url: string, payload?: unknown) =>
  app.app.inject({ method, url: `/v1${url}`, headers: bearer(tok), payload: payload as object | undefined });

beforeAll(async () => {
  t = await startTestApp({ push });
  off = await startTestApp();
  token = await login(t, 'pl@p.com');
  offToken = await login(off, 'off@p.com');
}, 180_000);
afterAll(async () => {
  await t?.close();
  await off?.close();
});

describe('푸시 주소 검사', () => {
  it('알려진 푸시 서비스의 https 주소만', () => {
    for (const ok of [
      ep('abc'),
      'https://updates.push.services.mozilla.com/wpush/v2/x',
      'https://web.push.apple.com/QF2',
      'https://wns2-par02p.notify.windows.com/w/?token=x',
    ])
      expect(isPushEndpoint(ok), ok).toBe(true);
    for (const bad of [
      'http://fcm.googleapis.com/fcm/send/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://evilfcm.googleapis.com.example.com/x',
      'https://example.com/fcm.googleapis.com',
      'https://10.0.0.1/x',
      'not a url',
    ])
      expect(isPushEndpoint(bad), bad).toBe(false);
  });

  it('발송기는 404·410 을 끝난 구독으로, 그 밖 오류는 실패로 본다. 모르는 주소로는 보내지 않는다', async () => {
    const post = vi.fn();
    const s = new WebPushSender({ publicKey: Buffer.alloc(65, 4), privateKey: Buffer.alloc(32, 1), subject: 'mailto:ops@example.com', post });
    const msg = { title: 't', body: 'b', url: '/' };
    post.mockResolvedValueOnce({ statusCode: 201 });
    expect(await s.send(sub(ep('a')), msg)).toBe('sent');
    expect(post.mock.calls[0]![2]).toMatchObject({ vapidDetails: { subject: 'mailto:ops@example.com' }, urgency: 'high' });
    post.mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 }));
    expect(await s.send(sub(ep('a')), msg)).toBe('gone');
    post.mockRejectedValueOnce(Object.assign(new Error('x'), { statusCode: 500 }));
    expect(await s.send(sub(ep('a')), msg)).toBe('failed');
    expect(await s.send(sub('https://10.0.0.1/x'), msg)).toBe('gone');
    expect(post).toHaveBeenCalledTimes(3);
  });
});

describe('알림 문구', () => {
  it('시각·단계·알림 시점만, 오늘이 아니면 날짜를 붙인다', () => {
    const d = { consultation_id: 'c1', at: '2027-01-10T14:20', stage: 'first_meeting' as const, remind_minutes: 30 as const };
    expect(reminderMessage(d, '2027-01-10')).toEqual({
      title: '상담 일정 알림',
      body: '오후 2:20 초회상담 (30분 전 알림)',
      url: '/my?tab=schedule',
      tag: 'consultation:c1',
    });
    expect(reminderMessage({ ...d, at: '2027-01-11T09:05', remind_minutes: 1440 }, '2027-01-10').body).toBe(
      '1월 11일 오전 9:05 초회상담 (하루 전 알림)',
    );
    expect(reminderMessage({ ...d, at: '2027-01-10T00:00' }, '2027-01-10').body).toBe('오전 12:00 초회상담 (30분 전 알림)');
  });
});

describe('구독 API', () => {
  it('서버에 키가 없으면 꺼짐으로 알리고 구독·시험은 503', async () => {
    expect((await call(off, offToken, 'GET', '/me/push')).json()).toEqual({ available: false, publicKey: null });
    expect((await call(off, offToken, 'PUT', '/me/push/subscriptions', sub(ep('x')))).statusCode).toBe(503);
    expect((await call(off, offToken, 'POST', '/me/push/test', sub(ep('x')))).statusCode).toBe(503);
  });

  it('공개키를 주고, 알려진 푸시 서비스 주소만 받는다', async () => {
    expect((await call(t, token, 'GET', '/me/push')).json()).toEqual({ available: true, publicKey: push.publicKey });
    expect((await call(t, token, 'PUT', '/me/push/subscriptions', sub(ep('one')))).statusCode).toBe(204);
    expect((await call(t, token, 'PUT', '/me/push/subscriptions', sub(ep('one')))).statusCode).toBe(204); // 다시 해도 하나
    expect((await call(t, token, 'PUT', '/me/push/subscriptions', sub('https://10.0.0.1/x'))).statusCode).toBe(400);
    expect((await call(t, token, 'PUT', '/me/push/subscriptions', { ...sub(ep('two')), p256dh: 'short' })).statusCode).toBe(400);
    const n = await t.pg.query<{ n: number }>(`select count(*)::int n from app.push_subscription`);
    expect(n.rows[0]!.n).toBe(1);
  });

  it('시험 알림: 내 브라우저로 보내고, 끝난 구독은 지운다', async () => {
    await call(t, token, 'PUT', '/me/push/subscriptions', sub(ep('two')));
    push.results.set(ep('two'), 'gone');
    push.sent = [];
    const check = async (s: ReturnType<typeof sub>) =>
      (await call(t, token, 'POST', '/me/push/subscriptions/check', s)).json().registered;
    expect(await check(sub(ep('two')))).toBe(true);
    expect(await check({ ...sub(ep('two')), auth: 'b'.repeat(22) })).toBe(false);
    const other = await login(t, 'other@p.com');
    expect((await call(t, other, 'POST', '/me/push/subscriptions/check', sub(ep('two')))).json().registered).toBe(
      false,
    );
    expect((await call(t, other, 'POST', '/me/push/test', sub(ep('two')))).json().sent).toBe(0);
    const r = await call(t, token, 'POST', '/me/push/test', sub(ep('two')));
    expect(await check(sub(ep('two')))).toBe(false);
    expect(r.json()).toEqual({ sent: 0, failed: 1 });
    expect(push.sent.map((s) => s.to.endpoint).sort()).toEqual([ep('two')]);
    expect((await call(t, token, 'POST', '/me/push/test', sub(ep('one')))).json()).toEqual({ sent: 1, failed: 0 });
    const left = await t.pg.query<{ endpoint: string }>(`select endpoint from app.push_subscription`);
    expect(left.rows.map((x) => x.endpoint)).toEqual([ep('one')]);
  });

  it('시험 발송 중 같은 키로 다시 등록한 구독은 이전 만료 응답으로 지우지 않는다', async () => {
    const target = sub(ep('renew'));
    const register = () => call(t, token, 'PUT', '/me/push/subscriptions', target);
    expect((await register()).statusCode).toBe(204);
    const spy = vi.spyOn(push, 'send').mockImplementationOnce(async () => {
      expect((await register()).statusCode).toBe(204);
      return 'gone' as const;
    });
    try {
      const result = await call(t, token, 'POST', '/me/push/test', target);
      expect(result.json()).toEqual({ sent: 0, failed: 1 });
      const check = await call(t, token, 'POST', '/me/push/subscriptions/check', target);
      expect(check.json().registered).toBe(true);
    } finally {
      spy.mockRestore();
      await call(t, token, 'DELETE', '/me/push/subscriptions', { endpoint: target.endpoint });
    }
  });

  it(`한 사람 구독은 ${MAX_SUBSCRIPTIONS}개까지(오래된 것부터 지운다), 끄면 지운다`, async () => {
    for (let i = 0; i < MAX_SUBSCRIPTIONS + 2; i += 1)
      await call(t, token, 'PUT', '/me/push/subscriptions', sub(ep(`many-${i}`)));
    const n = await t.pg.query<{ n: number }>(`select count(*)::int n from app.push_subscription`);
    expect(n.rows[0]!.n).toBe(MAX_SUBSCRIPTIONS);
    for (let i = 0; i < MAX_SUBSCRIPTIONS + 2; i += 1)
      await call(t, token, 'DELETE', '/me/push/subscriptions', { endpoint: ep(`many-${i}`) });
    const left = await t.pg.query<{ endpoint: string }>(`select endpoint from app.push_subscription`);
    expect(left.rows).toEqual([]);
  });
});

describe('상담 미리 알림', () => {
  it('상담에 미리 알림을 저장하고(10·30·60·1440분만), 때가 되면 한 번 고객 이름 없이 보낸다', async () => {
    await call(t, token, 'PUT', '/me/push/subscriptions', sub(ep('main')));
    const base = { customerName: '김예시', stage: 'first_meeting', at: '2027-01-10T14:20' };
    expect((await call(t, token, 'POST', '/consultations', { ...base, remindMinutes: 15 })).statusCode).toBe(400);
    const c = await call(t, token, 'POST', '/consultations', { ...base, remindMinutes: 30 });
    expect(c.statusCode).toBe(201);
    expect(c.json()).toMatchObject({ remindMinutes: 30 });
    const none = (await call(t, token, 'POST', '/consultations', base)).json();
    expect(none.remindMinutes).toBeNull();

    push.sent = [];
    push.results.clear();
    const now = new Date('2027-01-10T05:00:00Z'); // 한국 14:00
    expect(await sendDueReminders(t.deps.db, push, now)).toEqual({ due: 1, sent: 1, gone: 0, failed: 0 });
    expect(push.sent).toHaveLength(1);
    expect(push.sent[0]!.msg.body).toBe('오후 2:20 초회상담 (30분 전 알림)');
    expect(JSON.stringify(push.sent[0]!.msg)).not.toContain('김예시');
    expect(await sendDueReminders(t.deps.db, push, now)).toEqual({ due: 0, sent: 0, gone: 0, failed: 0 });

    // 시각을 옮기면 다시 알리고, 끝난 구독은 지운다
    const moved = await call(t, token, 'PATCH', `/consultations/${c.json().id}`, {
      ...base,
      at: '2027-01-10T14:25',
      remindMinutes: 30,
      version: c.json().version,
    });
    expect(moved.statusCode).toBe(200);
    push.results.set(ep('main'), 'gone');
    expect(await sendDueReminders(t.deps.db, push, now)).toEqual({ due: 1, sent: 0, gone: 1, failed: 0 });
    const left = await t.pg.query(`select 1 from app.push_subscription`);
    expect(left.rows).toEqual([]);
  });
});

const slot = async (at: string) => {
  await call(t, token, 'PUT', '/me/push/subscriptions', sub(ep('reminders')));
  const res = await call(t, token, 'POST', '/consultations', {
    customerName: '가상고객',
    stage: 'first_meeting',
    at,
    remindMinutes: 30,
  });
  expect(res.statusCode).toBe(201);
  return res.json();
};
const when = (day: string) => new Date(day + 'T05:00:00Z');

it('대기 목록 조회 전 취소한 상담은 보내지 않는다', async () => {
  const day = '2027-03-01';
  const row = await slot(day + 'T14:10');
  expect(
    (await call(t, token, 'PUT', '/consultations/' + row.id + '/status', { status: 'canceled', version: row.version }))
      .statusCode,
  ).toBe(200);
  expect((await sendDueReminders(t.deps.db, push, when(day))).sent).toBe(0);
});

it('앞 순번을 전송하는 동안 취소된 다음 상담은 발송하지 않는다', async () => {
  const day = '2027-03-02';
  await slot(day + 'T14:05');
  const second = await slot(day + 'T14:10');
  let cancel = 0;
  const tags: string[] = [];
  const transport: PushSender = {
    publicKey: push.publicKey,
    async send(_to, msg) {
      tags.push(msg.tag!);
      if (tags.length === 1)
        cancel = (
          await call(t, token, 'PUT', '/consultations/' + second.id + '/status', {
            status: 'canceled',
            version: second.version,
          })
        ).statusCode;
      return 'sent';
    },
  };
  const report = await sendDueReminders(t.deps.db, transport, when(day));
  expect(cancel).toBe(200);
  expect(report.sent).toBe(1);
  expect(tags).not.toContain('consultation:' + second.id);
});

it('상담이 시작된 뒤까지 푸시 서비스에 메시지를 남기지 않는다', async () => {
  const day = '2027-03-03';
  await slot(day + 'T14:05');
  const ttl: number[] = [];
  const transport: PushSender = {
    publicKey: push.publicKey,
    async send(_to, _msg, opts) {
      ttl.push(opts!.ttlSec!);
      return 'sent';
    },
  };
  const result = await sendDueReminders(t.deps.db, transport, when(day));
  expect(result.sent).toBe(1);
  expect(ttl[0]).toBeLessThanOrEqual(300);
});

it('이전 웹 버전이 알림 속성을 생략한 수정 요청으로 다른 필드를 바꿔도 기존 알림을 보존한다', async () => {
  const at = '2027-03-05T14:20';
  const old = await slot(at);
  const patch = async (version: number, spec: object) =>
    call(t, token, 'PATCH', '/consultations/' + old.id, {
      customerName: '가상고객',
      stage: 'first_meeting',
      memo: '수정',
      at,
      version,
      ...spec,
    });
  const update = await patch(old.version, {});
  expect(update.statusCode).toBe(200);
  const disable = await patch(update.json().version, { remindMinutes: null });
  expect(disable.statusCode).toBe(200);
  expect(disable.json().remindMinutes).toBe(null);
  expect(update.json().remindMinutes).toBe(30);
});

it('알림 발송 재확인은 상담을 찾거나 못 찾아도 호출한 쪽의 조직과 작업 설정을 복원한다', async () => {
  const earlier = await slot('2027-04-15T14:10');
  const tenant = '10000000-0000-4000-8000-000000000000';
  await t.pg.transaction(async (tx) => {
    await tx.query("select set_config('app.tenant_id', $1, true), set_config('app.push_job','off',true)", [tenant]);
    for (const id of [earlier.id, '20000000-0000-4000-8000-000000000000']) {
      const r = await tx.query(
        "select app.push_reminder_valid($1::uuid,'2027-04-15 14:10','first_meeting',30,'missing','unused','unused') as valid",
        [id],
      );
      expect(r.rows).toEqual([{ valid: false }]);
      const context = await tx.query(
        "select current_setting('app.tenant_id') as tenant, current_setting('app.push_job') as job",
      );
      expect(context.rows).toEqual([{ tenant, job: 'off' }]);
    }
  });
});

describe('지난 발송 기록 정리(0088)', () => {
  it('첫 회차와 그 뒤 하루마다 한 번, 알릴 시각이 2일 지난 기록만 지운다. 정리가 실패해도 발송은 된다', async () => {
    // 1월 기록만 센다(다른 테스트가 3·4월 상담 알림도 남긴다)
    const sent = async () =>
      (await t.pg.query<{ n: number }>(`select count(*)::int n from app.consultation_reminder where fire_at < '2027-02-01'`))
        .rows[0]!.n;
    const before = await sent();
    expect(before).toBeGreaterThan(0); // 위 테스트가 2027-01-10 에 보낸 기록
    const log = { info: vi.fn(), error: vi.fn() };
    const state = { prunedAt: 0 };
    // 1/11 14:00: 1/10 13:50·13:55 알림은 아직 2일이 안 됐다
    await reminderTick(t.deps.db, push, new Date('2027-01-11T05:00:00Z'), state, log);
    expect(await sent()).toBe(before);
    expect(state.prunedAt).toBe(Date.parse('2027-01-11T05:00:00Z'));
    // 하루가 안 지났으면 정리하지 않는다
    await reminderTick(t.deps.db, push, new Date('2027-01-12T04:59:00Z'), state, log);
    expect(await sent()).toBe(before);
    await reminderTick(t.deps.db, push, new Date(Date.parse('2027-01-11T05:00:00Z') + PRUNE_EVERY_MS), state, log);
    expect(await sent()).toBe(0);
    expect(log.info).toHaveBeenCalledWith({ pruned: before }, '지난 상담 알림 기록 정리');

    // 정리가 실패해도 발송은 하고, 실패를 남긴다
    const anon = t.deps.db.anon.bind(t.deps.db);
    const fail = vi.spyOn(t.deps.db, 'anon').mockImplementation(async (fn) => {
      const out = await anon(fn);
      if (fail.mock.calls.length === 2) throw new Error('prune 실패');
      return out;
    });
    await reminderTick(t.deps.db, push, new Date('2027-02-01T05:00:00Z'), { prunedAt: 0 }, log);
    fail.mockRestore();
    expect(log.error).toHaveBeenCalledWith(expect.anything(), '지난 상담 알림 기록 정리 실패');
    expect(log.error).not.toHaveBeenCalledWith(expect.anything(), '상담 알림 발송 실패');
  });
});
