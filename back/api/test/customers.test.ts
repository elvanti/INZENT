import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from './support';

// TASK-041 done_when: 격리·assistant 권한, 서버 코드에서 평문 암호화 필드를 다루는 경로가 없음(코드 검색·테스트).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;
let planner2: U;
let assistant: U;
let admin: U;

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });

async function signup(email: string) {
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: email } });
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } });
  return { userId: s.json().userId as string, tenantId: s.json().tenantId as string, token: l.json().accessToken as string };
}
const sw = async (token: string, tenantId: string) => (await call('POST', '/me/active-tenant', token, { tenantId })).json().accessToken as string;
async function member(email: string, role: string): Promise<U> {
  await call('POST', '/tenant/invitations', owner.token, { email, role });
  const tok = mailToken(t.mails.at(-1)!);
  const u = await signup(email);
  await call('POST', '/auth/invitations/accept', u.token, { token: tok });
  return { userId: u.userId, token: await sw(u.token, owner.tenantId) };
}

beforeAll(async () => {
  t = await startTestApp();
  const o = await signup('own@c.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p1@c.com', 'planner');
  planner2 = await member('p2@c.com', 'planner');
  assistant = await member('as@c.com', 'assistant');
  admin = await member('ad@c.com', 'admin');
  // 배정(assistant → planner)은 TASK-016 후속 API 전이라 DB에 직접
  await t.pg.query(`insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id) values ($1, $2, $3)`, [owner.tenantId, assistant.userId, planner.userId]);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

const hong = { name: '홍길동', phone: '010-1234-5678', birthDate: '1990-01-01', gender: 'M', rrnFront6: '900101', rrnBack1: '1' };
let hongId: string;

describe('등록·조회', () => {
  it('planner 등록 → 주민번호는 앞6+뒤1 마스킹만 응답, 원본 앞6·뒤1·암호문 필드는 응답에 없다', async () => {
    const r = await call('POST', '/customers', planner.token, { fields: hong });
    expect(r.statusCode).toBe(201);
    const c = r.json();
    hongId = c.id;
    expect(c).toMatchObject({ name: '홍길동', phone: '01012345678', ownerUserId: planner.userId, createdByUserId: planner.userId, version: 1 });
    expect(c.rrnMasked).toMatch(/^900101-1\*+$/);
    for (const k of ['rrnFront6', 'rrnBack1', 'rrnEnc', 'medicalNoteEnc']) expect(c).not.toHaveProperty(k);
  });

  it('운전 구분(0032): 영업용이면 운전 여부 true, 비운전이면 false, 모르는 값은 400', async () => {
    const r = await call('POST', '/customers', planner.token, { fields: { name: '운전갑', drivingType: 'commercial' } });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ drivingType: 'commercial', isDriver: true });
    const u = await call('PATCH', `/customers/${r.json().id}`, planner.token, { version: 1, fields: { name: '운전갑', drivingType: 'none' } });
    expect(u.json()).toMatchObject({ drivingType: 'none', isDriver: false });
    expect((await call('POST', '/customers', planner.token, { fields: { name: '운전을', drivingType: 'truck' } })).statusCode).toBe(400);
  });

  it('엑셀 일괄 등록은 등록 경로를 excel 로 남기고, 그 밖의 경로 값은 400', async () => {
    const r = await call('POST', '/customers', planner.token, { fields: { name: '엑셀갑' }, createdVia: 'excel' });
    expect([r.statusCode, r.json().createdVia]).toEqual([201, 'excel']);
    const m = await call('POST', '/customers', planner.token, { fields: { name: '손입력' } });
    expect(m.json().createdVia).toBe('manual');
    expect((await call('POST', '/customers', planner.token, { fields: { name: '링크' }, createdVia: 'untact_link' })).statusCode).toBe(400);
  });

  it('형식 오류는 400(필드 메시지), 주민번호 앞6만 있고 뒤1 없으면 400', async () => {
    expect((await call('POST', '/customers', planner.token, { fields: { name: '김', phone: '12' } })).statusCode).toBe(400);
    expect((await call('POST', '/customers', planner.token, { fields: { name: '김', rrnFront6: '900101' } })).statusCode).toBe(400);
  });

  it('중복 후보(이름·생년월일·성별·연락처)는 409로 알려주고, 확인하면 등록', async () => {
    const d = await call('POST', '/customers', planner.token, { fields: hong });
    expect(d.statusCode).toBe(409);
    expect(d.json().duplicateIds).toEqual([hongId]);
    expect((await call('POST', '/customers', planner.token, { fields: hong, allowDuplicate: true })).statusCode).toBe(201);
  });

  it('검색: 부분 이름·초성·전화번호', async () => {
    await call('POST', '/customers', planner.token, { fields: { name: '김철수', phone: '01099998888' } });
    const names = async (q: string) =>
      (await call('GET', `/customers?q=${encodeURIComponent(q)}`, planner.token)).json().items.map((x: { name: string }) => x.name).sort();
    expect(await names('길동')).toEqual(['홍길동', '홍길동']);
    expect(await names('ㄱㅊ')).toEqual(['김철수']);
    expect(await names('9999')).toEqual(['김철수']);
  });

  it('목록 페이지: 이름 검색·전화 검색·전체 모두 total 은 조건 전체 건수, items 는 그 페이지만', async () => {
    const list = async (qs: string) => (await call('GET', `/customers?${qs}`, planner.token)).json() as { items: { name: string }[]; total: number };
    const all = await list('limit=100');
    const p1 = await list('limit=1&offset=1');
    expect(p1.total).toBe(all.total);
    expect(p1.items.map((x) => x.name)).toEqual([all.items[1]!.name]);
    const byName = await list(`q=${encodeURIComponent('길동')}&limit=1&offset=1`);
    expect(byName.total).toBe(2);
    expect(byName.items.map((x) => x.name)).toEqual(['홍길동']);
    expect((await list(`q=${encodeURIComponent('길동')}&offset=2`)).items).toEqual([]);
    const byPhone = await list('q=9999&limit=1');
    expect(byPhone).toMatchObject({ total: 1, items: [{ name: '김철수' }] });
  });
});

