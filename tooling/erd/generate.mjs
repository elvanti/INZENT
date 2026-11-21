// R15 ERD 자동 생성: back/db/migrations 전체를 PGlite에 적용한 뒤 카탈로그(pg_catalog)에서 ERD를 뽑는다.
// 원천은 실제 마이그레이션이다(schema.md mermaid·drizzle 정의는 낡아서 쓰지 않는다, refactor/schema-review.md §0).
// 출력은 결정적이다: 스키마 → 테이블 → 컬럼 ordinal 순, 생성 시각 같은 변동 값 없음. 스키마가 바뀌면 docs/erd의 git diff로 본다.
//
//   pnpm erd:write   docs/erd/{schema.dbml, <묶음>.mmd, _unassigned.mmd} 생성
//   pnpm erd:check   생성물과 커밋본이 다르면 diff를 출력하고 exit 1
//   node tooling/erd/generate.mjs --check --migrations <dir>   다른 마이그레이션 폴더로 대조(검증용)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadMigrations, migrate } from '../../back/db/src/migrate.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const MIGRATIONS = join(ROOT, 'back/db/migrations');
export const OUT_DIR = join(ROOT, 'docs/erd');
export const GROUPS_FILE = fileURLToPath(new URL('./groups.json', import.meta.url));
const SCHEMAS = ['app', 'audit', 'ref'];
/** 생성기가 쓰는 파일(README.md는 사람이 쓴다) */
const isGenerated = (f) => f === 'schema.dbml' || f.endsWith('.mmd');

// PGlite는 back/db의 의존성이다(루트에는 없다) → back/db 기준으로 해석한다.
const fromDb = createRequire(join(ROOT, 'back/db/package.json'));
const load = (spec) => import(pathToFileURL(fromDb.resolve(spec)).href);

/** 마이그레이션을 적용한 PGlite에서 카탈로그를 읽는다. */
export async function readCatalog(migrationsDir = MIGRATIONS) {
  const { PGlite } = await load('@electric-sql/pglite');
  const { citext } = await load('@electric-sql/pglite/contrib/citext');
  const { pg_trgm } = await load('@electric-sql/pglite/contrib/pg_trgm');
  const { pgcrypto } = await load('@electric-sql/pglite/contrib/pgcrypto');
  const pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  try {
    await migrate(pg, loadMigrations(migrationsDir));
    const q = async (sql) => (await pg.query(sql, [SCHEMAS])).rows;
    const tables = await q(`
      select n.nspname as schema, c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as force_rls,
             (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
             (select count(*)::int from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal) as triggers
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind in ('r', 'p') and n.nspname = any($1)
       order by n.nspname collate "C", c.relname collate "C"`);
    const columns = await q(`
      select n.nspname as schema, c.relname as table_name, a.attnum as ord, a.attname as name,
             format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as not_null,
             pg_get_expr(d.adbin, d.adrelid) as default_expr, a.attgenerated <> '' as generated
        from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where c.relkind in ('r', 'p') and n.nspname = any($1) and a.attnum > 0 and not a.attisdropped
       order by n.nspname collate "C", c.relname collate "C", a.attnum`);
    const constraints = await q(`
      select n.nspname as schema, c.relname as table_name, k.conname as name, k.contype as type,
             array(select a.attname from unnest(k.conkey) with ordinality u(n, i) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n order by u.i)::text[] as cols,
             rn.nspname as ref_schema, rc.relname as ref_table,
             array(select a.attname from unnest(k.confkey) with ordinality u(n, i) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n order by u.i)::text[] as ref_cols,
             k.confdeltype as on_delete, k.condeferrable as deferrable
        from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
        left join pg_class rc on rc.oid = k.confrelid left join pg_namespace rn on rn.oid = rc.relnamespace
       where k.contype in ('p', 'f', 'u') and n.nspname = any($1)
       order by n.nspname collate "C", c.relname collate "C", k.contype, k.conname collate "C"`);
    // 제약이 아닌 unique 인덱스(부분·표현식 포함)
    const uniqueIndexes = await q(`
      select n.nspname as schema, c.relname as table_name, i.relname as name, pg_get_indexdef(x.indexrelid) as def,
             x.indexprs is null and x.indpred is null as plain,
             array(select a.attname from unnest(x.indkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = x.indrelid and a.attnum = u.n order by u.o)::text[] as cols
        from pg_index x join pg_class c on c.oid = x.indrelid join pg_namespace n on n.oid = c.relnamespace join pg_class i on i.oid = x.indexrelid
       where x.indisunique and not x.indisprimary and n.nspname = any($1)
         and not exists (select 1 from pg_constraint k where k.conindid = x.indexrelid)
       order by n.nspname collate "C", c.relname collate "C", i.relname collate "C"`);
    const enums = await q(`
      select n.nspname as schema, t.typname as name,
             array(select e.enumlabel from pg_enum e where e.enumtypid = t.oid order by e.enumsortorder)::text[] as labels
        from pg_type t join pg_namespace n on n.oid = t.typnamespace
       where t.typtype = 'e' and n.nspname = any($1)
       order by n.nspname collate "C", t.typname collate "C"`);
    return { tables, columns, constraints, uniqueIndexes, enums };
  } finally {
    await pg.close();
  }
}

