// 배치 편집기의 순수 로직. 편집기가 만드는 칸이 서버 형식 검사(SeedLayoutItemSchema)와 템플릿 대조(layoutIssues)를 통과하는지 실제 템플릿으로 본다.
import { readFileSync } from 'node:fs';
import { layoutIssues, parseTemplate, SeedLayoutItemSchema } from '@bozone/shared';
import { describe, expect, it } from 'vitest';
import {
  changeKind,
  checkValues,
  deltaToPt,
  moveItem,
  newItem,
  pointToPt,
  resizeItem,
  sourceOptions,
  usableKinds,
} from '../src/features/forms/model/edit';
import type { FieldMapItem, TemplateSchema } from '../src/features/forms/model/types';

const load = (line: string) => {
  const raw = JSON.parse(readFileSync(`data/claim-templates/${line}/v1.json`, 'utf8')) as unknown;
  const r = parseTemplate(raw, { lines: 'any' });
  if (!r.ok) throw new Error(r.issues.join('\n'));
  return { tpl: r.template, schema: raw as TemplateSchema };
};

/** pdf.js 1.4배 세로 쪽(842pt 높이)의 변환 행렬: 위가 0, y 가 아래로 */
const T = [1.4, 0, 0, -1.4, 0, 842 * 1.4];

describe('좌표 변환', () => {
  it('화면 이동은 pt 로 1/1.4, 아래로 끌면 y 가 줄어든다', () => {
    expect(deltaToPt(T, 14, 28)).toEqual([10, -20]);
    const [x, y] = pointToPt(T, 140, 842 * 1.4 - 70);
    expect(x).toBeCloseTo(100);
    expect(y).toBeCloseTo(50);
  });
});

describe('칸 옮기기·폭', () => {
  it('0.5pt 로 맞추고 음수로 가지 않는다', () => {
    const f: FieldMapItem = { source: 'field.a', kind: 'text', page: 1, x: 10, y: 10 };
    expect(moveItem(f, 3.3, -2.2)).toMatchObject({ x: 13.5, y: 8 });
    expect(moveItem(f, -50, -50)).toMatchObject({ x: 0, y: 0 });
  });
  it('표는 줄과 칸이 함께 옮겨진다', () => {
    const t: FieldMapItem = { source: 'field.r', kind: 'table', page: 1, rows: [100, 80], columns: [{ key: 'a', x: 50 }] };
    expect(moveItem(t, 5, -10)).toMatchObject({ rows: [90, 70], columns: [{ key: 'a', x: 55 }] });
  });
  it('폭은 기본 폭에서 시작하고 체크는 폭이 없다', () => {
    expect(resizeItem({ source: 's', kind: 'text', page: 1 }, 10, 80).w).toBe(90);
    expect(resizeItem({ source: 's', kind: 'text', page: 1, w: 10 }, -100, 80).w).toBe(4);
    expect(resizeItem({ source: 's', kind: 'check', page: 1 }, 10, 80).w).toBeUndefined();
  });
});

describe.each(['non_life', 'dental', 'life'])('%s 템플릿으로 만든 칸은 서버 검사를 통과한다', (line) => {
  const { tpl, schema } = load(line);
  const pass = (items: FieldMapItem[]) => {
    for (const it of items) {
      const r = SeedLayoutItemSchema.safeParse(it);
      expect(r.success ? [] : r.error.issues.map((i) => `${it.source}: ${i.message}`)).toEqual([]);
    }
    expect(layoutIssues(items as never, tpl)).toEqual([]);
  };

  it('고를 수 있는 모든 출처(종류별)', () => {
    expect(usableKinds(schema)).toEqual(expect.arrayContaining(['text', 'check', 'digits']));
    for (const kind of usableKinds(schema)) {
      const items = sourceOptions(schema, kind).flatMap((o): FieldMapItem[] => {
        const base: FieldMapItem = { source: o.value, kind, page: 1, x: 10, y: 10 };
        if (kind === 'digits') return [{ ...base, cells: 6 }];
        if (kind !== 'check') return [base];
        const vs = checkValues(schema, o.value);
        return vs.length ? vs.map((v) => ({ ...base, value: v.value })) : [base];
      });
      expect(items.length).toBeGreaterThan(0);
      pass(items);
    }
  });
  it('새 칸과 종류 바꾸기', () => {
    const kinds = usableKinds(schema);
    const made = kinds.map((k) => newItem(k, 1, 20, 20, schema));
    pass(made);
    pass(made.flatMap((f) => kinds.map((k) => changeKind({ ...f, lines: 2, w: 50 }, k, schema))));
  });
});
