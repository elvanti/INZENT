import { describe, expect, it } from 'vitest';
import dentalV1 from '../../../data/claim-templates/dental/v1.json' with { type: 'json' };
import liabilityV1 from '../../../data/claim-templates/liability/v1.json' with { type: 'json' };
import liabilityV0 from '../../../data/claim-templates/liability/v0.json' with { type: 'json' };
import lifeV1 from '../../../data/claim-templates/life/v1.json' with { type: 'json' };
import lifeV2 from '../../../data/claim-templates/life/v2.json' with { type: 'json' };
import nonLifeV1 from '../../../data/claim-templates/non_life/v1.json' with { type: 'json' };
import petV1 from '../../../data/claim-templates/pet/v1.json' with { type: 'json' };
import petV2 from '../../../data/claim-templates/pet/v2.json' with { type: 'json' };
import {
  INSURANCE_LINES,
  buildRenderModel,
  evaluate,
  issueMessage,
  parseTemplate,
  rowsText,
  resolveParties,
  resolveScope,
  splitBySensitivity,
  validateValues,
  type ClaimTemplate,
  type Condition,
  type TemplateInput,
  type ValueIssueCode,
} from '../src/templates/index.js';

// data/claim-templates/<line>/v<N>.json. 새 템플릿 파일을 추가하면 여기에도 등록한다.
const FILES: Record<string, unknown> = {
  'dental/v1.json': dentalV1,
  'liability/v0.json': liabilityV0,
  'liability/v1.json': liabilityV1,
  'life/v1.json': lifeV1,
  'life/v2.json': lifeV2,
  'non_life/v1.json': nonLifeV1,
  'pet/v1.json': petV1,
  'pet/v2.json': petV2,
};

function load(rel: string): ClaimTemplate {
  const r = parseTemplate(FILES[rel]);
  if (!r.ok) throw new Error(r.issues.join('\n'));
  return r.template;
}

describe('data/claim-templates', () => {
  it.each(Object.keys(FILES))('%s: 유효하고 경로와 line·version 일치', (rel) => {
    const m = /^([a-z_]+)\/v(\d+)\.json$/.exec(rel);
    expect(m).not.toBeNull();
    const t = load(rel);
    expect(t.line).toBe(m![1]);
    expect(t.version).toBe(Number(m![2]));
  });
});

const base = (): TemplateInput => ({
  schemaVersion: 1,
  line: 'non_life',
  version: 1,
  status: 'draft',
  title: 't',
  sections: [{ key: 's', label: 'S' }],
  fields: [],
  parties: [{ role: 'insured', label: '피보험자', required: true }],
  attachments: { maxPages: 50 },
});

describe('evaluate', () => {
  const scope = { a: 'x', n: 3, b: true, list: ['p', 'q'], empty: '' };
  it.each<[Condition, boolean]>([
    [{ field: 'a', eq: 'x' }, true],
    [{ field: 'a', ne: 'x' }, false],
    [{ field: 'n', in: [1, 2, 3] }, true],
    [{ field: 'empty', filled: false }, true],
    [{ field: 'missing', filled: true }, false],
    [{ field: 'list', has: 'q' }, true],
    [{ field: 'a', has: 'x' }, false],
    [{ all: [{ field: 'b', eq: true }, { field: 'a', eq: 'x' }] }, true],
    [{ any: [{ field: 'b', eq: false }, { field: 'a', eq: 'y' }] }, false],
    [{ not: { field: 'b', eq: true } }, false],
  ])('%j → %s', (cond, expected) => {
    expect(evaluate(cond, scope)).toBe(expected);
  });
});