const key = (schema, name) => `${schema}.${name}`;
const ON_DELETE = { a: null, r: 'restrict', c: 'cascade', n: 'set null', d: 'set default' };
const dbmlType = (t) => (/^[A-Za-z_][\w.]*(\(\d+(,\d+)?\))?(\[\])?$/.test(t) ? t : `"${t}"`);

/** 카탈로그 → 테이블 모델(정렬은 카탈로그 쿼리가 보장) */
export function model(cat) {
  const tables = cat.tables.map((t) => ({
    ...t,
    id: key(t.schema, t.name),
    columns: [],
    pk: [],
    fks: [],
    uniques: [],
  }));
  const byId = new Map(tables.map((t) => [t.id, t]));
  for (const c of cat.columns) byId.get(key(c.schema, c.table_name)).columns.push(c);
  for (const k of cat.constraints) {
    const t = byId.get(key(k.schema, k.table_name));
    if (k.type === 'p') t.pk = k.cols;
    else if (k.type === 'u') t.uniques.push({ name: k.name, cols: k.cols, plain: true });
    else
      t.fks.push({
        name: k.name,
        cols: k.cols,
        ref: key(k.ref_schema, k.ref_table),
        refCols: k.ref_cols,
        onDelete: ON_DELETE[k.on_delete],
        deferrable: k.deferrable,
      });
  }
  for (const u of cat.uniqueIndexes)
    byId.get(key(u.schema, u.table_name)).uniques.push({ name: u.name, cols: u.cols, plain: u.plain, def: u.def });
  return { tables, byId, enums: cat.enums };
}

function toDbml(m, dormant) {
  const out = [
    '// 생성 파일: pnpm erd:write (tooling/erd/generate.mjs). 직접 고치지 않는다. 원천: back/db/migrations',
    '',
  ];
  for (const e of m.enums) out.push(`Enum ${e.schema}.${e.name} {`, ...e.labels.map((l) => `  "${l}"`), '}', '');
  for (const t of m.tables) {
    out.push(`Table ${t.id} {`);
    const singlePk = t.pk.length === 1 ? t.pk[0] : null;
    for (const c of t.columns) {
      const s = [];
      if (c.name === singlePk) s.push('pk');
      if (c.not_null) s.push('not null');
      if (t.uniques.some((u) => u.plain && u.cols.length === 1 && u.cols[0] === c.name)) s.push('unique');
      if (c.default_expr != null) s.push(`default: \`${c.default_expr}\``);
      if (c.generated) s.push(`note: 'generated'`);
      out.push(`  ${c.name} ${dbmlType(c.type)}${s.length ? ` [${s.join(', ')}]` : ''}`);
    }
    const idx = [];
    if (t.pk.length > 1) idx.push(`    (${t.pk.join(', ')}) [pk]`);
    for (const u of t.uniques) {
      if (u.plain && u.cols.length === 1) continue; // 컬럼 설정 unique로 표시함
      if (u.plain) idx.push(`    (${u.cols.join(', ')}) [unique, name: '${u.name}']`);
      else
        idx.push(
          `    \`${u.def.replace(/^.*? USING \w+ /, '')}\` [unique, name: '${u.name}', note: '부분·표현식 unique 인덱스']`,
        );
    }
    if (idx.length) out.push('', '  indexes {', ...idx, '  }');
    const rls = t.rls ? `RLS on${t.force_rls ? '(force)' : ''}` : 'RLS off';
    const note = `${rls} · 정책 ${t.policies} · 트리거 ${t.triggers}${dormant.has(t.id) ? ' · 휴면' : ''}`;
    out.push('', `  Note: '${note}'`, '}', '');
  }
  for (const t of m.tables)
    for (const f of t.fks) {
      const multi = f.cols.length > 1;
      const from = multi ? `${t.id}.(${f.cols.join(', ')})` : `${t.id}.${f.cols[0]}`;
      const to = multi ? `${f.ref}.(${f.refCols.join(', ')})` : `${f.ref}.${f.refCols[0]}`;
      const s = [f.onDelete && `delete: ${f.onDelete}`].filter(Boolean);
      out.push(
        `Ref ${f.name}: ${from} > ${to}${s.length ? ` [${s.join(', ')}]` : ''}${f.deferrable ? ' // deferrable' : ''}`,
      );
    }
  return `${out.join('\n').trimEnd()}\n`;
}

