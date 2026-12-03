// 템플릿 편집기의 순수 로직. 실제 템플릿에 편집을 해도 서버와 같은 검사(parseTemplate)를 통과하는 상태가 유지되는지 본다.
import { readFileSync } from 'node:fs';
import { FIELD_TYPES, referencedKeys } from '@bozone/shared';
import { describe, expect, it } from 'vitest';
import {
  addField,
  addParty,
  addSection,
  changeCondKind,
  changeFieldType,
  changePartyRole,
  conditionKeys,
  move,
  moveField,
  referencesTo,
  removeParty,
  removeSection,
  renameField,
  renameSection,
  templateIssues,
  type Tpl,
} from '../src/features/forms/model/template-edit';

const load = (line: string) => JSON.parse(readFileSync(`data/claim-templates/${line}/v1.json`, 'utf8')) as Tpl;
const LINES = ['non_life', 'life', 'dental'];

describe.each(LINES)('%s 템플릿 편집', (line) => {
  const base = load(line);
  it('불러온 그대로 문제가 없다', () => expect(templateIssues(base)).toEqual([]));

  it('구역·항목·당사자 추가 뒤에도 문제가 없다', () => {
    let t = addSection(base);
    const sec = t.sections.at(-1)!.key;
    t = addField(t, sec).tpl;
    t = addField(t, base.sections[0]!.key).tpl;
    t = addParty(t);
    expect(templateIssues(t)).toEqual([]);
    expect(new Set(t.fields.map((f) => f.key)).size).toBe(t.fields.length);
  });

  it('항목 종류를 무엇으로 바꿔도 그 항목 때문에 생기는 문제는 없다', () => {
    const key = base.fields.find((f) => !referencesTo(base, f.key).length)!.key;
    for (const type of FIELD_TYPES) {
      const t = { ...base, fields: base.fields.map((f) => (f.key === key ? changeFieldType(f, type) : f)) };
      expect(templateIssues(t).filter((m) => m.includes(`fields.${key}`)), type).toEqual([]);
    }
  });

  it('조건에서 쓰는 항목 key 를 바꾸면 참조도 따라간다', () => {
    const used = base.fields.find((f) => referencesTo(base, f.key).length);
    if (!used) return;
    const t = renameField(base, used.key, 'renamed_key');
    expect(templateIssues(t)).toEqual([]);
    expect(referencesTo(t, 'renamed_key')).toEqual(referencesTo(base, used.key));
    expect(referencesTo(t, used.key)).toEqual([]);
  });

  it('구역 key 를 바꾸면 항목도 따라가고, 항목이 있는 구역은 지우지 않는다', () => {
    const s = base.sections[0]!.key;
    const t = renameSection(base, s, 'renamed_section');
    expect(templateIssues(t)).toEqual([]);
    if (base.fields.some((f) => f.section === s)) expect(removeSection(base, s)).toBe(base);
  });

  it('같은 구역 안에서만 항목 순서를 바꾼다', () => {
    const f = base.fields[0]!;
    const up = moveField(base, f.key, -1);
    expect(up.fields).toEqual(base.fields);
    const down = moveField(base, f.key, 1);
    const sameSection = base.fields.filter((x) => x.section === f.section);
    if (sameSection.length > 1) {
      expect(down.fields.filter((x) => x.section === f.section).map((x) => x.key)[1]).toBe(f.key);
    }
    expect(templateIssues(down)).toEqual([]);
  });
});

describe('당사자', () => {
  const base = load('non_life');
  it('지우면 다른 당사자의 same_as 에서도 빠진다', () => {
    const t = removeParty({ ...base, parties: [...base.parties] }, 'contractor');
    const t2 = removeParty(t, 'beneficiary');
    expect(t2.parties.some((p) => p.same_as?.includes('beneficiary'))).toBe(false);
    expect(templateIssues(t2)).toEqual([]);
  });
  it('역할을 바꾸면 same_as 참조도 바뀐다', () => {
    const withRef = {
      ...base,
      parties: base.parties.map((p) => (p.role === 'beneficiary' ? { ...p, same_as: ['contractor' as const] } : p)),
    };
    const t = changePartyRole(withRef, 'contractor', 'claimant');
    expect(t.parties.find((p) => p.role === 'beneficiary')!.same_as).toEqual(['claimant']);
    expect(templateIssues(t)).toEqual([]);
  });
});

describe('조건식 종류 바꾸기', () => {
  it('묶음은 지금 조건을 안에 넣고, 단순 조건끼리는 항목·값을 이어받는다', () => {
    const c = { field: 'a', eq: 'x' };
    expect(changeCondKind(c, 'all', 'z')).toEqual({ all: [c] });
    expect(changeCondKind({ all: [c] }, 'any', 'z')).toEqual({ any: [c] });
    expect(changeCondKind(c, 'not', 'z')).toEqual({ not: c });
    expect(changeCondKind(c, 'ne', 'z')).toEqual({ field: 'a', ne: 'x' });
    expect(changeCondKind(c, 'in', 'z')).toEqual({ field: 'a', in: ['x'] });
    expect(changeCondKind({ all: [c] }, 'eq', 'z')).toEqual({ field: 'z', eq: true });
    expect(referencesTo(load('non_life'), 'nope')).toEqual([]);
  });
  it('조건 참조 목록은 자기 자신을 빼고 청구 기본값을 넣는다', () => {
    const t = load('non_life');
    const keys = conditionKeys(t, t.fields[0]!.key).map((k) => k.value);
    expect(keys).not.toContain(t.fields[0]!.key);
    expect(keys).toEqual(expect.arrayContaining(t.contextKeys ?? []));
    expect(referencedKeys({ any: [{ field: 'a', eq: 1 }] })).toEqual(['a']);
  });
  it('move 는 끝에서 넘치지 않는다', () => {
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(move([1, 2, 3], 1, 1)).toEqual([1, 3, 2]);
  });
});