describe('parseTemplate 의미 검사', () => {
  it('정상 최소 템플릿 통과', () => {
    expect(parseTemplate(base()).ok).toBe(true);
  });

  it('알 수 없는 최상위 키 거부(strict)', () => {
    const r = parseTemplate({ ...base(), extra: 1 });
    expect(r.ok).toBe(false);
  });

  it.each<[string, (t: TemplateInput) => void, RegExp]>([
    ['중복 field key', (t) => {
      t.fields = [
        { key: 'a', type: 'text', label: 'A', section: 's' },
        { key: 'a', type: 'text', label: 'A2', section: 's' },
      ];
    }, /중복 key 'a'/],
    ['없는 section', (t) => {
      t.fields = [{ key: 'a', type: 'text', label: 'A', section: 'nope' }];
    }, /없는 section/],
    ['선택형에 options 누락', (t) => {
      t.fields = [{ key: 'a', type: 'radio', label: 'A', section: 's' }];
    }, /options 또는 codeGroup/],
    ['options 와 codeGroup 동시', (t) => {
      t.fields = [{ key: 'a', type: 'select', label: 'A', section: 's', codeGroup: 'g', options: [{ value: 'x', label: 'X' }] }];
    }, /options 또는 codeGroup/],
    ['rrn 비민감', (t) => {
      t.fields = [{ key: 'a', type: 'rrn', label: 'A', section: 's' }];
    }, /sensitive: true 필수/],
    ['조건식 알 수 없는 참조', (t) => {
      t.fields = [{ key: 'a', type: 'text', label: 'A', section: 's', visible_when: { field: 'ghost', eq: 1 } }];
    }, /알 수 없는 참조 'ghost'/],
    ['contextKeys 와 field 충돌', (t) => {
      t.contextKeys = ['a'];
      t.fields = [{ key: 'a', type: 'text', label: 'A', section: 's' }];
    }, /충돌/],
    ['insured 없음', (t) => {
      t.parties = [{ role: 'contractor', label: 'C' }];
    }, /'insured' 역할 필수/],
    ['same_as 없는 역할', (t) => {
      t.parties = [{ role: 'insured', label: 'I' }, { role: 'contractor', label: 'C', same_as: ['beneficiary'] }];
    }, /없는 역할 'beneficiary'/],
    ['published v0', (t) => {
      t.status = 'published';
      t.version = 0;
    }, /version >= 1/],
    ['maxLength 를 number 에', (t) => {
      t.fields = [{ key: 'a', type: 'number', label: 'A', section: 's', maxLength: 3 }];
    }, /maxLength/],
    ['insured 가 필수가 아님', (t) => {
      t.parties = [{ role: 'insured', label: 'I', required_when: { field: 'a', filled: true } }];
      t.fields = [{ key: 'a', type: 'text', label: 'A', section: 's' }];
    }, /parties\.insured: required: true 필수/],
    ['visible_when 순환 참조', (t) => {
      t.fields = [
        { key: 'a', type: 'text', label: 'A', section: 's', visible_when: { field: 'b', filled: true } },
        { key: 'b', type: 'text', label: 'B', section: 's', visible_when: { field: 'c', filled: true } },
        { key: 'c', type: 'text', label: 'C', section: 's', visible_when: { field: 'a', filled: true } },
      ];
    }, /순환 참조 \(a → b → c → a\)/],
  ])('%s', (_name, mutate, pattern) => {
    const t = base();
    mutate(t);
    const r = parseTemplate(t);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.join('\n')).toMatch(pattern);
  });

  it('화면 표시용 속성(placeholder·helpText·섹션 설명·권장 서류)을 받는다', () => {
    const raw = base();
    raw.sections = [{ key: 's', label: 'S', description: '설명' }];
    raw.fields = [{ key: 'a', type: 'text', label: 'A', section: 's', placeholder: '예: 가나다', helpText: '도움말' }];
    raw.attachments = { maxPages: 10, recommendedDocs: ['진료비 영수증'] };
    const r = parseTemplate(raw);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.template.attachments.recommendedDocs).toEqual(['진료비 영수증']);

    const plain = parseTemplate(base());
    if (plain.ok) expect(plain.template.attachments.recommendedDocs).toEqual([]);
  });
});

describe('parseTemplate 허용 업권', () => {
  const travel = () => ({ ...base(), line: 'travel' });

  it('기본은 DB enum(INSURANCE_LINES)만 허용', () => {
    const r = parseTemplate(travel());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.join('\n')).toMatch(/허용되지 않은 업권 'travel'/);
  });

  it('lines 로 허용 목록을 넓히거나 any 로 열 수 있다', () => {
    expect(parseTemplate(travel(), { lines: [...INSURANCE_LINES, 'travel'] }).ok).toBe(true);
    expect(parseTemplate(travel(), { lines: ['pet'] }).ok).toBe(false);
    expect(parseTemplate(travel(), { lines: 'any' }).ok).toBe(true);
  });

  it('any 여도 key 형식이 아니면 거부', () => {
    expect(parseTemplate({ ...base(), line: 'Dental Line' }, { lines: 'any' }).ok).toBe(false);
  });
});

