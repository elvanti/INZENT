// 멱등성 I-1~I-5 의 실 PostgreSQL 동시성 확인. BZ_PG_URL(슈퍼유저)이 있을 때만 돈다(CI db-postgres 잡).
// PGlite 는 연결 하나라 Promise.all 도 직렬로 돈다. 여기서는 풀(max 8)로 요청 N개를 실제로 겹쳐 보내 중복이 0인지 본다.
import { createHash } from 'node:crypto';
import { uuidV7 } from '@bozone/crypto-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from '../support';

const PG_URL = process.env.BZ_PG_URL;
const N = 6;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe.skipIf(!PG_URL)('멱등성 동시 요청(실 PG)', { timeout: 120_000 }, () => {
  let t: TestApp;
  let tenantId: string;
  let ownerToken: string;
  let P: KeyedUser;
  const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, token = P.fresh) =>
    t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
  const many = <T>(f: () => Promise<T>) => Promise.all(Array.from({ length: N }, f));
  const count = async (q: string, p: unknown[]) => (await t.pg.query<{ n: number }>(q, p)).rows[0]!.n;

  const uploadFile = async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(1), 7);
    const id = (
      await call('POST', '/files', {
        purpose: 'claim_attachment',
        mime: 'image/jpeg',
        sizeBytes: 100,
        cipherBytes: e.envelope.length,
        sha256Cipher: hex(e.envelope),
        pageCount: 1,
        dataKey: e.dataKey,
      })
    ).json().fileId as string;
    await t.app.inject({
      method: 'PUT',
      url: `/v1/files/${id}/content`,
      headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' },
      payload: Buffer.from(e.envelope),
    });
    return id;
  };
  const claimBody = {
    line: 'non_life',
    signMode: 'in_person',
    insuredName: '홍길동',
    accidentType: 'disease',
    values: { accident_detail_mode: 'attached' },
  };

  beforeAll(async () => {
    t = await startTestApp({ pgUrl: PG_URL });
    ({ tenantId, ownerToken, planner: P } = await orgWithKeyedPlanner(t, 'idem-pg'));
    const tpl = readFileSync(
      fileURLToPath(new URL('../../../../data/claim-templates/non_life/v1.json', import.meta.url)),
      'utf8',
    );
    await t.pg.query(
      `insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`,
      [tpl],
    );
    await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나손해보험', '가나');
                     insert into ref.insurer_line (insurer_id, line, claim_fax_number, source_url, verified_at, claim_fax_mode) values (1, 'non_life', '0200000000', 'https://x', now(), 'fixed')`);
  }, 180_000);
  afterAll(async () => {
    await t?.close();
  });

  it('I-1 첨부: 같은 fileId 동시 N건 → 첨부 1건, 응답은 201 또는 409 attachment_conflict 뿐(500·already_signed 없음)', async () => {
    const claimId = (await call('POST', '/claims', claimBody)).json().id as string;
    const fileId = await uploadFile();
    const rs = await many(() => call('POST', `/claims/${claimId}/attachments`, { fileId, pageCount: 1 }));
    for (const r of rs) expect([201, 409]).toContain(r.statusCode);
    expect(rs.filter((r) => r.statusCode === 409).every((r) => r.json().error.code === 'attachment_conflict')).toBe(true);
    expect(
      await count(
        `select count(*)::int n from app.claim_attachment where claim_id = $1 and file_id = $2 and deleted_at is null`,
        [claimId, fileId],
      ),
    ).toBe(1);
  });

  it('I-2 재청구: 같은 원본 동시 N건 → 열린 재청구 1건, 201 응답은 모두 같은 id', async () => {
    const o = (await call('POST', '/claims', claimBody)).json().id as string;
    await call('PUT', `/claims/${o}/targets`, { targets: [{ insurerId: 1 }] });
    await t.pg.exec(`alter table app.claim disable trigger claim_before_update; update app.claim set status = 'sent' where id = '${o}';
                     alter table app.claim enable trigger claim_before_update`);
    const rs = await many(() => call('POST', `/claims/${o}/reclaim`));
    for (const r of rs) expect([201, 409]).toContain(r.statusCode);
    expect(new Set(rs.filter((r) => r.statusCode === 201).map((r) => r.json().id)).size).toBe(1);
    expect(
      await count(`select count(*)::int n from app.claim where reclaim_of_id = $1 and deleted_at is null`, [o]),
    ).toBe(1);
  });

  it('I-3 초대: 같은 이메일 동시 N건 → 수락 전 초대 1건, 응답은 201 또는 409 invitation_pending', async () => {
    const rs = await many(() =>
      call('POST', '/tenant/invitations', { email: 'race@idem-pg.com', role: 'planner' }, ownerToken),
    );
    for (const r of rs) expect([201, 409]).toContain(r.statusCode);
    expect(rs.filter((r) => r.statusCode === 409).every((r) => r.json().error.code === 'invitation_pending')).toBe(true);
    expect(
      await count(`select count(*)::int n from app.invitation where email = $1 and accepted_at is null`, [
        'race@idem-pg.com',
      ]),
    ).toBe(1);
  });

  it('I-4 파일: 같은 DEK·암호문 동시 N건(새 dataKey) → 파일 1건, 201 응답은 모두 같은 fileId(500 없음)', async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(9), 7);
    const body = {
      purpose: 'claim_attachment',
      mime: 'image/jpeg',
      sizeBytes: 100,
      cipherBytes: e.envelope.length,
      sha256Cipher: hex(e.envelope),
      dataKey: e.dataKey,
    };
    const rs = await many(() => call('POST', '/files', body));
    for (const r of rs) expect([201, 409]).toContain(r.statusCode);
    expect(new Set(rs.filter((r) => r.statusCode === 201).map((r) => r.json().fileId)).size).toBe(1);
    expect(
      await count(`select count(*)::int n from app.file_object where data_key_id = $1 and deleted_at is null`, [
        e.dataKey.id,
      ]),
    ).toBe(1);
  });

  it('I-5 고객: 같은 클라이언트 id 동시 N건(allowDuplicate=true) → 고객 1명, 응답은 모두 201 같은 id', async () => {
    const id = uuidV7();
    const fields = { name: '동시고객', phone: '01099990000', birthDate: '1985-05-05', gender: 'M' };
    const rs = await many(() => call('POST', '/customers', { id, fields, allowDuplicate: true }));
    expect(rs.map((r) => [r.statusCode, r.json().id])).toEqual(Array.from({ length: N }, () => [201, id]));
    expect(await count(`select count(*)::int n from app.customer where name = $1`, ['동시고객'])).toBe(1);
  });
});
