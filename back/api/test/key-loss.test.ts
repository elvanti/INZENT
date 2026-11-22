import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encryptField, exportDevicePublicKey, generateDeviceKeyPair } from '@bozone/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totpAt, totpStep } from '../src/auth/totp';
import { b64, bearer, encryptFor, mailToken, orgWithKeyedPlanner, PW, startTestApp, type KeyedUser, type TestApp } from './support';

// D-053 T1-2(FN-057, N31 (a)·(d), N25 B): 분실 선언(최근 TOTP + 메일 링크) → 24시간 유예(민감 쓰기·새 DEK·서명 링크 거부) →
// 본인 세션 또는 메일 링크로 취소. 파기 실행은 jobs(key-shred) 테스트가 맡는다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let P: KeyedUser;
let Q: KeyedUser;
let tenantId: string;
let customerId: string;
let claimId: string;
let existingDek: Awaited<ReturnType<typeof encryptFor>>['dek'];

const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;
const lossAudit = (user: string) =>
  q<{ action: string; meta: Record<string, unknown>; tenant_id: string | null; entity_type: string }>(
    `select action, meta, tenant_id, entity_type from audit.audit_log where action in ('key_loss_declare','key_loss_cancel') and actor_id = $1 order by id`,
    [user],
  );
/** 메일 본문에 토큰(링크)·기한 말고 개인정보가 없는지: 이메일·이름·사용자·조직 id */
function expectNoPii(text: string, user: KeyedUser, email: string) {
  for (const s of [email, '@', user.userId, tenantId, 'p-kl', 'q-kl']) expect(text).not.toContain(s);
}