describe('숨겨진 필드의 남은 값은 다른 조건에 영향을 주지 않는다', () => {
  // mode=detail → reason 표시, reason 입력 → note 표시(연쇄). 선언 순서를 일부러 뒤집어 의존 순서로 푸는지 본다.
  const raw = base();
  raw.fields = [
    { key: 'note', type: 'text', label: '메모', section: 's', visible_when: { field: 'reason', filled: true }, required_when: { field: 'reason', filled: true } },
    { key: 'reason', type: 'text', label: '사유', section: 's', visible_when: { field: 'mode', eq: 'detail' } },
    { key: 'mode', type: 'radio', label: '방식', section: 's', required: true, options: [{ value: 'simple', label: '간단' }, { value: 'detail', label: '상세' }] },
  ];
  raw.parties = [
    { role: 'insured', label: '피보험자', required: true },
    { role: 'claimant', label: '청구인', required_when: { field: 'reason', filled: true } },
  ];
  const r = parseTemplate(raw);
  if (!r.ok) throw new Error(r.issues.join('\n'));
  const t = r.template;
  const stale = { mode: 'simple', reason: '예전에 쓴 사유', note: '예전 메모' };

  it('연쇄로 숨겨지고 값이 정리된다', () => {
    expect([...resolveScope(t, stale).visible]).toEqual(['mode']);
    const v = validateValues(t, stale);
    expect(v.ok).toBe(true);
    expect(v.values).toEqual({ mode: 'simple' });
  });

  it('당사자 조건만 읽는 키의 빈 값도 남기고, 단일 값 필드의 빈 배열은 거부한다', () => {
    // note 의 조건을 떼면 reason 은 당사자(청구인) required_when 만 읽는다
    const onlyParty = { ...t, fields: t.fields.map((f) => (f.key === 'note' ? { ...f, visible_when: undefined, required_when: undefined } : f)) };
    expect(validateValues(onlyParty, { mode: 'detail', reason: '' }).values).toEqual({ mode: 'detail', reason: '' });
    expect(validateValues(t, { mode: 'detail', reason: [] }).issues).toEqual([{ key: 'reason', code: 'invalid_type' }]);
  });

  it('다시 보이면 필수 검사가 살아난다', () => {
    expect(validateValues(t, { mode: 'detail', reason: '사유' }).issues).toEqual([{ key: 'note', code: 'required' }]);
  });

  it('당사자 조건도 숨겨진 값은 무시한다', () => {
    const claimant = (values: Record<string, unknown>) => resolveParties(t, values).find((p) => p.role === 'claimant');
    expect(claimant(stale)?.required).toBe(false);
    expect(claimant({ mode: 'detail', reason: '사유' })?.required).toBe(true);
  });
});

describe('issueMessage', () => {
  type Row = [ValueIssueCode, NonNullable<Parameters<typeof issueMessage>[1]>, string];
  it.each<Row>([
    ['required', { label: '사고일', type: 'date' }, "'사고일' 항목은 필수 입력입니다."],
    ['invalid_format', { label: '사고일', type: 'date' }, "'사고일' 항목은 실제 날짜(YYYY-MM-DD)여야 합니다."],
    ['invalid_format', { label: '연락처', type: 'phone' }, "'연락처' 항목은 전화번호 형식이어야 합니다(예: 010-1234-5678)."],
    ['too_long', { label: '사유', type: 'text', maxLength: 50 }, "'사유' 항목은 50자 이하로 입력해 주세요."],
    ['out_of_range', { label: '금액', type: 'number', min: 0 }, "'금액' 항목은 0 이상 값만 입력할 수 있습니다."],
    ['out_of_range', { label: '금액', type: 'number', min: 0, max: 9 }, "'금액' 항목은 0 이상 9 이하 값만 입력할 수 있습니다."],
  ])('%s %j', (code, field, expected) => {
    expect(issueMessage({ key: 'k', code }, field)).toBe(expected);
  });

  it('템플릿에 없는 key', () => {
    expect(issueMessage({ key: 'ghost', code: 'unknown_field' })).toBe('템플릿에 없는 항목입니다: ghost');
  });
});

