import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import { FakeObjectStore } from '@bozone/shared/fakes';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runKeyShred, SHRED_AUDIT_KEYS } from '../src/tasks/key-shred';

// D-053 T1-2: key:shred 태스크 — 유예가 끝난 세대만 파기(배치 커밋), 저장소 객체 삭제, 재실행 멱등, 감사 meta는 수치만.
// DB 규칙 자체(진행 중 청구·서명·계좌 등)는 back/db/test/m9-shred.test.ts가 본다. 여기는 잡의 순서·멱등·감사·저장소.
vi.setConfig({ testTimeout: 60_000 });
const u = (n: string) => `00000000-0000-4000-8000-0000000019${n}`;
const T1 = u('a1');
const T2 = u('a2');
const U1 = u('b1'); // 분실 선언 후 유예 경과
const U2 = u('b2'); // 유예 중(파기 대상 아님)
const K1 = u('c1');
const K2 = u('c2');
const C1 = u('d1');
const encHex = (dek: string) => `425a010101${dek.replace(/-/g, '')}${'00'.repeat(28)}`;
const sha = (b: string) => `'\\x${b.repeat(32)}'`;

let pg: PGlite;
const store = new FakeObjectStore();
const q = async <T>(s: string, p: unknown[] = []) => (await pg.query<T>(s, p)).rows;
const shred = (s: FakeObjectStore | null, batch = 1) => runKeyShred(pg, s, { batch, role: 'bz_jobs' });
const audits = () =>
  q<{ action: string; tenant_id: string | null; meta: Record<string, unknown> }>(
    `select action, tenant_id, meta from audit.audit_log where action in ('key_shred','purge') order by id`,
  );

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  await pg.exec(`
    insert into app.tenant (id, kind, name) values ('${T1}', 'solo', 'A'), ('${T2}', 'solo', 'B');
    insert into app.app_user (id, email, password_hash, name) values ('${U1}', 'u1@x.com', 'h', '가'), ('${U2}', 'u2@x.com', 'h', '나');
    insert into app.membership (tenant_id, user_id, role, status, joined_at) values
      ('${T1}', '${U1}', 'owner', 'active', now()), ('${T2}', '${U2}', 'owner', 'active', now());
    insert into app.key_generation (user_id, generation) values ('${U1}', 1), ('${U2}', 1);
    insert into app.auth_session (user_id, active_tenant_id, expires_at) values ('${U1}', '${T1}', now() + interval '30 days');
    insert into app.device_key (id, user_id, generation, public_key, public_key_sha256, platform, status, approved_at) values
      ('${u('e1')}', '${U1}', 1, '\\x0a', '\\xe1', 'browser', 'active', now()),
      ('${u('e2')}', '${U2}', 1, '\\x0b', '\\xe2', 'browser', 'active', now());
    begin;
    insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by) values
      ('${K1}', '${T1}', '${U1}', 1, 'planner_device'), ('${K2}', '${T2}', '${U2}', 1, 'planner_device');
    insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek) values
      ('${K1}', '${u('e1')}', 'hpke-p256-sha256-aes256gcm', '\\x01', '\\x01'), ('${K2}', '${u('e2')}', 'hpke-p256-sha256-aes256gcm', '\\x02', '\\x02');
    commit;
    insert into app.customer (id, tenant_id, owner_user_id, created_by_user_id, name, created_via, medical_note_enc) values
      ('${C1}', '${T1}', '${U1}', '${U1}', '김고객', 'manual', '\\x${encHex(K1)}');
    insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher) values
      ('${T1}', '${U1}', 'consent_evidence', 't/1/a', 'application/pdf', 1, 50, '${K1}', ${sha('aa')}),
      ('${T2}', '${U2}', 'consent_evidence', 't/2/b', 'application/pdf', 1, 50, '${K2}', ${sha('bb')});
    -- 분실 선언(지금, 유예 24시간) 뒤 U1만 시험용 시간 이동(트리거를 끄고 기한만 과거로)
    update app.key_generation set status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = now() + interval '24 hours';
    set session_replication_role = replica;
    update app.key_generation set loss_cooldown_until = now() - interval '1 second' where user_id = '${U1}';
    reset session_replication_role;
  `);
  for (const k of ['t/1/a', 't/2/b']) await store.put(k, new Uint8Array([1, 2, 3]));
}, 120_000);
afterAll(async () => {
  await pg?.close();
});

