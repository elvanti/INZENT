import { describe, expect, it } from 'vitest';
import { buildBaseOverlay, type OverlayParty } from '../src/features/claims/pdf/baseOverlay';
import { TEMPLATES } from '../src/features/claims/model/templates';

// 원본 양식 위 오버레이: 배치(fieldMap) × 청구 값 → OverlayField
const dental = TEMPLATES.find((t) => t.id === 'dental/v1')!.template;
const party = (over: Partial<OverlayParty>): OverlayParty => ({
  role: 'insured',
  sameAsRole: null,
  name: null,
  phone: null,
  jobText: null,
  workplace: null,
  address: null,
  ...over,
});
const values = {
  first_visit_date: '2026-11-01',
  onset_cause: 'injury',
  missing_teeth: ['16', '21'],
  treatments: [
    { category: 'crown', tooth_no: '16', end_date: '2026-11-20' },
    { category: 'implant', tooth_no: '36', tooth_kind: 'permanent' },
    { category: 'crown', tooth_no: '26' },
    { category: 'crown', tooth_no: '27' },
  ],
};
const table = (match: string[], rows: number[], columns: Record<string, unknown>[]) => ({
  source: 'field.treatments',
  kind: 'table',
  page: 1,
  rows,
  size: 7,
  match: { key: 'category', in: match },
  columns,
});

describe('buildBaseOverlay', () => {
  it('글자(선택지 이름·날짜 나눔·여러 선택)·체크·당사자, 스냅숏에 없는 항목은 missing', () => {
    const r = buildBaseOverlay({
      template: dental,
      values,
      insuredName: '홍길동',
      parties: [party({ phone: '01012345678' })],
      signatures: {},
      fieldMap: [
        { source: 'field.onset_cause', kind: 'text', page: 1, x: 10, y: 20 },
        { source: 'field.first_visit_date.month', kind: 'text', page: 1, x: 30, y: 20, size: 8 },
        { source: 'field.missing_teeth', kind: 'text', page: 1, x: 40, y: 20, w: 100 },
        { source: 'field.onset_cause', kind: 'check', page: 1, x: 50, y: 20, value: 'injury' },
        { source: 'field.onset_cause', kind: 'check', page: 1, x: 60, y: 20, value: 'disease' },
        { source: 'field.missing_teeth', kind: 'check', page: 1, x: 70, y: 20, value: '21' },
        { source: 'field.patient_chart_no', kind: 'text', page: 1, x: 80, y: 20 },
        { source: 'party.insured.name', kind: 'text', page: 1, x: 90, y: 20 },
        { source: 'party.insured.phone', kind: 'text', page: 1, x: 100, y: 20 },
        { source: 'party.insured.rrn', kind: 'text', page: 1, x: 110, y: 20 },
      ],
    });
    const texts = r.fields.filter((f) => f.kind === 'text').map((f) => (f.kind === 'text' ? f.text : ''));
    expect(texts).toEqual(['상해(재해)', '11', '16, 21', '홍길동', '010-1234-5678']);
    expect(r.fields.filter((f) => f.kind === 'check').map((f) => f.x)).toEqual([50, 70]);
    expect(r.missing).toEqual(['party.insured.rrn']);
  });

  it('서명은 역할 PNG 를 그림으로, 같은 사람(sameAsRole)은 그 역할 값', () => {
    const png = new Uint8Array([1, 2, 3]);
    const r = buildBaseOverlay({
      template: dental,
      values: {},
      insuredName: '홍길동',
      parties: [party({ name: '김수익', role: 'beneficiary', sameAsRole: 'insured' }), party({ name: '홍길동' })],
      signatures: { insured: png },
      fieldMap: [
        { source: 'party.insured.signature', kind: 'signature', page: 2, x: 1, y: 2, w: 50 },
        { source: 'party.beneficiary.name', kind: 'text', page: 1, x: 1, y: 2 },
        { source: 'party.contractor.signature', kind: 'signature', page: 2, x: 1, y: 2 },
      ],
    });
    expect(r.fields[0]).toEqual({ kind: 'image', page: 1, x: 1, y: 2, width: 50, height: 20, png });
    expect(r.fields[1]).toMatchObject({ kind: 'text', text: '홍길동' });
    expect(r.fields).toHaveLength(2);
  });

  it('표: 대분류에 맞는 표의 빈 줄에 차례로 한 번만, 넘치면 다음 맞는 표, 그래도 넘치면 원본에는 안 찍음', () => {
    const r = buildBaseOverlay({
      template: dental,
      values,
      insuredName: '홍',
      parties: [],
      signatures: {},
      fieldMap: [
        table(['crown'], [500, 480], [
          { key: 'tooth_no', x: 100 },
          { key: 'end_date.day', x: 300 },
          { key: 'category', x: 10, kind: 'check', value: 'crown', dy: 5 },
        ]),
        table(['implant', 'crown'], [300], [
          { key: 'tooth_no', x: 100 },
          { key: 'tooth_kind', x: 20, kind: 'check', value: 'permanent' },
        ]),
      ],
    });
    const at = (y: number) => r.fields.filter((f) => f.y === y).map((f) => (f.kind === 'text' ? f.text : `check@${f.x}`));
    expect(at(500)).toEqual(['16', '20']);
    expect(at(505)).toEqual(['check@10']);
    expect(at(480)).toEqual(['26']);
    // 임플란트(2번째 행)가 둘째 표의 유일한 줄을 먼저 차지 → 넷째 행(크라운 27)은 원본에 안 찍힘
    expect(at(300)).toEqual(['36', 'check@20']);
    expect(r.fields.some((f) => f.kind === 'text' && f.text === '27')).toBe(false);
  });
});
