// SE-06(D-060 ③, D-061 ⑦ K7): 서버 단일 암·복호화 경로.
// 고객(주민번호·진료 메모)·청구(민감 템플릿 값)를 평문으로 받아 api 가 테넌트 DEK 로 암호화 → DB 에 평문 없음, 응답 기본 마스킹,
// 전체값은 담당 설계사 본인 + 세션 active·기기 + TOTP 5분(mfa_stale), assistant·admin 403, 열람마다 sensitive_full_view 감사(값 없음).
// 로그 위생: zod 오류·규칙 위반·DB 거부에서 평문이 응답·로그에 없다. 옛(기기 래핑) 봉투는 409 legacy_ciphertext(재입력 정책).
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { readEnvelopeHeader } from '@inzent/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@inzent/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, encryptFor, mailToken, orgWithKeyedPlanner, PW, startTestApp, type KeyedUser, type TestApp } from './support';

vi.setConfig({ testTimeout: 60_000 });
const RRN = '9001011234567';
const NOTE = '고혈압약복용MEDNOTESECRET';
const SECRET = { diagnosis: '슬개골탈구3기PLAINTEXT', treatment_detail: '좌측슬개골수술SECRETNOTE' };
const PLAINS = [RRN, '1234567', 'MEDNOTESECRET', '고혈압약복용', '슬개골탈구3기', 'PLAINTEXT', 'SECRETNOTE'];
const PLAIN_VALUES = { claim_type: 'new', pet_name: '초코', pet_accident_type: 'disease', claim_collateral: ['medical_expense'] };

const logs: string[] = [];
let t: TestApp;
let tenantId: string;
let ownerToken: string;
let P: KeyedUser;
let Q: KeyedUser; // 다른 조직
let assistant: string;
let admin: string;

const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const noPlain = (s: string) => {
  for (const p of PLAINS) expect(s).not.toContain(p);
};

async function member(email: string, role: string) {
  await call('POST', '/tenant/invitations', ownerToken, { email, role });
  const inv = mailToken(t.mails.at(-1)!);
  await call('POST', '/auth/signup', null, { email, password: PW, name: role });
  const tok = (await call('POST', '/auth/login', null, { email, password: PW })).json().accessToken as string;
  await call('POST', '/auth/invitations/accept', tok, { token: inv });
  return (await call('POST', '/me/active-tenant', tok, { tenantId })).json().accessToken as string;
}