describe('key:shred 태스크', () => {
  it('저장소 없이 실행: 유예 경과 세대만 파기(배치마다 커밋), 객체는 대기로 남긴다', async () => {
    expect(await shred(null)).toEqual({ generations: 1, shredded: 1, dataKeys: 1, objectsDeleted: 0, objectsPending: 1, failed: 0 });
    expect(await q(`select user_id, status from app.key_generation order by user_id`)).toEqual([
      { user_id: U1, status: 'shredded' },
      { user_id: U2, status: 'loss_pending' }, // 유예 중: 그대로(취소하면 세대 유지)
    ]);
    expect(await q(`select id, status from app.data_key order by id`)).toEqual([
      { id: K1, status: 'shredded' },
      { id: K2, status: 'active' },
    ]);
    expect((await q<{ m: boolean }>(`select medical_note_enc is null m from app.customer where id = $1`, [C1]))[0]!.m).toBe(true);
    expect(await q(`select entity_type, field from app.sensitive_reentry order by entity_type`)).toEqual([
      { entity_type: 'customer', field: 'medical_note_enc' },
      { entity_type: 'file_object', field: 'content' },
    ]);
    expect(await store.exists('t/1/a')).toBe(true);
  });

  it('저장소와 함께 다시 실행: 대기 객체만 지우고 purged 표시, 남의 객체는 그대로', async () => {
    expect(await shred(store)).toEqual({ generations: 0, shredded: 0, dataKeys: 0, objectsDeleted: 1, objectsPending: 0, failed: 0 });
    expect(await store.exists('t/1/a')).toBe(false);
    expect(await store.exists('t/2/b')).toBe(true);
    expect(await q(`select storage_key, purged_at is not null p from app.file_object order by storage_key`)).toEqual([
      { storage_key: 't/1/a', p: true },
      { storage_key: 't/2/b', p: false },
    ]);
  });

  it('재실행은 멱등: 수치 0, 감사·재입력 표시 추가 없음', async () => {
    const before = (await audits()).length;
    const re = (await q<{ n: number }>(`select count(*)::int n from app.sensitive_reentry`))[0]!.n;
    expect(await shred(store)).toEqual({ generations: 0, shredded: 0, dataKeys: 0, objectsDeleted: 0, objectsPending: 0, failed: 0 });
    expect((await audits()).length).toBe(before);
    expect((await q<{ n: number }>(`select count(*)::int n from app.sensitive_reentry`))[0]!.n).toBe(re);
  });

  it('감사(N31 (d)): 시작·완료는 플랫폼 체인, 배치·객체 삭제는 테넌트 체인, meta는 수치(+결과 코드)만', async () => {
    const rows = await audits();
    expect(rows).toEqual([
      { action: 'key_shred', tenant_id: null, meta: { outcome: 'started', devices: 1, links: 0, sessions: 1 } },
      { action: 'key_shred', tenant_id: T1, meta: { data_keys: 1, records: 1, claims: 0, files: 1, reentries: 2 } },
      { action: 'key_shred', tenant_id: null, meta: { outcome: 'shredded', data_keys: 1 } },
      { action: 'purge', tenant_id: T1, meta: { files: 1 } },
    ]);
    for (const r of rows)
      for (const [k, v] of Object.entries(r.meta)) {
        expect(SHRED_AUDIT_KEYS).toContain(k);
        if (k === 'outcome') expect(['started', 'shredded']).toContain(v);
        else expect(typeof v).toBe('number');
      }
    expect(JSON.stringify(rows)).not.toMatch(/@|김고객|t\/1\/a|u1/);
  });
});

