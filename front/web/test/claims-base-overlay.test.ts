import samsung from '../../../data/claim-forms/dental/samsung_life/v1.json';
import samsungLife from '../../../data/claim-forms/life/samsung_life/v1.json';
import {buildRenderModel} from '@inzent/shared';
import { describe, expect, it } from 'vitest';
import { buildBaseOverlay, type OverlayParty } from '../src/features/claims/pdf/baseOverlay';
import { TEMPLATES } from '../src/features/claims/model/templates';

// 원본 양식 위 오버레이: 배치(fieldMap) × 청구 값 → OverlayField
const dental = TEMPLATES.find((t) => t.id === 'dental/v1')!.template;
const life = TEMPLATES.find((t) => t.id === 'life/v2')!.template;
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

  it('주민번호(13자리 전체만)·생년월일은 등록 고객 신원에서, 같은 사람(sameAsRole)은 그 역할 고객', () => {
    const at = (x: number, r: ReturnType<typeof buildBaseOverlay>) => r.fields.find((f) => f.x === x && f.kind === 'text');
    const map = [
      { source: 'party.insured.rrn', kind: 'text', page: 1, x: 1, y: 1 },
      { source: 'party.insured.rrn_front', kind: 'text', page: 1, x: 2, y: 1 },
      { source: 'party.insured.birth', kind: 'text', page: 1, x: 3, y: 1 },
      { source: 'party.insured.birth_year', kind: 'text', page: 1, x: 4, y: 1 },
      { source: 'party.insured.birth_sex', kind: 'text', page: 1, x: 5, y: 1 },
      { source: 'party.beneficiary.rrn', kind: 'text', page: 1, x: 6, y: 1 },
      { source: 'party.contractor.rrn', kind: 'text', page: 1, x: 7, y: 1 },
      { source: 'party.insured.rrn', kind: 'digits', page: 1, x: 100, y: 1, w: 60, cells: 6 },
      { source: 'party.insured.rrn', kind: 'digits', page: 1, x: 200, y: 1, w: 70, cells: 7, skip: 6 },
    ];
    const full = buildBaseOverlay({
      template: dental,
      values: {},
      insuredName: '홍',
      parties: [party({}), party({ role: 'beneficiary', sameAsRole: 'insured' })],
      signatures: {},
      identities: { insured: { rrn: '9001011234567', birthDate: '1990-01-01' } },
      fieldMap: map,
    });
    expect([1, 2, 3, 4, 5, 6].map((x) => (at(x, full) as { text: string } | undefined)?.text)).toEqual([
      '900101-1234567',
      '900101',
      '1990.01.01',
      '1990',
      '900101-1',
      '900101-1234567',
    ]);
    expect(at(7, full)).toBeUndefined();
    // 칸 나눔: 앞 6칸은 x 100부터 10pt 간격, 뒤 7칸은 skip 6 으로 x 200부터
    const cells = full.fields.filter((f) => f.kind === 'text' && f.x >= 100) as { x: number; text: string }[];
    expect(cells.map((f) => `${f.x}:${f.text}`).join(' ')).toBe(
      '100:9 110:0 120:0 130:1 140:0 150:1 200:1 210:2 220:3 230:4 240:5 250:6 260:7',
    );
    const masked = buildBaseOverlay({
      template: dental,
      values: {},
      insuredName: '홍',
      parties: [],
      signatures: {},
      identities: { insured: { rrn: '900101-1******', birthDate: null } },
      fieldMap: map.slice(0, 3),
    });
    // 가린 번호는 주민번호 칸에 찍지 않고 missing(청구서 만들기를 막는다), 앞자리 칸은 찍는다
    expect(masked.fields.map((f) => (f.kind === 'text' ? f.text : ''))).toEqual(['900101']);
    expect(masked.missing).toEqual(['party.insured.rrn']);
  });

  // 2026-12-15 삼성생명 제보: 당사자를 등록하지 않고 서명까지 받은 청구는 수익자 행이 없어 "수익자 주민번호 13자리 필요"로 막혔다.
  // 청구 내용의 수익자 관계가 본인이면 피보험자와 같은 사람으로 찍는다
  it('수익자 행이 없고 관계가 본인이면 피보험자의 이름·주민번호·서명을 쓴다', () => {
    const png = new Uint8Array([1]);
    const map = [
      { source: 'party.beneficiary.name', kind: 'text', page: 1, x: 1, y: 1 },
      { source: 'party.beneficiary.rrn', kind: 'text', page: 1, x: 2, y: 1 },
      { source: 'party.beneficiary.signature', kind: 'signature', page: 1, x: 3, y: 1, w: 40 },
    ];
    const base = {
      template: life,
      insuredName: '김우천',
      parties: [],
      signatures: { insured: png },
      identities: { insured: { rrn: '9001011234567', birthDate: null } },
      fieldMap: map,
    };
    const self = buildBaseOverlay({ ...base, values: { beneficiary_relation: 'self' } });
    expect(self.missing).toEqual([]);
    expect(self.fields.map((f) => (f.kind === 'text' ? f.text : f.kind))).toEqual(['김우천', '900101-1234567', 'image']);
    // 관계가 본인이 아니면 다른 사람이다: 피보험자 값을 대신 쓰지 않고 막는다
    const spouse = buildBaseOverlay({ ...base, values: { beneficiary_relation: 'spouse' } });
    expect(spouse.missing).toEqual(['party.beneficiary.rrn','party.beneficiary.signature']);
    expect(spouse.fields.some((f) => f.kind === 'text' && f.text === '900101-1234567')).toBe(false);
  });

  it('계좌: 직접 기재면 은행·계좌번호·예금주를 찍고, 기존 등록 계좌면 비워 둔다', () => {
    const map = [
      { source: 'party.beneficiary.bank_name', kind: 'text', page: 1, x: 1, y: 1 },
      { source: 'party.beneficiary.account_number', kind: 'text', page: 1, x: 2, y: 1 },
      { source: 'party.beneficiary.account_holder', kind: 'text', page: 1, x: 3, y: 1 },
    ];
    const base = { template: dental, insuredName: '홍', parties: [], signatures: {}, fieldMap: map };
    const direct = buildBaseOverlay({
      ...base,
      values: { payout_account_mode: 'direct', payout_bank: '국민은행', payout_account_number: '123-45-678', payout_account_holder: '홍길동' },
    });
    expect(direct.fields.map((f) => (f.kind === 'text' ? f.text : ''))).toEqual(['국민은행', '123-45-678', '홍길동']);
    expect(direct.missing).toEqual([]);
    const registered = buildBaseOverlay({ ...base, values: { payout_account_mode: 'registered', payout_bank: '남은값' } });
    expect(registered.fields).toEqual([]);
    expect(registered.missing).toEqual([]);
  });

  it('표 칸 map: 대분류를 양식 번호로, 번호가 없으면 fallbackKey(세부 치료종류)', () => {
    const r = buildBaseOverlay({
      template: dental,
      insuredName: '홍',
      parties: [],
      signatures: {},
      values: { treatments: [{ category: 'crown' }, { category: 'direct_filling', detail: '레진' }] },
      fieldMap: [
        {
          source: 'field.treatments',
          kind: 'table',
          page: 1,
          rows: [100, 90],
          columns: [{ key: 'category', x: 10, map: { crown: '5' }, fallbackKey: 'detail' }],
        },
      ],
    });
    expect(r.fields.map((f) => (f.kind === 'text' ? f.text : ''))).toEqual(['5', '레진']);
  });

  it('같은 사람(sameAsRole) 역할의 서명 칸에도 그 사람 서명, 사고일은 템플릿 값이 없으면 청구의 사고일', () => {
    const png = new Uint8Array([1, 2, 3]);
    const r = buildBaseOverlay({
      template: life,
      values: {},
      insuredName: '홍길동',
      parties: [party({ name: '홍길동' }), party({ role: 'beneficiary', sameAsRole: 'insured' })],
      signatures: { insured: png },
      accidentDate: '2026-11-20',
      fieldMap: [
        { source: 'party.beneficiary.signature', kind: 'signature', page: 1, x: 1, y: 2, w: 50 },
        { source: 'party.contractor.signature', kind: 'signature', page: 1, x: 3, y: 2, w: 50 },
        { source: 'field.accident_date.month', kind: 'text', page: 1, x: 5, y: 2 },
      ],
    });
    expect(r.fields).toEqual([
      { kind: 'image', page: 0, x: 1, y: 2, width: 50, height: 20, png },
      expect.objectContaining({ kind: 'text', x: 5, text: '11' }),
    ]);
    const own = buildBaseOverlay({
      template: life,
      values: { accident_date: '2026-10-05' },
      insuredName: '홍',
      parties: [],
      signatures: {},
      accidentDate: '2026-11-20',
      fieldMap: [{ source: 'field.accident_date.month', kind: 'text', page: 1, x: 5, y: 2 }],
    });
    expect(own.fields.map((f) => (f.kind === 'text' ? f.text : ''))).toEqual(['10']);
  });

  it('사고 유형 체크칸(claim.accident_type)은 청구의 사고 유형과 같은 값 칸만, 유형이 없으면 아무것도', () => {
    const map = ['disease', 'injury', 'traffic'].map((value, i) => ({
      source: 'claim.accident_type',
      kind: 'check',
      page: 1,
      x: 10 * (i + 1),
      y: 5,
      value,
    }));
    const base = { template: life, values: {}, insuredName: '홍', parties: [], signatures: {}, fieldMap: map };
    const xs = (accidentType: string | null) =>
      buildBaseOverlay({ ...base, accidentType }).fields.map((f) => (f.kind === 'check' ? f.x : null));
    expect(xs('injury')).toEqual([20]);
    expect(xs('traffic')).toEqual([30]);
    expect(xs(null)).toEqual([]);
  });

  it('lines: 폭(w)이 있는 글자 칸은 그 줄 수까지 줄바꿈(maxLines), 없으면 한 줄', () => {
    const r = buildBaseOverlay({
      template: dental,
      insuredName: '홍',
      parties: [],
      signatures: {},
      values: { patient_chart_no: '2026-0012345' },
      fieldMap: [
        { source: 'field.patient_chart_no', kind: 'text', page: 1, x: 1, y: 1, w: 30, lines: 2 },
        { source: 'field.patient_chart_no', kind: 'text', page: 1, x: 2, y: 1, w: 30 },
      ],
    });
    expect(r.fields.map((f) => (f.kind === 'text' ? f.maxLines : null))).toEqual([2, undefined]);
  });

  it('표 digits 칸: 줄마다 치아번호·날짜를 상자에 한 자리씩', () => {
    const r = buildBaseOverlay({
      template: dental,
      insuredName: '홍',
      parties: [],
      signatures: {},
      values: { treatments: [{ category: 'crown', tooth_no: '16', end_date: '2026-11-20' }] },
      fieldMap: [
        {
          source: 'field.treatments',
          kind: 'table',
          page: 1,
          rows: [100],
          columns: [
            { key: 'tooth_no', x: 10, w: 20, kind: 'digits', cells: 2 },
            { key: 'end_date.month', x: 50, w: 20, kind: 'digits', cells: 2 },
            { key: 'tooth_no', x: 90, w: 20, lines: 2 },
          ],
        },
      ],
    });
    expect(r.fields.map((f) => (f.kind === 'text' ? `${f.x}:${f.text}` : ''))).toEqual([
      '10:1',
      '20:6',
      '50:1',
      '60:1',
      '90:16',
    ]);
    expect(r.fields.map((f) => (f.kind === 'text' ? f.maxLines : null))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      2,
    ]);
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
expect(r.droppedRows).toEqual([{key:'treatments',index:3,label:'치료 내역 4번째 행',reason:'full'}]);
  });

  it('날짜 칸: 뒤 두 자리(yy)·시(hour)·작성일(claim.written_date, 없으면 오늘)', () => {
    const life = TEMPLATES.find((t) => t.id === 'life/v2')!.template;
    const item = (source: string, x: number) => ({ source, kind: 'text', page: 1, x, y: 100 });
    const r = buildBaseOverlay({
      fieldMap: [
        item('field.accident_date.yy', 10),
        item('field.accident_time.hour', 20),
        item('claim.written_date.year', 30),
        item('claim.written_date.day', 40),
      ],
      template: life,
      values: { accident_date: '2026-03-05', accident_time: '09:40' },
      parties: [],
      insuredName: '김',
      signatures: {},
      writtenDate: '2026-11-28',
    });
    expect(r.fields.map((f) => (f.kind === 'text' ? f.text : null))).toEqual(['26', '09', '2026', '28']);
    const t = buildBaseOverlay({ fieldMap: [item('claim.written_date', 1)], template: life, values: {}, parties: [], insuredName: '김', signatures: {} });
    expect(t.fields[0]).toMatchObject({ text: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it('나눠 찍는 전화 칸은 "-" 묶음 순서대로(10자리도), 칸보다 긴 계좌번호는 자르지 않고 글자로', () => {
    const phone = [
      { source: 'party.insured.phone', kind: 'digits', page: 1, x: 100, y: 1, w: 30, cells: 3 },
      { source: 'party.insured.phone', kind: 'digits', page: 1, x: 200, y: 1, w: 40, cells: 4, skip: 3 },
      { source: 'party.insured.phone', kind: 'digits', page: 1, x: 300, y: 1, w: 40, cells: 4, skip: 7 },
    ];
    const account = { source: 'party.beneficiary.account_number', kind: 'digits', page: 1, x: 10, y: 2, w: 140, cells: 14 };
    const run = (p: string, acct: string) =>
      buildBaseOverlay({
        fieldMap: [...phone, account],
        template: dental,
        values: { payout_account_mode: 'direct', payout_account_number: acct },
        parties: [party({ phone: p })],
        insuredName: '홍길동',
        signatures: {},
      });
    // x 묶음별로 이어 붙인 글자
    const groups = (r: ReturnType<typeof buildBaseOverlay>) =>
      [100, 200, 300].map((x0) =>
        r.fields
          .filter((f) => f.kind === 'text' && f.x >= x0 && f.x < x0 + 100 && f.y === 1)
          .map((f) => (f.kind === 'text' ? f.text : ''))
          .join(''),
      );
    expect(groups(run('01112345678', '1234'))).toEqual(['011', '1234', '5678']);
    expect(groups(run('0111234567', '1234'))).toEqual(['011', '123', '4567']);
    const long = run('01012345678', '123-456789-01234-56');
    expect(long.fields.filter((f) => f.kind === 'text' && f.y === 2)).toEqual([
      expect.objectContaining({ text: '123-456789-01234-56', x: 10, maxWidth: 140 }),
    ]);
    const fits = run('01012345678', '123456-78-901234');
    expect(fits.fields.filter((f) => f.kind === 'text' && f.y === 2)).toHaveLength(14);
  });
});

it('표가 없는 치료 행은 출력되지 않았다면 누락 안내에 포함된다', () => {
  const template = dental;
  const row = { category: 'tmj', tooth_no: '16', detail: '가상치료', end_date: '2026-11-20' };
  const base = { first_visit_date: '2026-11-01', onset_cause: 'injury' };
  const model = buildRenderModel(template, { ...base, treatments: [row] });
  expect(model.issues).toEqual([]);
  const make = (treatments: (typeof row)[]) =>
    buildBaseOverlay({
      template,
      values: { ...base, treatments },
      parties: [],
      insuredName: '가상고객',
      fieldMap: samsung.fieldMap,
      signatures: {},
      writtenDate: '2026-11-21',
      identities: { insured: { rrn: '0'.repeat(13), birthDate: '1990-01-01' } },
    });
  const empty = make([]);
  const ok = make([{ ...row, category: 'crown' }]);
  const check = make([row]);
  expect(ok.fields.length).toBeGreaterThan(empty.fields.length);
  expect(ok.droppedRows).toEqual([]);
  expect(check.droppedRows).toEqual([{ key: 'treatments', index: 0, label: '치료 내역 1번째 행', reason: 'no_table' }]);
  const none = buildBaseOverlay({
    template,
    values: { treatments: [row] },
    parties: [],
    insuredName: '가상고객',
    fieldMap: [],
    signatures: {},
  });
  expect(none.droppedRows).toEqual(check.droppedRows);
});

it('삼성생명 배치의 별도 수익자 서명 세 칸에는 피보험자 서명이 들어가지 않는다', () => {
  const input = {
    template: life,
    fieldMap: samsungLife.fieldMap,
    values: { beneficiary_relation: 'spouse' },
    parties: [
      party({}),
      party({ role: 'beneficiary', name: '가상수익자' }),
      party({ role: 'claimant', sameAsRole: 'insured' }),
    ],
    insuredName: '가상피보험',
  };
  const insured = new Uint8Array([1]);
  const beneficiary = new Uint8Array([2]);
  const incomplete = buildBaseOverlay({ ...input, signatures: { insured } });
  expect(incomplete.fields.filter((f) => f.kind === 'image')).toHaveLength(2);
  expect(incomplete.missing.filter((m) => m.endsWith('.signature'))).toEqual(['party.beneficiary.signature']);
  const complete = buildBaseOverlay({ ...input, signatures: { insured, beneficiary } });
  expect(complete.fields.filter((f) => f.kind === 'image' && f.png === beneficiary)).toHaveLength(3);
  expect(complete.missing.filter((m) => m.endsWith('.signature'))).toEqual([]);
});

describe('친권자 칸이 한쪽만 있는 원본 양식', () => {
  const nonLife = TEMPLATES.find((t) => t.id === 'non_life/v1')!.template;
  const minorValues = { accident_detail_mode: 'attached', guardian_mode: 'single', guardian_single_relation: 'mother' };
  const png = (n: number) => new Uint8Array([137, 80, 78, 71, n]);
  const parties = [
    party({ name: '가상아동' }),
    party({ role: 'contractor', sameAsRole: 'insured' }),
    party({ role: 'beneficiary', sameAsRole: 'insured' }),
    party({ role: 'guardian_mother', name: '가상모' }),
  ];
  const base = {
    template: nonLife,
    values: minorValues,
    accidentType: 'disease',
    insuredName: '가상아동',
    parties,
    signatures: { insured: png(1), guardian_mother: png(2) },
  };

  it('부 칸만 있으면 단독 친권자(모)의 이름·서명을 그 칸에 찍는다', () => {
    const r = buildBaseOverlay({
      ...base,
      fieldMap: [
        { source: 'party.insured.signature', kind: 'signature', page: 1, x: 10, y: 10 },
        { source: 'party.guardian_father.name', kind: 'text', page: 1, x: 20, y: 10 },
        { source: 'party.guardian_father.signature', kind: 'signature', page: 1, x: 30, y: 10 },
      ],
    });
    expect(r.fields.find((f) => f.x === 20 && f.kind === 'text')).toMatchObject({ text: '가상모' });
    expect(r.fields.find((f) => f.x === 30 && f.kind === 'image')).toMatchObject({ png: png(2) });
    expect(r.missing.filter((m) => m.endsWith('.signature'))).toEqual([]);
  });

  it('친권자 서명을 찍을 칸이 없으면 빠진 서명으로 알린다(문서 준비를 막는다)', () => {
    const r = buildBaseOverlay({
      ...base,
      fieldMap: [{ source: 'party.insured.signature', kind: 'signature', page: 1, x: 10, y: 10 }],
    });
    expect(r.missing).toContain('party.guardian_mother.signature');
  });
});