describe('buildRenderModel', () => {
  const raw = base();
  raw.sections = [
    { key: 'reason', label: '청구사유', description: '사유를 적습니다.' },
    { key: 'payout', label: '지급계좌' },
    { key: 'empty', label: '보이는 항목이 없는 섹션' },
  ];
  raw.fields = [
    { key: 'detail', type: 'textarea', label: '사유', section: 'reason', sensitive: true, required: true, maxLength: 5 },
    { key: 'old_name', type: 'text', label: '옛 항목', section: 'reason', deprecated: true },
    { key: 'method', type: 'radio', label: '계좌', section: 'payout', required: true, options: [{ value: 'saved', label: '등록 계좌' }, { value: 'manual', label: '직접 입력' }] },
    { key: 'bank', type: 'select', label: '은행', section: 'payout', codeGroup: 'bank', visible_when: { field: 'method', eq: 'manual' }, required_when: { field: 'method', eq: 'manual' } },
    { key: 'hidden', type: 'text', label: '숨김', section: 'empty', visible_when: { field: 'method', eq: 'never' } },
  ];
  raw.parties = [
    { role: 'insured', label: '피보험자', required: true, signature: true },
    { role: 'beneficiary', label: '수익자', required: true, signature: true, same_as: ['insured'] },
    { role: 'guardian_father', label: '친권자(부)', signature: true, required_when: { field: 'minor', eq: true } },
  ];
  raw.contextKeys = ['minor'];
  raw.attachments = { maxPages: 30, recommendedDocs: ['영수증'] };
  const parsed = parseTemplate(raw);
  if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
  const t = parsed.template;
  const codeOptions = { bank: [{ value: '004', label: 'KB국민은행' }] };

  it('보이는 필드만, deprecated·빈 섹션은 제외', () => {
    const m = buildRenderModel(t, { method: 'saved', old_name: '남은 값' }, { codeOptions });
    expect(m.sections.map((s) => [s.key, s.fields.map((f) => f.field.key)])).toEqual([
      ['reason', ['detail']],
      ['payout', ['method']],
    ]);
    expect(m.sections[0]).toMatchObject({ description: '사유를 적습니다.', requiredCount: 1, filledRequiredCount: 0 });
    expect(m.attachments).toEqual({ maxPages: 30, recommendedDocs: ['영수증'] });
  });

  it('선택지는 options 또는 codeOptions 에서, 코드 목록은 검증에도 쓴다', () => {
    const m = buildRenderModel(t, { detail: '감기', method: 'manual', bank: '999' }, { codeOptions });
    const bank = m.sections[1]?.fields.find((f) => f.field.key === 'bank');
    expect(bank?.options).toEqual(codeOptions.bank);
    expect(bank?.required).toBe(true);
    expect(bank?.issues).toEqual([{ key: 'bank', code: 'invalid_option', message: "'은행' 항목에 선택할 수 없는 값이 있습니다." }]);
    expect(m.ok).toBe(false);
  });

  it('검증에 걸린 입력도 입력란에는 그대로 돌려준다', () => {
    const m = buildRenderModel(t, { detail: '여섯글자넘김', method: 'saved' }, { codeOptions });
    const detail = m.sections[0]?.fields[0];
    expect(detail?.value).toBe('여섯글자넘김');
    expect(detail?.issues[0]?.code).toBe('too_long');
    expect(m.values).toEqual({ method: 'saved' });
  });

  it('통과하면 평문·민감 분리와 서명 대상을 준다', () => {
    const m = buildRenderModel(t, { detail: '감기', method: 'saved' }, { codeOptions, context: { minor: true } });
    expect(m.ok).toBe(true);
    expect(m.plain).toEqual({ method: 'saved' });
    expect(m.sensitive).toEqual({ detail: '감기' });
    expect(m.signatureParties.map((p) => p.role)).toEqual(['insured', 'beneficiary', 'guardian_father']);
    expect(buildRenderModel(t, {}, {}).signatureParties.map((p) => p.label)).toEqual(['피보험자', '수익자']);
  });
});

