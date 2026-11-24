import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { decryptField, encryptField, unwrapDek, type DataKey } from '@bozone/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totpAt, totpStep } from '../src/auth/totp';
import {
  b64,
  bearer,
  encryptFor,
  mailToken,
  orgWithKeyedPlanner,
  startTestApp,
  unb64,
  type KeyedUser,
  type TestApp,
} from './support';

// D-053 T2-1(FN-058): 청구 민감 템플릿 값. 브라우저가 sensitive 필드를 DEK로 암호화해 valuesEnc로 내고(평문 values는 400),
// 읽기는 sensitive 게이트(기기 + 최근 MFA, bz_crypto 소유자 본인)로 암호문·이 기기 래핑본만. 민감 값이 바뀌면 서명 무효(0023, 재서명).
vi.setConfig({ testTimeout: 60_000 });
const FT = ENC_FIELD_TYPE_IDS.claim_values;
const SECRET = { diagnosis: '슬개골탈구3기PLAINTEXT', treatment_detail: '좌측슬개골수술SECRETNOTE' };
const PLAINS = ['슬개골탈구3기', 'PLAINTEXT', '좌측슬개골수술', 'SECRETNOTE'];
const PLAIN_VALUES = { claim_type: 'new', pet_name: '초코', pet_accident_type: 'disease', claim_collateral: ['medical_expense'] };
const enc = (o: object) => new TextEncoder().encode(JSON.stringify(o));

const logs: string[] = [];
const bodies: unknown[] = [];
let t: TestApp;
let tenantId: string;
let ownerToken: string; // 기기 없는 세션
let P: KeyedUser;
let Q: KeyedUser; // 다른 조직의 planner
let P2: { token: string; userId: string }; // 같은 조직의 다른 planner(기기·MFA 있음)

const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const create = (token: string, body: Record<string, unknown> = {}) =>
  call('POST', '/claims', token, { line: 'pet', signMode: 'in_person', insuredName: '홍길동', values: PLAIN_VALUES, ...body });
const sealFor = (u: { token: string; userId: string }, tid: string, o: object) => encryptFor(t, u.token, tid, u.userId, enc(o), FT);
/** 브라우저 역할: 받은 래핑본을 이 기기 키로 풀어 복호화 */
async function openValues(u: KeyedUser, tid: string, r: { valuesEnc: string | null; wraps: { dataKeyId: string; alg: string; enc: string; wrappedDek: string }[] }) {
  const w = r.wraps[0]!;
  const dek = await unwrapDek({ alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) }, { deviceKeyId: u.deviceId, keyPair: u.kp }, { tenantId: tid, dataKeyId: w.dataKeyId });
  return JSON.parse(new TextDecoder().decode(await decryptField(dek, { tenantId: tid, fieldTypeId: FT }, unb64(r.valuesEnc!))));
}

beforeAll(async () => {
  t = await startTestApp({
    logStream: new Writable({
      write(c: Buffer, _e, cb) {
        logs.push(c.toString('utf8'));
        cb();
      },
    }),
    bodies,
  });
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/pet/v2.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('pet', 2, 'published', $1::jsonb, now())`, [tpl]);
  // 대상 보험사(PUT targets) 테스트용: 팩스 스냅숏이 있는 줄과 없는 줄
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나손해보험', '가나'), (2, 'da', '다라손해보험', '다라');
                   insert into ref.insurer_line (insurer_id, line, claim_fax_number, source_url, verified_at, claim_fax_mode) values
                     (1, 'pet', '0212345678', 'https://example.com', '2026-11-01', 'fixed')`);
  const a = await orgWithKeyedPlanner(t, 'cs');
  tenantId = a.tenantId;
  ownerToken = a.ownerToken;
  P = a.planner;
  Q = (await orgWithKeyedPlanner(t, 'cs-other')).planner;
  // 같은 조직 두 번째 planner: 초대·수락·첫 기기
  const p2 = await orgWithKeyedPlanner(t, 'cs-p2');
  await call('POST', '/tenant/invitations', a.ownerToken, { email: 'p-cs-p2@k.com', role: 'planner' });
  await call('POST', '/auth/invitations/accept', p2.planner.token, { token: mailToken(t.mails.at(-1)!) });
  P2 = { userId: p2.planner.userId, token: (await call('POST', '/me/active-tenant', p2.planner.fresh, { tenantId })).json().accessToken };
}, 240_000);
afterAll(async () => {
  await t?.close();
});