beforeAll(async () => {
  t = await startTestApp({ rateRules: { keyLossRequestPerUser: { max: 100, windowSec: 3600 } } }); // 같은 사용자가 여러 번 요청한다
  const o = await orgWithKeyedPlanner(t, 'kl');
  tenantId = o.tenantId;
  P = o.planner;
  Q = (await orgWithKeyedPlanner(t, 'kq')).planner;
  // 선언 전 데이터: 민감 필드 1건(기존 DEK) + 비대면 서명을 받을 청구
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나손해보험', '가나')`);
  customerId = (await call('POST', '/customers', P.fresh, { fields: { name: '홍길동', birthDate: '1990-01-01' } })).json().id;
  const x = await encryptFor(t, P.fresh, tenantId, P.userId, new TextEncoder().encode('메모'), ENC_FIELD_TYPE_IDS.medical_note);
  existingDek = x.dek;
  expect((await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 1, dataKey: x.dataKey, medicalNoteEnc: b64(x.envelope) })).statusCode).toBe(200);
  claimId = (
    await call('POST', '/claims', P.fresh, {
      line: 'non_life',
      signMode: 'untact',
      insuredName: '홍길동',
      insuredCustomerId: customerId,
      accidentType: 'disease',
      values: { accident_detail_mode: 'attached' },
    })
  ).json().id;
  await call('PUT', `/claims/${claimId}/targets`, P.fresh, { targets: [{ insurerId: 1 }] });
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('분실 선언 요청(최근 TOTP + 메일 링크)', () => {
  it('로그인 없으면 401, 최근 TOTP가 없으면 403 mfa_required(비밀번호로 대신하지 않는다)', async () => {
    expect((await call('POST', '/key-loss/request', null)).statusCode).toBe(401);
    const r = await call('POST', '/key-loss/request', P.token);
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('mfa_required');
    expect((await call('POST', '/key-loss/cancel', P.token)).json().error.code).toBe('mfa_required');
  });

  it('상태 조회: 본인 세대만(no-store)', async () => {
    const r = await call('GET', '/key-loss', P.token);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toEqual({ generation: 1, status: 'active', declaredAt: null, cooldownUntil: null, shreddedAt: null });
  });

  it('202 + 선언 링크 메일(본문에 토큰 외 개인정보 0), 감사 key_loss_declare{outcome: link_sent}', async () => {
    const before = t.mails.length;
    const r = await call('POST', '/key-loss/request', P.fresh);
    expect(r.statusCode).toBe(202);
    expect(Date.parse(r.json().expiresAt)).toBeGreaterThan(0);
    expect(t.mails.length).toBe(before + 1);
    const m = t.mails.at(-1)!;
    expect(m.to).toBe('p-kl@k.com');
    expect(m.text).toMatch(/\/key-loss\/declare#token=[A-Za-z0-9_-]{43}\n/);
    expectNoPii(m.text.replace(/#token=[A-Za-z0-9_-]+/, ''), P, 'p-kl@k.com');
    expectNoPii(m.subject, P, 'p-kl@k.com');
    // 아직 선언 전(링크를 열어야 확정)
    expect((await call('GET', '/key-loss', P.token)).json().status).toBe('active');
  });
});

describe('메일 링크로 선언 → 24시간 유예', () => {
  let declareToken: string;
  beforeAll(async () => {
    await call('POST', '/key-loss/request', P.fresh);
    declareToken = mailToken(t.mails.at(-1)!);
  });

  it('잘못된 토큰·다른 사람(Q)의 세션 취소는 P의 세대를 바꾸지 못한다', async () => {
    const bad = await call('POST', '/key-loss/declare', null, { token: 'A'.repeat(43) });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('key_loss_link_invalid');
    expect((await call('POST', '/key-loss/declare', null, { token: 'short' })).statusCode).toBe(400);
  });

  it('선언: loss_pending + 유예 24시간, 같은 링크 재사용 400, 취소 링크 메일(개인정보 0)', async () => {
    const r = await call('POST', '/key-loss/declare', null, { token: declareToken });
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe('loss_pending');
    const s = (await call('GET', '/key-loss', P.token)).json();
    expect(s.status).toBe('loss_pending');
    expect(Date.parse(s.cooldownUntil) - Date.parse(s.declaredAt)).toBe(24 * 3600 * 1000);
    expect(s.cooldownUntil).toBe(r.json().cooldownUntil);
    expect((await call('POST', '/key-loss/declare', null, { token: declareToken })).json().error.code).toBe('key_loss_link_invalid');
    const m = t.mails.at(-1)!;
    expect(m.to).toBe('p-kl@k.com');
    expect(m.text).toMatch(/\/key-loss\/cancel#token=[A-Za-z0-9_-]{43}\n/);
    expectNoPii(m.text.replace(/#token=[A-Za-z0-9_-]+/, ''), P, 'p-kl@k.com');
  });

  it('남의 세대: Q의 세션 취소는 409(Q는 선언 중이 아님), P는 계속 loss_pending, Q 상태는 Q 것만', async () => {
    const r = await call('POST', '/key-loss/cancel', Q.fresh);
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('key_loss_not_pending');
    expect((await call('GET', '/key-loss', P.token)).json().status).toBe('loss_pending');
    expect((await call('GET', '/key-loss', Q.token)).json().status).toBe('active');
  });

  it('유예 중 거부(N4: 5xx 아님): 기존 DEK로 민감 쓰기 423, 새 DEK 409, 서명 링크 발급 423, 다시 요청 409', async () => {
    const env = await encryptField(existingDek, { tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note }, new TextEncoder().encode('새 메모'));
    const w = await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 2, medicalNoteEnc: b64(env) });
    expect(w.statusCode).toBe(423);
    expect(w.json().error.code).toBe('keys_loss_pending');
    // 새 DEK: 유예 중에는 받는 기기 목록이 비어 래핑본 없는 묶음이 되고, DB가 세대 검사로 거부한다
    const dk = { id: '01900000-0000-7000-8000-000000000001', generation: 1, wraps: [{ deviceKeyId: P.deviceId, alg: 'hpke-p256-sha256-aes256gcm', enc: 'AA', wrappedDek: 'AA' }] };
    const n = await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 2, dataKey: dk, medicalNoteEnc: null });
    expect(n.statusCode).toBe(409);
    const l = await call('POST', `/claims/${claimId}/signing-links`, P.fresh, { roles: ['insured'] });
    expect(l.statusCode).toBe(423);
    expect(l.json().error.code).toBe('keys_loss_pending');
    const again = await call('POST', '/key-loss/request', P.fresh);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('no_active_keys');
  });

  it('본인 세션 취소(최근 TOTP) → active, 세대 유지, 기존 취소 링크 무효, 다시 취소 409', async () => {
    const cancelToken = mailToken(t.mails.at(-1)!);
    const r = await call('POST', '/key-loss/cancel', P.fresh);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ status: 'active' });
    expect((await call('GET', '/key-loss', P.token)).json()).toEqual({ generation: 1, status: 'active', declaredAt: null, cooldownUntil: null, shreddedAt: null });
    expect((await q<{ n: number }>(`select count(*)::int n from app.data_key where owner_user_id = $1 and status = 'active'`, [P.userId]))[0]!.n).toBe(1);
    expect((await call('POST', '/key-loss/cancel-by-token', null, { token: cancelToken })).json().error.code).toBe('key_loss_link_invalid');
    expect((await call('POST', '/key-loss/cancel', P.fresh)).json().error.code).toBe('key_loss_not_pending');
    // 취소 뒤에는 기존 DEK로 다시 쓸 수 있다
    const env = await encryptField(existingDek, { tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note }, new TextEncoder().encode('새 메모'));
    expect((await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 2, medicalNoteEnc: b64(env) })).statusCode).toBe(200);
  });

  it('메일 취소 링크(로그인 불필요)로도 취소된다', async () => {
    await call('POST', '/key-loss/request', P.fresh);
    expect((await call('POST', '/key-loss/declare', null, { token: mailToken(t.mails.at(-1)!) })).statusCode).toBe(200);
    const r = await call('POST', '/key-loss/cancel-by-token', null, { token: mailToken(t.mails.at(-1)!) });
    expect(r.statusCode).toBe(200);
    expect((await call('GET', '/key-loss', P.token)).json().status).toBe('active');
  });
});

