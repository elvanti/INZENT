import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '../src/migrate';
import { emptyDb, MIGRATIONS_DIR, SLOW, type TestDb } from './harness';

// 0043: 원본 양식 등록부·태그. 운영처럼 소유자 역할로 적용 — 기존 배치의 원본 PDF 를 등록부로 채우고, 배치 → 등록부 외래 키
let t: TestDb;
const all = loadMigrations(MIGRATIONS_DIR);
const m0043 = all.find((m) => m.id === '0043')!;
const SHA = 'ab'.repeat(32);

beforeAll(async () => {
  t = await emptyDb();
  await migrate(t.pg, all.filter((m) => m.id < '0043'));
  await t.pg.exec(`
    insert into ref.insurer (id, code, name, short_name, active) values (1, 'ga', '가나손해보험', '가나', true);
    insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', '{}'::jsonb, now());
    insert into ref.claim_form_layout (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
      select id, 1, v, 'ga/general.pdf', decode('${SHA}', 'hex'), '[]'::jsonb, 'published' from ref.claim_template, generate_series(1, 2) v;
    insert into ref.claim_form_layout (template_id, insurer_id, version, field_map, status)
      select id, 1, 3, '[]'::jsonb, 'draft' from ref.claim_template;`);
  await t.pg.exec(`begin; set local role bz_owner; ${m0043.sql}; commit;`);
}, 120_000);
afterAll(async () => {
  await t.pg.close();
});

describe('0043 원본 양식 등록부', () => {
  it('기존 배치의 원본 PDF 를 한 행으로 채운다(제목 = 기존 키, 보험사 유지)', SLOW, async () => {
    const r = await t.pg.query<{ h: string; title: string; insurer_id: number }>(
      `select encode(sha256, 'hex') h, title, insurer_id from ref.form_document`,
    );
    expect(r.rows).toEqual([{ h: SHA, title: 'ga/general.pdf', insurer_id: 1 }]);
  });

  it('등록부에 없는 원본 PDF 를 쓰는 배치는 넣을 수 없다', SLOW, async () => {
    await expect(
      t.pg.query(
        `insert into ref.claim_form_layout (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
         select id, 1, 4, 'x.pdf', decode(repeat('cd', 32), 'hex'), '[]'::jsonb, 'draft' from ref.claim_template`,
      ),
    ).rejects.toThrow(/claim_form_layout_base_pdf_fk/);
  });

  it('태그는 문서를 지우면 함께 지워지고, 배치가 쓰는 문서는 지울 수 없다', SLOW, async () => {
    await t.pg.exec(`
      insert into ref.form_tag (grp, key, label) values ('state', 'unused', '미사용');
      insert into ref.form_document (sha256, title) values (decode(repeat('ef', 32), 'hex'), '미사용 양식');
      insert into ref.form_document_tag (sha256, tag_id) select decode(repeat('ef', 32), 'hex'), id from ref.form_tag;`);
    await t.pg.exec(`delete from ref.form_document where sha256 = decode(repeat('ef', 32), 'hex')`);
    expect((await t.pg.query<{ n: number }>(`select count(*)::int n from ref.form_document_tag`)).rows[0]!.n).toBe(0);
    await expect(t.pg.query(`delete from ref.form_document where sha256 = decode($1, 'hex')`, [SHA])).rejects.toThrow(/foreign key/);
  });

  it('운영자 역할은 읽기만, 앱 역할은 권한 없음', SLOW, async () => {
    const can = async (role: string, sql: string) => {
      await t.pg.exec(`begin; set local role ${role};`);
      try {
        await t.pg.query(sql);
        return true;
      } catch {
        return false;
      } finally {
        await t.pg.exec(`rollback`);
      }
    };
    expect(await can('bz_operator', `select * from ref.form_document, ref.form_tag, ref.form_document_tag`)).toBe(true);
    expect(await can('bz_operator', `insert into ref.form_tag (grp, key, label) values ('doc', 'x', 'x')`)).toBe(false);
    expect(await can('bz_app', `select * from ref.form_document`)).toBe(false);
  });
});