describe('가시성·권한(DB 정책 + rbac)', () => {
  it('배정 assistant·admin·owner는 보고, 다른 planner는 못 본다(404)', async () => {
    for (const u of [assistant, admin, owner]) expect((await call('GET', `/customers/${hongId}`, u.token)).statusCode).toBe(200);
    expect((await call('GET', `/customers/${hongId}`, planner2.token)).statusCode).toBe(404);
    expect((await call('GET', '/customers', planner2.token)).json().total).toBe(0);
  });

  it('assistant는 배정 planner 소유로 대리 등록, 배정 밖 planner 소유는 403', async () => {
    const ok = await call('POST', '/customers', assistant.token, { fields: { name: '대리' }, ownerUserId: planner.userId });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ ownerUserId: planner.userId, createdByUserId: assistant.userId });
    expect((await call('POST', '/customers', assistant.token, { fields: { name: '남' }, ownerUserId: planner2.userId })).statusCode).toBe(403);
  });

  it('수정: 담당 planner는 version으로(낡은 version 409), admin은 열람만(403)', async () => {
    const ok = await call('PATCH', `/customers/${hongId}`, planner.token, { version: 1, fields: { ...hong, memo: '메모' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ version: 2, memo: '메모' });
    expect((await call('PATCH', `/customers/${hongId}`, planner.token, { version: 1, fields: hong })).statusCode).toBe(409);
    expect((await call('PATCH', `/customers/${hongId}`, admin.token, { version: 2, fields: hong })).statusCode).toBe(403);
  });

  it('삭제: assistant 권한 없음(403), 담당 planner는 soft delete(감사 기록), 이후 404', async () => {
    expect((await call('DELETE', `/customers/${hongId}`, assistant.token)).statusCode).toBe(403);
    expect((await call('DELETE', `/customers/${hongId}`, planner.token)).statusCode).toBe(204);
    expect((await call('GET', `/customers/${hongId}`, planner.token)).statusCode).toBe(404);
    const a = await t.pg.query(`select 1 from audit.audit_log where action = 'delete' and entity_id = $1`, [hongId]);
    expect(a.rows).toHaveLength(1);
  });

  it('다른 조직에서는 404', async () => {
    const b = await signup('b@c.com');
    const bt = await sw(b.token, b.tenantId);
    const any = (await call('GET', '/customers', planner.token)).json().items[0].id;
    expect((await call('GET', `/customers/${any}`, bt)).statusCode).toBe(404);
  });
});

describe('평문 암호화 필드 경로 없음(코드 검색)', () => {
  it('back/api/src(민감 경로 모듈 밖)에 암호문 열 이름이 나오지 않는다', () => {
    const SRC = fileURLToPath(new URL('../src', import.meta.url));
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
    const hits = walk(SRC)
      .filter((f) => f.endsWith('.ts') && !f.replaceAll('\\', '/').includes(`${'modules'}/sensitive/`))
      .flatMap((f) => (/\b(rrn_enc|medical_note_enc|account_enc|values_enc|id_card_enc|stroke_enc)\b/.test(readFileSync(f, 'utf8')) ? [f] : []));
    expect(hits).toEqual([]);
  });
});