describe('감사(N31 (d))', () => {
  it('선언·취소 감사는 플랫폼 체인, meta는 코드값(outcome·method)만 — 개인정보·토큰 없음', async () => {
    const rows = await lossAudit(P.userId);
    expect(rows.map((r) => [r.action, r.meta])).toEqual([
      ['key_loss_declare', { outcome: 'link_sent' }],
      ['key_loss_declare', { outcome: 'link_sent' }],
      ['key_loss_declare', { outcome: 'declared' }],
      ['key_loss_cancel', { method: 'session' }],
      ['key_loss_declare', { outcome: 'link_sent' }],
      ['key_loss_declare', { outcome: 'declared' }],
      ['key_loss_cancel', { method: 'mail_link' }],
    ]);
    for (const r of rows) {
      expect(r.tenant_id).toBeNull();
      expect(r.entity_type).toBe('app_user');
    }
    expect(JSON.stringify(rows)).not.toMatch(/@|홍길동/);
  });
});

describe('반박 검토 반영: 파기 뒤 재시작(H1)·커밋 뒤 메일 실패(L4)', () => {
  /** Q의 새 브라우저 로그인(TOTP 사용자: login → login/mfa). 기기에 묶이지 않은 세션 */
  async function loginQ() {
    t.clock.now += 30_000;
    const l = await call('POST', '/auth/login', null, { email: 'p-kq@k.com', password: PW });
    const m = await call('POST', '/auth/login/mfa', null, { mfaToken: l.json().mfaToken, code: totpAt(Q.totp, totpStep(t.clock.now)) });
    return m.json().accessToken as string;
  }
  const firstDevice = async (token: string) =>
    call('POST', '/devices/first', token, {
      publicKey: b64(await exportDevicePublicKey(await generateDeviceKeyPair())),
      alg: 'hpke-p256-sha256-aes256gcm',
      platform: 'browser',
    });

  it('파기 시작은 사용자의 모든 세션을 폐기하고, 남은 액세스 토큰(MFA 경과)으로는 재시작 403, 최근 TOTP 재로그인만 201(알림 메일·감사)', async () => {
    const other = await loginQ(); // 다른 PC의 세션(기기 없음)
    const fresh = await loginQ();
    expect((await call('POST', '/key-loss/request', fresh)).statusCode).toBe(202);
    expect((await call('POST', '/key-loss/declare', null, { token: mailToken(t.mails.at(-1)!) })).statusCode).toBe(200);
    // 유예 경과(시험용 시간 이동) → jobs와 같은 bz_jobs 경로로 파기
    await t.pg.transaction(async (tx) => {
      await tx.query(`set local session_replication_role = replica`);
      await tx.query(`update app.key_generation set loss_cooldown_until = now() - interval '1 second' where user_id = $1`, [Q.userId]);
    });
    await t.pg.transaction(async (tx) => {
      await tx.query(`set local role bz_jobs`);
      await tx.query(`select * from app.key_shred_begin($1, 1)`, [Q.userId]);
      await tx.query(`select * from app.key_shred_batch($1, 1, 100)`, [Q.userId]);
      await tx.query(`select * from app.key_shred_finish($1, 1)`, [Q.userId]);
    });
    expect((await call('GET', '/key-loss', other)).json().status).toBe('shredded');
    expect((await q<{ n: number }>(`select count(*)::int n from app.auth_session where user_id = $1 and revoked_at is null`, [Q.userId]))[0]!.n).toBe(0);
    // 리뷰 재현: 6분 뒤 남은 액세스 토큰(MFA 경과)으로 재시작 → 이제 거부
    t.clock.now += 6 * 60_000;
    const stale = await firstDevice(other);
    expect(stale.statusCode).toBe(403);
    expect(stale.json().error.code).toBe('mfa_required');
    expect((await q(`select generation from app.key_generation where user_id = $1 order by generation`, [Q.userId]))).toEqual([{ generation: 1 }]);
    // 다시 로그인(TOTP) = 새 세션·최근 MFA → 다음 세대로 재시작
    const mailsBefore = t.mails.length;
    const ok = await firstDevice(await loginQ());
    expect(ok.statusCode).toBe(201);
    expect((await call('GET', '/key-loss', ok.json().accessToken)).json()).toMatchObject({ generation: 2, status: 'active' });
    const m = t.mails.slice(mailsBefore).find((x) => x.subject.includes('새 키로 다시 시작'))!;
    expect(m.to).toBe('p-kq@k.com');
    expectNoPii(`${m.subject}\n${m.text}`, Q, 'p-kq@k.com');
    const reg = await q<{ meta: Record<string, unknown> }>(
      `select meta from audit.audit_log where action = 'device_register' and actor_id = $1 order by id desc limit 1`,
      [Q.userId],
    );
    expect(reg[0]!.meta).toEqual({ method: 'restart' });
    // 살아 있는 세대가 생겼으니 다시 하면 기존 응답(409)
    expect((await firstDevice(ok.json().accessToken)).json().error.code).toBe('keys_already_set_up');
  });

  it('커밋 뒤 메일 발송이 실패해도 요청·선언은 성공으로 응답한다(선언은 확정, 세션으로 취소 가능)', async () => {
    // 앞 테스트가 시계를 옮겨 P의 액세스 토큰이 만료됐다 → 다시 로그인(최근 TOTP)
    t.clock.now += 30_000;
    const l = await call('POST', '/auth/login', null, { email: 'p-kl@k.com', password: PW });
    const fresh = (
      await call('POST', '/auth/login/mfa', null, { mfaToken: l.json().mfaToken, code: totpAt(P.totp, totpStep(t.clock.now)) })
    ).json().accessToken as string;
    expect((await call('POST', '/key-loss/request', fresh)).statusCode).toBe(202);
    const token = mailToken(t.mails.at(-1)!);
    const push = t.mails.push;
    t.mails.push = () => {
      throw new Error('smtp down');
    };
    try {
      expect((await call('POST', '/key-loss/request', fresh)).statusCode).toBe(202); // 새 요청(앞 링크 무효)도 202
    } finally {
      t.mails.push = push;
    }
    expect((await call('POST', '/key-loss/declare', null, { token })).json().error.code).toBe('key_loss_link_invalid');
    expect((await call('POST', '/key-loss/request', fresh)).statusCode).toBe(202);
    const token2 = mailToken(t.mails.at(-1)!);
    t.mails.push = () => {
      throw new Error('smtp down');
    };
    try {
      const d = await call('POST', '/key-loss/declare', null, { token: token2 });
      expect(d.statusCode).toBe(200);
      expect(d.json().status).toBe('loss_pending');
    } finally {
      t.mails.push = push;
    }
    expect((await call('POST', '/key-loss/cancel', fresh)).statusCode).toBe(200);
  });
});