/** 민감 값이 든 새 청구(각 테스트가 자기 청구를 만든다 — 실행 순서 무관) */
async function secretClaim(values: object = SECRET) {
  const s = await sealFor(P, tenantId, values);
  const r = await create(P.token, { valuesEnc: b64(s.envelope), dataKey: s.dataKey });
  expect(r.statusCode).toBe(201);
  return { id: r.json().id as string, version: r.json().version as number, dek: s.dek as DataKey };
}
const readValues = async (id: string) => (await call('GET', `/claims/${id}/sensitive-values`, P.fresh)).json();
/** 대면 서명 행(서명 이미지 파일 = 청구 소유자 DEK). 서명 API 흐름은 claim-files 테스트 몫이라 DB에 바로 넣는다 */
async function signNow(claimId: string, dek: DataKey, role = 'insured') {
  const f = (
    await t.pg.query<{ id: string }>(
      `insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
       values ($1, $2, 'signature_image', $3, 'image/png', 1, 50, $4, $5) returning id`,
      [tenantId, P.userId, `sig/${randomBytes(8).toString('hex')}`, dek.id, randomBytes(32)],
    )
  ).rows[0]!.id;
  await t.pg.query(
    `insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at)
     values ($1, $2, $3::app.party_role, '홍길동', 'in_person', $4, $5, now())`,
    [tenantId, claimId, role, f, randomBytes(32)],
  );
}
const live = async (id: string) =>
  (await call('GET', `/claims/${id}/signatures`, P.token)).json().items.filter((x: { invalidatedAt: string | null }) => !x.invalidatedAt).length;
const patch = (id: string, version: number, body: Record<string, unknown> = {}) =>
  call('PATCH', `/claims/${id}`, P.token, { signMode: 'in_person', insuredName: '홍길동', values: PLAIN_VALUES, version, ...body });