/** mermaid 식별자: 점 대신 밑줄, 휴면은 접미사 __dormant */
const mmdId = (id, dormant) => `${id.replace('.', '_')}${dormant.has(id) ? '__dormant' : ''}`;
const mmdType = (t) =>
  t
    .replace(/\[\]$/, '_array')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'unknown';

function toMermaid(m, title, ids, dormant, groupOf) {
  const inGroup = new Set(ids);
  const out = [
    `%% 생성 파일: pnpm erd:write (tooling/erd/generate.mjs). 직접 고치지 않는다. 묶음: ${title}`,
    '%% 표기: 엔티티 이름 = <스키마>_<테이블>, 휴면 테이블은 접미사 __dormant. 다른 묶음 테이블은 속성 없이 관계로만 나온다(아래 "외부" 주석).',
    'erDiagram',
  ];
  const external = new Map();
  for (const id of ids) {
    const t = m.byId.get(id);
    const fkCols = new Set(t.fks.flatMap((f) => f.cols));
    const uk = new Set(t.uniques.filter((u) => u.plain && u.cols.length === 1).map((u) => u.cols[0]));
    out.push(
      `  %% ${id}: ${t.rls ? `RLS on${t.force_rls ? '(force)' : ''}` : 'RLS off'} · 정책 ${t.policies} · 트리거 ${t.triggers}${dormant.has(id) ? ' · 휴면' : ''}`,
    );
    out.push(`  ${mmdId(id, dormant)} {`);
    for (const c of t.columns) {
      const keys = [t.pk.includes(c.name) && 'PK', fkCols.has(c.name) && 'FK', uk.has(c.name) && 'UK'].filter(Boolean);
      const note = [c.not_null ? null : 'null', c.default_expr != null ? 'default' : null].filter(Boolean).join(', ');
      out.push(
        `    ${mmdType(c.type)} ${c.name}${keys.length ? ` ${keys.join(', ')}` : ''}${note ? ` "${note}"` : ''}`,
      );
    }
    out.push('  }');
  }
  for (const id of ids) {
    const t = m.byId.get(id);
    for (const f of t.fks) {
      if (!inGroup.has(f.ref)) external.set(f.ref, groupOf.get(f.ref) ?? '_unassigned');
      const optional = f.cols.some((c) => !t.columns.find((x) => x.name === c).not_null);
      const oneToOne =
        t.uniques.some((u) => u.plain && u.cols.length === f.cols.length && u.cols.every((c) => f.cols.includes(c))) ||
        (t.pk.length === f.cols.length && t.pk.every((c) => f.cols.includes(c)));
      const rel = `${optional ? '|o' : '||'}--${oneToOne ? 'o|' : 'o{'}`;
      out.push(`  ${mmdId(f.ref, dormant)} ${rel} ${mmdId(id, dormant)} : "${f.cols.join(', ')}"`);
    }
  }
  if (external.size) {
    out.push('  %% 외부(다른 묶음) 테이블:');
    for (const [id, g] of [...external].sort(([a], [b]) => (a < b ? -1 : 1)))
      out.push(`  %%   ${mmdId(id, dormant)} -> ${g}.mmd`);
  }
  return `${out.join('\n')}\n`;
}