describe('세대별 실패 격리(반박 검토 M2)', () => {
  const U3 = u('b3'); // 배치가 실패하는 세대(유예 기한이 더 일러 할 일 목록 맨 앞)
  const U4 = u('b4');
  const K3 = u('c3');
  const K4 = u('c4');
  const C3 = u('d3');
  beforeAll(async () => {
    await pg.exec(`
      insert into app.tenant (id, kind, name) values ('${u('a3')}', 'solo', 'C'), ('${u('a4')}', 'solo', 'D');
      insert into app.app_user (id, email, password_hash, name) values ('${U3}', 'u3@x.com', 'h', '다'), ('${U4}', 'u4@x.com', 'h', '라');
      insert into app.membership (tenant_id, user_id, role, status, joined_at) values
        ('${u('a3')}', '${U3}', 'owner', 'active', now()), ('${u('a4')}', '${U4}', 'owner', 'active', now());
      insert into app.key_generation (user_id, generation) values ('${U3}', 1), ('${U4}', 1);
      insert into app.device_key (id, user_id, generation, public_key, public_key_sha256, platform, status, approved_at) values
        ('${u('e3')}', '${U3}', 1, '\\x0c', '\\xe3', 'browser', 'active', now()),
        ('${u('e4')}', '${U4}', 1, '\\x0d', '\\xe4', 'browser', 'active', now());
      begin;
      insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by) values
        ('${K3}', '${u('a3')}', '${U3}', 1, 'planner_device'), ('${K4}', '${u('a4')}', '${U4}', 1, 'planner_device');
      insert into app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek) values
        ('${K3}', '${u('e3')}', 'hpke-p256-sha256-aes256gcm', '\\x03', '\\x03'), ('${K4}', '${u('e4')}', 'hpke-p256-sha256-aes256gcm', '\\x04', '\\x04');
      commit;
      insert into app.customer (id, tenant_id, owner_user_id, created_by_user_id, name, created_via, medical_note_enc) values
        ('${C3}', '${u('a3')}', '${U3}', '${U3}', '고객', 'manual', '\\x${encHex(K3)}');
      -- 시험용 고장: C3를 고치는 UPDATE는 항상 실패(운영에서는 데이터 이상·버그 자리)
      create function pg_temp.boom() returns trigger language plpgsql as $f$ begin raise exception 'boom'; end $f$;
      create trigger zz_boom before update on app.customer for each row when (old.id = '${C3}') execute function pg_temp.boom();
      update app.key_generation set status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = now() + interval '24 hours'
       where user_id in ('${U3}', '${U4}');
      set session_replication_role = replica;
      update app.key_generation set loss_cooldown_until = now() - interval '2 hours' where user_id = '${U3}';
      update app.key_generation set loss_cooldown_until = now() - interval '1 second' where user_id = '${U4}';
      reset session_replication_role;
    `);
  });

  it('앞 세대(U3) 배치가 실패해도 begin은 모두 먼저 돌고, 뒤 세대(U4) 파기와 객체 단계는 계속한다. 고치면 다음 실행이 이어서 끝낸다', async () => {
    const errs: string[] = [];
    const r = await runKeyShred(pg, store, { batch: 1, role: 'bz_jobs', onError: (e) => void errs.push(e.stage) });
    expect(r).toMatchObject({ generations: 2, shredded: 1, failed: 1 });
    expect(errs).toEqual(['batch']);
    expect(await q(`select user_id, status from app.key_generation where user_id in ($1, $2) order by user_id`, [U3, U4])).toEqual([
      { user_id: U3, status: 'shredding' },
      { user_id: U4, status: 'shredded' },
    ]);
    // U3도 begin은 끝났다: 기기 폐기 = 래핑본 0
    expect((await q<{ n: number }>(`select count(*)::int n from app.data_key_wrap where data_key_id = $1`, [K3]))[0]!.n).toBe(0);
    await pg.exec(`drop trigger zz_boom on app.customer`);
    expect(await runKeyShred(pg, store, { batch: 1, role: 'bz_jobs' })).toMatchObject({ generations: 1, shredded: 1, failed: 0 });
    expect((await q<{ s: string }>(`select status s from app.key_generation where user_id = $1`, [U3]))[0]!.s).toBe('shredded');
  });
});
