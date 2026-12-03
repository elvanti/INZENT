import { describe, expect, it } from 'vitest';
import { boxesOf } from '../src/features/forms/model/geometry';
import { sourceLabel } from '../src/features/forms/model/labels';
import type { TemplateSchema } from '../src/features/forms/model/types';

const schema: TemplateSchema = {
  title: '치과치료확인서',
  sections: [],
  fields: [
    { key: 'first_visit_date', type: 'date', label: '초진일자' },
    { key: 'onset_cause', type: 'radio', label: '발병원인', options: [{ value: 'injury', label: '상해' }] },
  ],
  parties: [{ role: 'insured', label: '피보험자' }],
};

describe('배치 칸 이름', () => {
  it('field·party·날짜 부분·선택지 값을 사람이 읽는 이름으로', () => {
    expect(sourceLabel({ source: 'field.first_visit_date.month', kind: 'text', page: 1 }, schema)).toBe('초진일자 (월)');
    expect(sourceLabel({ source: 'field.onset_cause', kind: 'check', page: 1, value: 'injury' }, schema)).toBe('발병원인 = 상해');
    expect(sourceLabel({ source: 'party.insured.rrn', kind: 'digits', page: 1 }, schema)).toBe('피보험자 · 주민번호');
    expect(sourceLabel({ source: 'claim.submitted_at', kind: 'text', page: 1 }, schema)).toBe('claim.submitted_at');
  });
});

describe('배치 칸 사각형(pt)', () => {
  it('체크는 정사각형, 글자는 기준선 아래로 조금, 반복 행은 행×열', () => {
    expect(boxesOf({ source: 's', kind: 'check', page: 1, x: 10, y: 20, size: 8 }, 0)).toEqual([
      { index: 0, kind: 'check', page: 1, x1: 10, y1: 20, x2: 18, y2: 28 },
    ]);
    const [t] = boxesOf({ source: 's', kind: 'text', page: 2, x: 10, y: 100, w: 50, size: 8 }, 1);
    expect(t).toMatchObject({ page: 2, x1: 10, x2: 60, y1: 98, y2: 108 });
    const rows = boxesOf(
      { source: 'field.t', kind: 'table', page: 1, rows: [500, 480], size: 7, columns: [{ key: 'a', x: 100 }, { key: 'b', x: 200 }] },
      2,
    );
    expect(rows).toHaveLength(4);
  });
});
