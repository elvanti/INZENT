import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadMigrations, migrate } from '../src/migrate';
import { emptyDb, MIGRATIONS_DIR, SLOW, type TestDb } from './harness';
import { invariantViolations } from './invariants';

// 0045: 운영자(bz_operator)의 양식 편집. 초안만 넣고, 배치는 게시된 템플릿 밑에서만 게시, 게시본은 그대로 고정
let t: TestDb;
const SHA = 'ab'.repeat(32);
const T1 = '00000000-0000-4000-8000-0000000000c1';

beforeAll(async () => {
  t = await emptyDb();
  await migrate(t.pg, loadMigrations(MIGRATIONS_DIR));
  await t.pg.exec(`
    insert into ref.claim_template (id, line, version, status, schema, published_at)
      values ('${T1}', 'non_life', 1, 'published', '{}', now());
    insert into ref.form_document (sha256, title) values (decode('${SHA}', 'hex'), '양식');`);
}, 120_000);
afterAll(async () => {
  await t.pg.close();
});

const asOperator = async <T>(sql: string, params: unknown[] = []) => {
  await t.pg.exec(`begin; set local role bz_operator;`);
  try {
    const r = await t.pg.query<T>(sql, params);
    await t.pg.exec(`commit`);
    return r;
  } catch (e) {
    await t.pg.exec(`rollback`);
    throw e;
  }
};
const one = async <T>(sql: string, params: unknown[] = []) => (await asOperator<T>(sql, params)).rows[0]!;

describe('0045 운영자 양식 편집', () => {
  it('DB 불변 조건(RLS FORCE·소유자·PUBLIC 실행 없음)을 지킨다', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });

  it('원본 양식 등록·제목 수정·태그 달기를 할 수 있다', SLOW, async () => {
    const sha2 = 'cd'.repeat(32);
    await asOperator(`insert into ref.form_document (sha256, title, byte_size) values (decode($1, 'hex'), '새 양식', 10)`, [sha2]);
    await asOperator(`update ref.form_document set title = '고친 양식' where sha256 = decode($1, 'hex')`, [sha2]);
    const tag = await one<{ id: number }>(`insert into ref.form_tag (grp, key, label) values ('doc', 'proxy', '위임장') returning id`);
    await asOperator(`insert into ref.form_document_tag (sha256, tag_id) values (decode($1, 'hex'), $2)`, [sha2, tag.id]);
    await asOperator(`delete from ref.form_document_tag where sha256 = decode($1, 'hex')`, [sha2]);
    // 용량·해시는 바꾸지 못한다(내용이 바뀌면 새 행)
    await expect(asOperator(`update ref.form_document set byte_size = 11 where sha256 = decode($1, 'hex')`, [sha2])).rejects.toThrow(/permission/);
  });

  it('템플릿·배치는 초안으로만 넣는다', SLOW, async () => {
    await expect(
      asOperator(`insert into ref.claim_template (line, version, status, schema) values ('non_life', 9, 'published', '{}')`),
    ).rejects.toThrow(/drafts only/);
    await expect(
      asOperator(
        `insert into ref.claim_form_layout (template_id, version, field_map, status) values ($1, 9, '[]', 'published')`,
        [T1],
      ),
    ).rejects.toThrow(/drafts only/);
  });

  it('배치는 게시된 템플릿 밑에서만 게시하고, 템플릿 게시 시각은 DB 가 찍는다', SLOW, async () => {
    const t2 = await one<{ id: string }>(
      `insert into ref.claim_template (line, version, status, schema) values ('non_life', 2, 'draft', '{}') returning id`,
    );
    const l2 = await one<{ id: string }>(
      `insert into ref.claim_form_layout (template_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
         values ($1, 1, '양식', decode($2, 'hex'), '[]', 'draft') returning id`,
      [t2.id, SHA],
    );
    await expect(
      asOperator(`update ref.claim_form_layout set status = 'published' where id = $1`, [l2.id]),
    ).rejects.toThrow(/publish the template first/);
    // 한 트랜잭션: 템플릿 게시 → 배치 게시 → 이전 템플릿 폐기
    await t.pg.exec(`begin; set local role bz_operator;`);
    await t.pg.query(`update ref.claim_template set status = 'published' where id = $1`, [t2.id]);
    await t.pg.query(`update ref.claim_form_layout set status = 'published' where id = $1`, [l2.id]);
    await t.pg.query(`update ref.claim_template set status = 'retired' where id = $1`, [T1]);
    await t.pg.exec(`commit`);
    const r = (
      await t.pg.query<{ status: string; published: boolean }>(
        `select status, published_at is not null as published from ref.claim_template where id = $1`,
        [t2.id],
      )
    ).rows[0]!;
    expect(r).toEqual({ status: 'published', published: true });
  });

  it('게시본은 고치거나 지우지 못하고, 초안은 지울 수 있다', SLOW, async () => {
    const pub = await one<{ id: string }>(`select id from ref.claim_template where line = 'non_life' and version = 2`);
    await expect(asOperator(`update ref.claim_template set schema = '{"x":1}' where id = $1`, [pub.id])).rejects.toThrow(/frozen/);
    await expect(asOperator(`delete from ref.claim_template where id = $1`, [pub.id])).rejects.toThrow(/cannot be deleted/);
    const d = await one<{ id: string }>(
      `insert into ref.claim_template (line, version, status, schema) values ('non_life', 3, 'draft', '{}') returning id`,
    );
    await asOperator(`update ref.claim_template set schema = '{"y":1}' where id = $1`, [d.id]);
    await asOperator(`delete from ref.claim_template where id = $1`, [d.id]);
  });

  it('고객·청구 테이블은 여전히 못 쓴다', SLOW, async () => {
    await expect(asOperator(`delete from app.claim`)).rejects.toThrow(/permission/);
  });
});