describe('validateValues: 손해 상세', () => {
  const t = load('non_life/v1.json');

  it('필수 누락', () => {
    const r = validateValues(t, {});
    expect(r.issues).toEqual([{ key: 'accident_detail_mode', code: 'required' }]);
  });

  it('직접입력 선택 시 장소·원인 필수', () => {
    const r = validateValues(t, { accident_detail_mode: 'direct', accident_place: '집' });
    expect(r.issues).toEqual([{ key: 'accident_cause', code: 'required' }]);
  });

  it('숨겨진 필드 값은 제거', () => {
    const r = validateValues(t, { accident_detail_mode: 'attached', accident_place: '집' });
    expect(r.ok).toBe(true);
    expect(r.values).toEqual({ accident_detail_mode: 'attached' });
  });

  it('교통사고 컨텍스트에서 자동차보험 필드 노출·필수', () => {
    const ctx = { context: { accident_type: 'traffic' } };
    expect(validateValues(t, { accident_detail_mode: 'attached' }, ctx).issues).toEqual([
      { key: 'auto_insurance_processed', code: 'required' },
    ]);
    const r = validateValues(
      t,
      { accident_detail_mode: 'attached', auto_insurance_processed: true, manager_company: 'A손보', manager_contact: '010-1234-5678' },
      ctx,
    );
    expect(r.ok).toBe(true);
  });

  it('형식·길이·옵션·미지 필드 오류', () => {
    const r = validateValues(
      t,
      { accident_detail_mode: 'direct', accident_place: 'x'.repeat(51), accident_cause: 1, ghost: 1 },
      {},
    );
    expect(r.issues).toEqual(
      expect.arrayContaining([
        { key: 'ghost', code: 'unknown_field' },
        { key: 'accident_place', code: 'too_long' },
        { key: 'accident_cause', code: 'invalid_type' },
      ]),
    );
    expect(validateValues(t, { accident_detail_mode: 'phone' }).issues).toEqual([
      { key: 'accident_detail_mode', code: 'invalid_option' },
    ]);
  });

  it('잘못된 연락처', () => {
    const r = validateValues(
      t,
      { accident_detail_mode: 'attached', auto_insurance_processed: true, manager_company: 'A', manager_contact: '12345' },
      { context: { accident_type: 'traffic' } },
    );
    expect(r.issues).toEqual([{ key: 'manager_contact', code: 'invalid_format' }]);
  });

  it('친권자: 미성년 + 단독(모) → 모만 필수', () => {
    const parties = resolveParties(
      t,
      { guardian_mode: 'single', guardian_single_relation: 'mother' },
      { insured_is_minor: true },
    );
    const req = Object.fromEntries(parties.map((p) => [p.role, p.required]));
    expect(req).toMatchObject({ insured: true, guardian_father: false, guardian_mother: true });
  });

  it('친권자: 미성년 + 공동 → 부모 모두 필수, 성인 → 둘 다 불필요', () => {
    const joint = resolveParties(t, { guardian_mode: 'joint' }, { insured_is_minor: true });
    expect(joint.filter((p) => p.role.startsWith('guardian')).every((p) => p.required)).toBe(true);
    const adult = resolveParties(t, {}, { insured_is_minor: false });
    expect(adult.filter((p) => p.role.startsWith('guardian')).some((p) => p.required)).toBe(false);
  });
});

describe('펫: multi_select·민감 분리', () => {
  const t = load('pet/v1.json');
  const ok = { claim_type: 'new', pet_name: '초코', pet_accident_type: 'disease', claim_collateral: ['medical_expense'] };

  it('직접입력 선택 시 기타 담보 필수', () => {
    expect(validateValues(t, ok).ok).toBe(true);
    expect(validateValues(t, { ...ok, claim_collateral: ['other'] }).issues).toEqual([
      { key: 'claim_collateral_other', code: 'required' },
    ]);
  });

  it('multi_select 중복·미허용 값 거부', () => {
    expect(validateValues(t, { ...ok, claim_collateral: ['surgery', 'surgery'] }).issues[0]?.code).toBe('invalid_option');
    expect(validateValues(t, { ...ok, claim_collateral: ['x'] }).issues[0]?.code).toBe('invalid_option');
  });

  it('날짜 형식', () => {
    expect(validateValues(t, { ...ok, treatment_date: '2026-02-30' }).issues).toEqual([
      { key: 'treatment_date', code: 'invalid_format' },
    ]);
  });

  it('진단명·진료내용은 sensitive 로 분리', () => {
    const { plain, sensitive } = splitBySensitivity(t, { ...ok, diagnosis: '피부염', treatment_detail: '약 처방' });
    expect(sensitive).toEqual({ diagnosis: '피부염', treatment_detail: '약 처방' });
    expect(plain).not.toHaveProperty('diagnosis');
    expect(plain).toMatchObject({ pet_name: '초코' });
  });
});