beforeAll(async () => {
  t = await startTestApp({
    logStream: new Writable({
      write(c: Buffer, _e, cb) {
        logs.push(c.toString('utf8'));
        cb();
      },
    }),
  });
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/pet/v2.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('pet', 2, 'published', $1::jsonb, now())`, [tpl]);
  const a = await orgWithKeyedPlanner(t, 'ss');
  tenantId = a.tenantId;
  ownerToken = a.ownerToken;
  P = a.planner;
  Q = (await orgWithKeyedPlanner(t, 'ss-other')).planner;
  assistant = await member('as-ss@k.com', 'assistant');
  admin = await member('ad-ss@k.com', 'admin');
  await t.pg.query(`insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id)
                    select $1, user_id, $2 from app.membership where tenant_id = $1 and role = 'assistant'`, [tenantId, P.userId]);
  await t.pg.query(`insert into app.tenant_feature_flag (tenant_id, key, enabled) values ($1, 'customer_rrn_storage', true)`, [tenantId]);
}, 240_000);
afterAll(async () => {
  await t?.close();
});

/** 매 테스트 새 고객 + 평문 저장. 시계를 되돌릴 수 없으니 fresh 토큰은 테스트마다 새로 받는다 */
async function fresh() {
  t.clock.now += 30_000;
  const { totpAt, totpStep } = await import('@inzent/server-core');
  return (await call('POST', '/auth/totp/verify', P.token, { code: totpAt(P.totp, totpStep(t.clock.now)) })).json().accessToken as string;
}
async function customerWithSecrets() {
  const id = (await call('POST', '/customers', P.token, { fields: { name: '홍길동' } })).json().id as string;
  const r = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 1, rrn: '900101-1234567', medicalNote: NOTE });
  expect(r.statusCode, r.body).toBe(200);
  expect(r.json()).toMatchObject({ hasRrn: true, hasMedicalNote: true });
  return id;
}

describe('고객: 평문 입력 → 서버 암호화', () => {
  it('고객 수정에서 주민번호 앞자리를 바꾸면 저장된 13자리(다른 번호)를 지운다, 그대로면 둔다', async () => {
    const id = await customerWithSecrets();
    const same = await call('PATCH', `/customers/${id}`, P.token, {
      version: 2,
      fields: { name: '홍길동', rrnFront6: '900101', rrnBack1: '1', memo: '메모' },
    });
    expect(same.json()).toMatchObject({ rrnStored: true });
    const changed = await call('PATCH', `/customers/${id}`, P.token, {
      version: same.json().version,
      fields: { name: '홍길동', rrnFront6: '910101', rrnBack1: '1', memo: '메모' },
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json()).toMatchObject({ rrnStored: false });
  });

  it('보내지 않은 항목의 있음/없음은 실제 저장 여부로 답한다(주민번호 없이 메모만 쓰면 hasRrn false)', async () => {
    const id = (await call('POST', '/customers', P.token, { fields: { name: '메모만' } })).json().id as string;
    const r = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 1, medicalNote: NOTE });
    expect(r.json()).toMatchObject({ hasRrn: false, hasMedicalNote: true });
    const r2 = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 2, medicalNote: null });
    expect(r2.json()).toMatchObject({ hasRrn: false, hasMedicalNote: false });
  });

  it('DB 에는 암호문 열만(테넌트 DEK 봉투), 앞6·뒤1은 파생해 저장, 응답·감사에 평문 없음', async () => {
    const id = await customerWithSecrets();
    const row = (
      await t.pg.query<{ rrn_enc: Uint8Array; medical_note_enc: Uint8Array; rrn_front6: string; rrn_back1: string; dump: string }>(
        `select rrn_enc, medical_note_enc, rrn_front6, rrn_back1, c::text as dump from app.customer c where id = $1`,
        [id],
      )
    ).rows[0]!;
    expect([row.rrn_front6, row.rrn_back1]).toEqual(['900101', '1']);
    noPlain(row.dump);
    const h = readEnvelopeHeader(row.rrn_enc);
    expect(h.fieldTypeId).toBe(ENC_FIELD_TYPE_IDS.rrn);
    expect(readEnvelopeHeader(row.medical_note_enc).fieldTypeId).toBe(ENC_FIELD_TYPE_IDS.medical_note);
    const k = (await t.pg.query(`select scope, purpose, tenant_id from app.data_key where id = $1`, [h.dekId])).rows[0];
    expect(k).toEqual({ scope: 'tenant', purpose: 'field', tenant_id: tenantId });
    noPlain((await t.pg.query<{ x: string }>(`select coalesce(string_agg(e::text, ''), '') x from audit.audit_log e`)).rows[0]!.x);
  });

  it('응답 기본 마스킹: planner·assistant·admin 모두 앞6-뒤1******, 진료 메모 없음', async () => {
    const id = await customerWithSecrets();
    for (const tok of [P.token, assistant, admin]) {
      const r = await call('GET', `/customers/${id}/sensitive-view`, tok);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toEqual({ view: 'masked', rrn: '900101-1******', medicalNote: null });
      expect(r.headers['cache-control']).toBe('no-store');
    }
  });

  it('전체값: 담당 설계사 + TOTP 5분 → 평문 + sensitive_full_view 감사(값 없음). 5분 지나면 403 mfa_stale', async () => {
    const id = await customerWithSecrets();
    const tok = await fresh();
    const r = await call('GET', `/customers/${id}/sensitive-view?view=full`, tok);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ view: 'full', rrn: RRN, medicalNote: NOTE });
    const ev = (
      await t.pg.query<{ meta: { fields: string }; actor_id: string }>(
        `select meta, actor_id from audit.audit_log where action = 'sensitive_full_view' and entity_id = $1`,
        [id],
      )
    ).rows;
    expect(ev).toEqual([{ meta: { fields: 'rrn,medical_note' }, actor_id: P.userId }]);
    t.clock.now += 5 * 60_000 + 1_000;
    const stale = await call('GET', `/customers/${id}/sensitive-view?view=full`, tok);
    expect(stale.statusCode).toBe(403);
    expect(stale.json().error.code).toBe('mfa_stale');
  });

  it('전체값 거부: assistant·admin·owner(남의 고객) 403 full_view_forbidden, 다른 조직 404 — 감사·평문 없음', async () => {
    const id = await customerWithSecrets();
    for (const tok of [assistant, admin, ownerToken]) {
      const r = await call('GET', `/customers/${id}/sensitive-view?view=full`, tok);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe('full_view_forbidden');
      noPlain(r.body);
    }
    expect((await call('GET', `/customers/${id}/sensitive-view?view=full`, Q.fresh)).statusCode).toBe(404);
    const n = (await t.pg.query(`select count(*)::int n from audit.audit_log where action = 'sensitive_full_view' and entity_id = $1`, [id])).rows[0];
    expect(n).toEqual({ n: 0 });
  });

  it('세션에 기기가 없으면 전체값 403 device_required(K7 세션 조건)', async () => {
    const id = (await call('POST', '/customers', ownerToken, { fields: { name: '김' } })).json().id as string;
    await call('PUT', `/customers/${id}/sensitive`, ownerToken, { version: 1, medicalNote: NOTE });
    const r = await call('GET', `/customers/${id}/sensitive-view?view=full`, ownerToken);
    expect(r.json().error.code).toBe('device_required');
  });

  it('옛 브라우저 봉투(기기 래핑 DEK)는 서버가 열지 않고 409 legacy_ciphertext(재입력)', async () => {
    const id = (await call('POST', '/customers', P.token, { fields: { name: '옛' } })).json().id as string;
    const x = await encryptFor(t, P.token, tenantId, P.userId, new TextEncoder().encode(NOTE), ENC_FIELD_TYPE_IDS.medical_note);
    expect((await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 1, dataKey: x.dataKey, medicalNoteEnc: b64(x.envelope) })).statusCode).toBe(200);
    const r = await call('GET', `/customers/${id}/sensitive-view?view=full`, await fresh());
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('legacy_ciphertext');
  });

  it('평문과 옛 봉투를 섞으면 400 mixed_encryption', async () => {
    const id = (await call('POST', '/customers', P.token, { fields: { name: '혼' } })).json().id as string;
    const r = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 1, medicalNote: NOTE, rrnEnc: 'QlpA' });
    expect(r.json().error.code).toBe('mixed_encryption');
  });
});

describe('청구: 민감 템플릿 값 평문 → 서버 암호화', () => {
  const create = (body: Record<string, unknown> = {}) =>
    call('POST', '/claims', P.token, { line: 'pet', signMode: 'in_person', insuredName: '홍길동', values: { ...PLAIN_VALUES, ...SECRET }, ...body });

  it('저장: 응답 values 는 비민감만, DB 는 암호문만. 마스킹 보기·전체값(감사)·남의 마스킹 보기는 null', async () => {
    const c = await create();
    expect(c.statusCode, c.body).toBe(201);
    const id = c.json().id as string;
    expect(c.json().values).toEqual(PLAIN_VALUES);
    expect(c.json().hasSensitiveValues).toBe(true);
    noPlain(c.body);
    noPlain((await t.pg.query<{ x: string }>(`select c::text x from app.claim c where id = $1`, [id])).rows[0]!.x);
    const m = (await call('GET', `/claims/${id}/sensitive-view`, P.token)).json();
    expect(m.view).toBe('masked');
    expect(Object.keys(m.values).sort()).toEqual(['diagnosis', 'treatment_detail']);
    noPlain(JSON.stringify(m));
    expect(m.valuesSha256).toMatch(/^[0-9a-f]{64}$/);
    const f = await call('GET', `/claims/${id}/sensitive-view?view=full`, await fresh());
    expect(f.json()).toMatchObject({ view: 'full', values: SECRET, valuesSha256: m.valuesSha256 });
    expect((await t.pg.query(`select 1 from audit.audit_log where action = 'sensitive_full_view' and entity_id = $1`, [id])).rows).toHaveLength(1);
    expect((await call('GET', `/claims/${id}/sensitive-view`, assistant)).json()).toEqual({ view: 'masked', values: null, valuesSha256: null });
    expect((await call('GET', `/claims/${id}/sensitive-view?view=full`, assistant)).json().error.code).toBe('full_view_forbidden');
  });

  it('수정: 민감 필드를 안 보내면 그대로(암호문 불변), 보내면 바꾼다. 옛 봉투와 섞으면 400', async () => {
    const id = (await create()).json().id as string;
    const enc = async () => (await t.pg.query<{ v: Buffer }>(`select values_enc v from app.claim where id = $1`, [id])).rows[0]!.v;
    const before = await enc();
    const p1 = await call('PATCH', `/claims/${id}`, P.token, { signMode: 'in_person', insuredName: '홍길동', values: PLAIN_VALUES, version: 1 });
    expect(p1.statusCode, p1.body).toBe(200);
    expect(Buffer.compare(await enc(), before)).toBe(0);
    const p2 = await call('PATCH', `/claims/${id}`, P.token, {
      signMode: 'in_person',
      insuredName: '홍길동',
      values: { ...PLAIN_VALUES, diagnosis: '바뀐진단', treatment_detail: SECRET.treatment_detail },
      version: p1.json().version,
    });
    expect(p2.statusCode, p2.body).toBe(200);
    const f = (await call('GET', `/claims/${id}/sensitive-view?view=full`, await fresh())).json();
    expect(f.values.diagnosis).toBe('바뀐진단');
    const mixed = await call('PATCH', `/claims/${id}`, P.token, {
      signMode: 'in_person',
      insuredName: '홍길동',
      values: { ...PLAIN_VALUES, ...SECRET },
      valuesEnc: null,
      version: p2.json().version,
    });
    expect(mixed.json().error.code).toBe('mixed_encryption');
  });
});

describe('로그 위생(D-060 ③): 평문이 응답·로그에 없다', () => {
  it('zod 검증 실패·주민번호 규칙 위반·DB 거부(저장 플래그 꺼짐)·전체값 거부', async () => {
    logs.length = 0;
    const id = (await call('POST', '/customers', P.token, { fields: { name: '로그' } })).json().id as string;
    // zod: version 형식 오류 + 평문 동봉
    const z1 = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 'x', rrn: '900101-1234567', medicalNote: NOTE });
    expect(z1.statusCode).toBe(400);
    expect(z1.json().error.code).toBe('validation_failed');
    // zod: 주민번호 형식 오류(값이 issues 에 실리지 않아야)
    const z2 = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 1, rrn: '9001011234567XX' });
    expect(z2.statusCode).toBe(400);
    // 규칙: 없는 날짜
    const bad = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 1, rrn: '901399-1234567' });
    expect(bad.json().error.code).toBe('invalid_rrn');
    // DB 거부: 저장 플래그 꺼짐(트리거 P0001/23514)
    await t.pg.query(`update app.tenant_feature_flag set enabled = false where tenant_id = $1 and key = 'customer_rrn_storage'`, [tenantId]);
    const off = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 1, rrn: '900101-1234567' });
    await t.pg.query(`update app.tenant_feature_flag set enabled = true where tenant_id = $1 and key = 'customer_rrn_storage'`, [tenantId]);
    expect(off.json().error.code).toBe('rrn_storage_disabled');
    // 청구: 민감 값 검증 오류
    const cv = await call('POST', '/claims', P.token, { line: 'pet', signMode: 'in_person', insuredName: '홍', values: { ...PLAIN_VALUES, ...SECRET, nope_field: RRN } });
    expect(cv.statusCode).toBe(400);
    for (const r of [z1, z2, bad, off, cv]) noPlain(r.body);
    expect(logs.length).toBeGreaterThan(0);
    noPlain(logs.join('\n'));
  });
});

describe('공개 면(SE-06 리뷰 M1)', () => {
  it('sensitive index 는 평문 경로(openField·키링)를 내보내지 않는다', async () => {
    const m = await import('../src/modules/sensitive');
    for (const k of ['openField', 'TenantKeyring', 'KeyringError', 'openEnvelope', 'DbTenantKeyStore'])
      expect(Object.keys(m)).not.toContain(k);
    expect(Object.keys(m)).toContain('sealField');
  });
  it('maskValue: 13자리는 앞6-뒤1******, 그 밖 숫자 8자리 이상은 끝 4자리, 나머지는 ***', async () => {
    // 마스킹 단위 확인(동적 import 라 경계 R9 lint 대상 밖 — 테스트 전용)
    const { maskValue } = await import('../src/modules/sensitive/service');
    expect(maskValue('900101-1234567')).toBe('900101-1******');
    expect(maskValue('1234567890123')).toBe('123456-7******');
    expect(maskValue('110-123-456789')).toBe('********6789');
    expect(maskValue('진단명')).toBe('***');
    expect(maskValue('')).toBeNull();
  });
});