/** 전체 생성(파일 이름 → 내용). 쓰지 않는다. */
export async function build({ migrationsDir = MIGRATIONS, groupsFile = GROUPS_FILE } = {}) {
  const cat = await readCatalog(migrationsDir);
  const m = model(cat);
  const g = JSON.parse(readFileSync(groupsFile, 'utf8'));
  const dormant = new Set(g.dormant);
  const warnings = [];
  const groupOf = new Map();
  for (const grp of g.groups)
    for (const id of grp.tables) {
      if (!m.byId.has(id)) warnings.push(`groups.json: ${grp.id}의 ${id}는 DB에 없다`);
      else if (groupOf.has(id)) warnings.push(`groups.json: ${id}가 ${groupOf.get(id)}와 ${grp.id}에 중복`);
      else groupOf.set(id, grp.id);
    }
  for (const id of dormant) if (!m.byId.has(id)) warnings.push(`groups.json: dormant의 ${id}는 DB에 없다`);
  const unassigned = m.tables.map((t) => t.id).filter((id) => !groupOf.has(id));
  if (unassigned.length)
    warnings.push(`묶음 밖 테이블 ${unassigned.length}개 → _unassigned.mmd: ${unassigned.join(', ')}`);
  const files = new Map([['schema.dbml', toDbml(m, dormant)]]);
  for (const grp of g.groups) {
    const ids = grp.tables.filter((id) => groupOf.get(id) === grp.id);
    files.set(`${grp.id}.mmd`, toMermaid(m, grp.title, ids, dormant, groupOf));
  }
  if (unassigned.length) files.set('_unassigned.mmd', toMermaid(m, '미할당', unassigned, dormant, groupOf));
  const stats = {
    tables: m.tables.length,
    bySchema: Object.fromEntries(SCHEMAS.map((s) => [s, m.tables.filter((t) => t.schema === s).length])),
    fks: m.tables.reduce((n, t) => n + t.fks.length, 0),
    groups: Object.fromEntries(
      g.groups.map((grp) => [grp.id, grp.tables.filter((id) => groupOf.get(id) === grp.id).length]),
    ),
    unassigned,
  };
  return { files, stats, warnings, model: m };
}

function main(argv) {
  const check = argv.includes('--check');
  const mi = argv.indexOf('--migrations');
  const migrationsDir = mi >= 0 ? argv[mi + 1] : MIGRATIONS;
  return build({ migrationsDir }).then(({ files, stats, warnings }) => {
    for (const w of warnings) console.warn(`경고: ${w}`);
    console.log(
      `테이블 ${stats.tables} (${Object.entries(stats.bySchema)
        .map(([s, n]) => `${s} ${n}`)
        .join(', ')}), FK ${stats.fks}`,
    );
    const current = (existsSync(OUT_DIR) ? readdirSync(OUT_DIR, { withFileTypes: true }) : [])
      .filter((e) => e.isFile() && isGenerated(e.name))
      .map((e) => e.name);
    if (!check) {
      mkdirSync(OUT_DIR, { recursive: true });
      for (const f of current) if (!files.has(f)) rmSync(join(OUT_DIR, f)); // 없어진 묶음 파일 정리
      for (const [f, s] of files) writeFileSync(join(OUT_DIR, f), s);
      console.log(`docs/erd에 ${files.size}개 파일을 썼다`);
      return 0;
    }
    // --check: 임시 폴더에 생성해서 커밋본과 diff
    const tmp = mkdtempSync(join(tmpdir(), 'bozone-erd-'));
    try {
      for (const [f, s] of files) writeFileSync(join(tmp, f), s);
      const names = [...new Set([...current, ...files.keys()])].sort();
      let differ = false;
      for (const f of names) {
        const a = join(OUT_DIR, f);
        const b = join(tmp, f);
        const r = spawnSync(
          'diff',
          [
            '-u',
            '--label',
            `docs/erd/${f} (커밋본)`,
            '--label',
            `docs/erd/${f} (생성)`,
            current.includes(f) ? a : '/dev/null',
            files.has(f) ? b : '/dev/null',
          ],
          { encoding: 'utf8' },
        );
        if (r.status !== 0) {
          differ = true;
          process.stdout.write(r.stdout);
        }
      }
      console.log(differ ? 'ERD가 커밋본과 다르다 — pnpm erd:write 후 커밋한다' : 'ERD가 커밋본과 같다');
      return differ ? 1 : 0;
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(2);
    },
  );
}