describe('codeGroup 주입 검증', () => {
  const raw = base();
  raw.fields = [{ key: 'job', type: 'select', label: '직업', section: 's', codeGroup: 'job_claim', required: true }];
  const r = parseTemplate(raw);
  if (!r.ok) throw new Error(r.issues.join());
  const t = r.template;

  it('코드 목록이 있으면 검사, 없으면 생략', () => {
    expect(validateValues(t, { job: 'zz' }, { codes: { job_claim: ['office'] } }).issues[0]?.code).toBe('invalid_option');
    expect(validateValues(t, { job: 'office' }, { codes: { job_claim: ['office'] } }).ok).toBe(true);
    expect(validateValues(t, { job: 'zz' }).ok).toBe(true);
  });
});

describe('신규 템플릿 골든 렌더(D-053 T3-2: liability/v1, life/v2, pet/v2)', () => {
  const sensKeys = (rel: string) =>
    load(rel)
      .fields.filter((f) => f.sensitive)
      .map((f) => f.key);

  it('민감 필드 목록 고정', () => {
    expect(sensKeys('liability/v1.json')).toEqual(['victim_id_no']);
    expect(sensKeys('life/v2.json')).toEqual(['disease_name', 'payout_account_number']);
    expect(sensKeys('pet/v2.json')).toEqual(['diagnosis', 'treatment_detail', 'diagnosis_code', 'treatment_note']);
  });

  it('liability/v1: 미성년 단독 친권(부) → 친권자(부)만 필수, 민감 분리', () => {
    const t = load('liability/v1.json');
    const values = {
      receipt_type: 'additional',
      additional_claim_no: 'A-1',
      guardian_mode: 'single',
      guardian_single_relation: 'father',
      accident_date: '2026-11-01',
      accident_place: '자택',
      accident_description: '누수',
      victim_id_no: '123-45-67890',
      payee_type: 'other',
      payee_other: '공업사',
      notice_methods: ['email'],
      notice_email: 'a@b.kr',
    };
    const m = buildRenderModel(t, values, { context: { insured_is_minor: true } });
    expect(m.ok).toBe(true);
    expect(m.parties.filter((p) => p.required).map((p) => p.role)).toEqual(['insured', 'guardian_father', 'contractor']);
    expect(m.sensitive).toEqual({ victim_id_no: '123-45-67890' });
    expect(m.plain).not.toHaveProperty('victim_id_no');
    expect(buildRenderModel(t, {}, { context: { insured_is_minor: false } }).sections.flatMap((s) => s.fields).filter((f) => f.required).map((f) => f.field.key)).toEqual(['receipt_type', 'accident_date', 'accident_place', 'accident_description', 'payee_type']);
  });

  it('life/v2: 청구사유 기타·실손 타사 분기, 건강정보 분리', () => {
    const t = load('life/v2.json');
    const ctx = { context: { accident_type: 'injury', insured_is_minor: false } };
    const bad = buildRenderModel(t, { claim_reasons: ['other'], accident_detail_mode: 'attached' }, ctx);
    expect(bad.ok).toBe(false);
    expect(bad.sections.flatMap((s) => s.fields).flatMap((f) => f.issues).map((i) => i.key)).toContain('claim_reason_other');
    const values = {
      claim_reasons: ['medical_expense', 'other'],
      claim_reason_other: '치료',
      beneficiary_relation: 'self',
      disease_name: '골절',
      accident_detail_mode: 'direct',
      accident_place: '도로',
      accident_cause: '낙상',
      injury_kind: 'fall',
      other_insurer_indemnity: true,
      other_insurer_name: 'A생명',
      other_insurer_count: 2,
      notice_methods: ['sms'],
    };
    const m = buildRenderModel(t, values, ctx);
    expect(m.ok).toBe(true);
    expect(m.sensitive).toEqual({ disease_name: '골절' });
    expect(m.plain).toMatchObject({ injury_kind: 'fall', other_insurer_count: 2 });
    // 질병이면 재해유형은 숨겨져 값이 버려진다
    const d = buildRenderModel(t, values, { context: { accident_type: 'disease', insured_is_minor: false } });
    expect(d.plain).not.toHaveProperty('injury_kind');
    expect(m.parties.map((p) => p.role)).toEqual(['insured', 'beneficiary', 'guardian_father', 'guardian_mother', 'claimant']);
  });

  it('pet/v2: 배상 담보 분기, 의료비 라벨, 건강정보 분리', () => {
    const t = load('pet/v2.json');
    const base = { claim_type: 'new', pet_name: '초코', claim_collateral: ['medical_expense'] };
    const liab = buildRenderModel(t, { ...base, pet_accident_type: 'liability', victim_name: '김피해', damage_detail: '물림' }, {});
    expect(liab.ok).toBe(true);
    expect(liab.plain).toMatchObject({ victim_name: '김피해' });
    const dis = buildRenderModel(
      t,
      { ...base, pet_accident_type: 'disease', victim_name: '남은값', diagnosis_code: 'RE011', treatment_cost: 50000, treatment_note: '2회차' },
      {},
    );
    expect(dis.ok).toBe(true);
    expect(dis.plain).not.toHaveProperty('victim_name');
    expect(dis.sensitive).toEqual({ diagnosis_code: 'RE011', treatment_note: '2회차' });
    const col = t.fields.find((f) => f.key === 'claim_collateral');
    expect(col && 'options' in col ? col.options?.map((o) => o.label).slice(0, 5) : []).toEqual(['의료비', '진단', '수술', '사망', '양육자금']);
  });
});