describe('쓰기: valuesEnc(봉투) + dataKey, 평문 values 거부', () => {
  it('민감 평문을 values에 넣으면 400 sensitive_values_not_supported(서버는 평문 경로가 없다)', async () => {
    const r = await create(P.fresh, { values: { ...PLAIN_VALUES, diagnosis: SECRET.diagnosis } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('sensitive_values_not_supported');
    expect(r.body).not.toContain('슬개골');
  });

  it('생성: 비민감은 values, 민감은 같은 요청의 봉투로 → 201, hasSensitiveValues, 응답·DB에 평문 없음', async () => {
    const { id } = await secretClaim();
    const g = (await call('GET', `/claims/${id}`, P.token)).json();
    expect(g.values).toEqual(PLAIN_VALUES);
    expect(g.hasSensitiveValues).toBe(true);
    expect(Object.keys(g)).not.toContain('valuesEnc');
    expect((await create(P.token)).json().hasSensitiveValues).toBe(false);
    const dump = await t.pg.query<{ x: string }>(`select string_agg(c::text, '') x from app.claim c`);
    for (const p of PLAINS) expect(dump.rows[0]!.x).not.toContain(p);
  });

  it('봉투 검사: 다른 항목 종류·함께 낸 키와 다른 DEK·깨진 봉투는 400 bad_envelope, 키만 보내면 400', async () => {
    const wrongType = await encryptFor(t, P.token, tenantId, P.userId, enc(SECRET), ENC_FIELD_TYPE_IDS.medical_note);
    expect((await create(P.token, { valuesEnc: b64(wrongType.envelope), dataKey: wrongType.dataKey })).json().error.code).toBe('bad_envelope');
    const a = await sealFor(P, tenantId, SECRET);
    const b = await sealFor(P, tenantId, SECRET);
    expect((await create(P.token, { valuesEnc: b64(b.envelope), dataKey: a.dataKey })).json().error.code).toBe('bad_envelope');
    expect((await create(P.token, { valuesEnc: 'AAAA' })).json().error.code).toBe('bad_envelope');
    expect((await create(P.token, { dataKey: a.dataKey })).json().error.code).toBe('nothing_to_write');
  });

  it('DB assert_dek_owner: 같은 조직 남의 DEK·다른 조직 DEK·남의 기기 래핑은 409 bad_data_key, 청구는 생기지 않는다', async () => {
    // 같은 조직 P2의 기존 DEK(P2가 자기 청구에 쓴 것)로 만든 봉투를 P 청구에(DEK 소유자 ≠ 청구 소유자)
    const p2s = await sealFor(P2, tenantId, SECRET);
    expect((await create(P2.token, { valuesEnc: b64(p2s.envelope), dataKey: p2s.dataKey })).statusCode).toBe(201);
    // 다른 조직 Q의 기존 DEK(Q가 자기 조직 청구에 쓴 것)
    const qt = (await t.pg.query<{ t: string }>(`select tenant_id t from app.membership where user_id = $1`, [Q.userId])).rows[0]!.t;
    const qs = await sealFor({ token: Q.token, userId: Q.userId }, qt, SECRET);
    expect((await create(Q.token, { valuesEnc: b64(qs.envelope), dataKey: qs.dataKey })).statusCode).toBe(201);
    const q2 = await sealFor({ token: Q.token, userId: Q.userId }, qt, SECRET);
    const before = (await t.pg.query<{ n: number }>(`select count(*)::int n from app.claim`)).rows[0]!.n;
    const r1 = await create(P.token, { valuesEnc: b64(await encryptField(p2s.dek, { tenantId, fieldTypeId: FT }, enc(SECRET))) });
    const r2 = await create(P.token, { valuesEnc: b64(await encryptField(qs.dek, { tenantId: qt, fieldTypeId: FT }, enc(SECRET))) });
    const r3 = await create(P.token, { valuesEnc: b64(q2.envelope), dataKey: q2.dataKey }); // 남의 기기(Q)로 래핑한 새 DEK
    for (const r of [r1, r2, r3]) {
      expect(r.statusCode).toBe(409);
      expect(r.json().error.code).toBe('bad_data_key');
    }
    expect((await t.pg.query<{ n: number }>(`select count(*)::int n from app.claim`)).rows[0]!.n).toBe(before);
  });
});

describe('읽기: sensitive 게이트(기기 + 최근 MFA, 소유자 본인)', () => {
  it('암호문과 이 기기 래핑본만, no-store, 감사 sensitive_fetch → 브라우저가 풀면 원래 값', async () => {
    const { id } = await secretClaim();
    const r = await call('GET', `/claims/${id}/sensitive-values`, P.fresh);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json().wraps).toHaveLength(1);
    expect(await openValues(P, tenantId, r.json())).toEqual(SECRET);
    const a = await t.pg.query(`select 1 from audit.audit_log where action = 'sensitive_fetch' and entity_type = 'claim' and entity_id = $1`, [id]);
    expect(a.rows).toHaveLength(1);
  });

  it('mfa_required·device_required, 같은 조직 다른 planner·다른 조직은 404(bz_crypto 소유자 전용)', async () => {
    const { id } = await secretClaim();
    expect((await call('GET', `/claims/${id}/sensitive-values`, P.token)).json().error.code).toBe('mfa_required');
    expect((await call('GET', `/claims/${id}/sensitive-values`, ownerToken)).json().error.code).toBe('device_required');
    // P2 토큰은 기기 + 최근 MFA가 있지만 청구 소유자가 아니다
    expect((await call('GET', `/claims/${id}/sensitive-values`, P2.token)).statusCode).toBe(404);
    expect((await call('GET', `/claims/${id}/sensitive-values`, Q.fresh)).statusCode).toBe(404);
  });
});

describe('편집 왕복·재서명(0023 commitment)·감사', () => {
  it('같은 내용으로 저장하면(valuesEnc 생략) 서명 유지·감사 없음, 비민감 값이 바뀌면 민감 값은 그대로지만 서명 무효(0024, D-054)', async () => {
    const c = await secretClaim();
    await signNow(c.id, c.dek);
    const same = await patch(c.id, c.version);
    expect(same.statusCode).toBe(200);
    expect(await live(c.id)).toBe(1);
    const r = await patch(c.id, same.json().version, { values: { ...PLAIN_VALUES, pet_name: '초코2' } });
    expect(r.statusCode).toBe(200);
    expect(await live(c.id)).toBe(0);
    expect(await openValues(P, tenantId, await readValues(c.id))).toEqual(SECRET);
    expect((await t.pg.query(`select 1 from audit.audit_log where action = 'claim_sensitive_change' and entity_id = $1`, [c.id])).rows).toHaveLength(0);
    const a = await t.pg.query<{ actor_id: string; meta: object }>(
      `select actor_id, meta from audit.audit_log where action = 'claim_content_change' and entity_id = $1`,
      [c.id],
    );
    expect(a.rows.map((x) => ({ ...x }))).toEqual([
      { actor_id: P.userId, meta: { reason: 'content_changed', source: 'claim', op: 'update', fields: ['values'], invalidated: 1, revoked: 0 } },
    ]);
  });

  it('대상 보험사(PUT targets): 같은 목록이면 교체하지 않아 서명 유지, 바뀌면 서명 무효(0024, D-054)', async () => {
    const c = await secretClaim();
    const put = (targets: object[]) => call('PUT', `/claims/${c.id}/targets`, P.token, { targets });
    expect((await put([{ insurerId: 1 }, { insurerId: 2, isGroupInsurance: true }])).statusCode).toBe(200);
    await signNow(c.id, c.dek);
    const same = await put([{ insurerId: 1 }, { insurerId: 2, isGroupInsurance: true }]);
    expect(same.statusCode).toBe(200);
    expect(same.json().targets.map((x: { insurerId: number }) => x.insurerId)).toEqual([1, 2]);
    expect(await live(c.id)).toBe(1);
    // 쓸 권한이 없는 같은 조직 owner는 같은 목록이어도 예전처럼 403(무변경 생략은 쓸 수 있는 사용자만)
    const byOwner = await call('PUT', `/claims/${c.id}/targets`, ownerToken, { targets: [{ insurerId: 1 }, { insurerId: 2, isGroupInsurance: true }] });
    expect(byOwner.statusCode).toBe(403);
    expect(await live(c.id)).toBe(1);
    const changed = await put([{ insurerId: 2, isGroupInsurance: true }, { insurerId: 1 }]);
    expect(changed.json().targets.map((x: { insurerId: number }) => x.insurerId)).toEqual([2, 1]);
    expect(await live(c.id)).toBe(0);
  });

  it('불러오기 → 복호화 → 수정 → 새 DEK로 재암호화 → 다시 열면 새 값, 서명 무효(재서명 필요) + 감사(사유·건수·행위자)', async () => {
    const c = await secretClaim();
    await signNow(c.id, c.dek);
    const cur = await openValues(P, tenantId, await readValues(c.id));
    const next = { ...cur, diagnosis: '십자인대파열EDITED' };
    const s = await sealFor(P, tenantId, next);
    const r = await patch(c.id, c.version, { valuesEnc: b64(s.envelope), dataKey: s.dataKey });
    expect(r.statusCode).toBe(200);
    expect(await openValues(P, tenantId, await readValues(c.id))).toEqual(next);
    expect(await live(c.id)).toBe(0);
    const a = await t.pg.query<{ actor_id: string; meta: object }>(
      `select actor_id, meta from audit.audit_log where action = 'claim_sensitive_change' and entity_id = $1`,
      [c.id],
    );
    expect(a.rows.map((x) => ({ ...x }))).toEqual([{ actor_id: P.userId, meta: { reason: 'values_enc_changed', op: 'replace', invalidated: 1, delegate: false } }]);
    // 재서명하면 새 암호문에 묶인 살아 있는 서명
    await signNow(c.id, s.dek);
    expect(await live(c.id)).toBe(1);
  });

  it('I9: PATCH 응답 effects는 이 저장이 무효로 한 서명·회수한 링크만 센다(이전 무효·회수는 빼고)', async () => {
    const c = await secretClaim();
    const link = (status: string) =>
      t.pg.query(
        `insert into app.signature_request (tenant_id, claim_id, token_hash, expires_at, status, roles, created_by)
         values ($1, $2, $3, now() + interval '1 day', $4, '{insured}', $5)`,
        [tenantId, c.id, randomBytes(32), status, P.userId],
      );
    await signNow(c.id, c.dek);
    const a = await patch(c.id, c.version, { insuredName: '홍길순' });
    expect(a.statusCode).toBe(200);
    expect(a.json().effects).toEqual({ invalidatedSignatures: 1, revokedLinks: 0 });
    const same = await patch(c.id, a.json().version, { insuredName: '홍길순' });
    expect(same.json().effects).toEqual({ invalidatedSignatures: 0, revokedLinks: 0 });
    await link('revoked');
    await link('pending');
    const b = await patch(c.id, same.json().version, { insuredName: '홍길동' });
    expect(b.json().effects).toEqual({ invalidatedSignatures: 0, revokedLinks: 1 });
  });

  it('null이면 민감 값을 지우고(서명 무효, hasSensitiveValues false), 서명 완료(signed) 뒤에는 민감 값 변경이 409 claim_locked', async () => {
    const c = await secretClaim();
    await signNow(c.id, c.dek);
    const r = await patch(c.id, c.version, { valuesEnc: null });
    expect(r.statusCode).toBe(200);
    expect(r.json().hasSensitiveValues).toBe(false);
    expect(await readValues(c.id)).toEqual({ valuesEnc: null, wraps: [], signatures: [] });
    expect(await live(c.id)).toBe(0);
    await signNow(c.id, c.dek);
    const v = (await call('POST', `/claims/${c.id}/status`, P.token, { to: 'signed', version: r.json().version })).json().version;
    const s = await sealFor(P, tenantId, SECRET);
    const locked = await patch(c.id, v, { valuesEnc: b64(s.envelope), dataKey: s.dataKey });
    expect(locked.statusCode).toBe(409);
    expect(locked.json().error.code).toBe('claim_locked');
    expect(await live(c.id)).toBe(1);
  });
});

describe('G5: 서버가 받은 본문·로그·감사에 민감 평문 0', () => {
  it('평문 거부·작성·읽기·수정 한 바퀴 동안 받은 본문(검증 뒤)·서버 로그(trace)·감사 로그에 평문이 없다', async () => {
    bodies.length = 0;
    logs.length = 0;
    await create(P.fresh, { values: { ...PLAIN_VALUES, diagnosis: SECRET.diagnosis } }); // 의도적 거부 1건
    const c = await secretClaim();
    await readValues(c.id);
    const s = await sealFor(P, tenantId, { ...SECRET, diagnosis: '십자인대파열EDITED' });
    expect((await patch(c.id, c.version, { valuesEnc: b64(s.envelope), dataKey: s.dataKey })).statusCode).toBe(200);
    const accepted = bodies.filter((b) => !JSON.stringify(b).includes(SECRET.diagnosis));
    expect(bodies.length - accepted.length).toBe(1);
    expect(accepted.length).toBeGreaterThanOrEqual(2);
    for (const p of [...PLAINS, 'EDITED']) expect(JSON.stringify(accepted)).not.toContain(p);
    const log = logs.join('');
    expect(logs.length).toBeGreaterThan(5);
    for (const p of [...PLAINS, 'EDITED']) expect(log).not.toContain(p);
    const audit = await t.pg.query<{ x: string }>(`select coalesce(string_agg(a::text, ''), '') x from audit.audit_log a`);
    for (const p of [...PLAINS, 'EDITED']) expect(audit.rows[0]!.x).not.toContain(p);
  });
});

describe('분실 선언 유예(0017)', () => {
  it('유예 중에는 기존 DEK로 민감 값을 쓰면 423 keys_loss_pending(별도 조직·planner, 다른 테스트에 영향 없음)', async () => {
    const L = await orgWithKeyedPlanner(t, 'cs-loss');
    const s = await encryptFor(t, L.planner.token, L.tenantId, L.planner.userId, enc(SECRET), FT);
    const c = (await create(L.planner.token, { valuesEnc: b64(s.envelope), dataKey: s.dataKey })).json();
    t.clock.now += 30_000;
    const fresh = (await call('POST', '/auth/totp/verify', L.planner.token, { code: totpAt(L.planner.totp, totpStep(t.clock.now)) })).json().accessToken;
    expect((await call('POST', '/key-loss/request', fresh)).statusCode).toBeLessThan(300);
    expect((await call('POST', '/key-loss/declare', null, { token: mailToken(t.mails.at(-1)!) })).statusCode).toBe(200);
    const env = await encryptField(s.dek, { tenantId: L.tenantId, fieldTypeId: FT }, enc({ diagnosis: 'x' }));
    const r = await call('PATCH', `/claims/${c.id}`, L.planner.token, { signMode: 'in_person', insuredName: '홍길동', values: PLAIN_VALUES, version: c.version, valuesEnc: b64(env) });
    expect(r.statusCode).toBe(423);
    expect(r.json().error.code).toBe('keys_loss_pending');
  });
});