describe('rows(반복 행)', () => {
  const tpl = (over: Record<string, unknown> = {}) =>
    parseTemplate({
      ...base(),
      fields: [
        {
          key: 'tx',
          type: 'rows',
          label: '치료',
          section: 's',
          maxRows: 2,
          columns: [
            { key: 'kind', type: 'select', label: '종류', required: true, options: [{ value: 'crown', label: '크라운' }] },
            { key: 'tooth', type: 'text', label: '치아', maxLength: 3 },
            { key: 'day', type: 'date', label: '치료일' },
          ],
          ...over,
        },
      ],
    });
  it('칸 정의·최대 행 수가 필요하고, 민감 항목·다른 타입의 columns 는 거부', () => {
    expect(tpl().ok).toBe(true);
    expect(tpl({ maxRows: undefined }).ok).toBe(false);
    expect(tpl({ sensitive: true }).ok).toBe(false);
    expect(parseTemplate({ ...base(), fields: [{ key: 'a', type: 'text', label: 'A', section: 's', maxRows: 2 }] }).ok).toBe(false);
  });
  it('행마다 칸 타입·선택지·필수 칸·최대 행 수를 검사하고, 요약 글은 선택지 이름으로', () => {
    const t = (tpl() as { ok: true; template: ClaimTemplate }).template;
    const code = (v: unknown) => validateValues(t, { tx: v }).issues[0]?.code;
    const ok = [{ kind: 'crown', tooth: '16', day: '2026-11-01' }];
    expect(validateValues(t, { tx: ok }).ok).toBe(true);
    expect(code([{ kind: 'x' }])).toBe('invalid_option');
    expect(code([{ tooth: '16' }])).toBe('required');
    expect(code([{ kind: 'crown', nope: 1 }])).toBe('invalid_type');
    expect(code([{ kind: 'crown', day: '2026-13-01' }])).toBe('invalid_format');
    expect(code([{ kind: 'crown' }, { kind: 'crown' }, { kind: 'crown' }])).toBe('out_of_range');
    expect(rowsText(t.fields[0]!, ok)).toBe('1. 종류 크라운 · 치아 16 · 치료일 2026-11-01');
  });
});
