import { describe, expect, it } from 'vitest';
import liabilityV0 from '../../../data/claim-templates/liability/v0.json' with { type: 'json' };
import lifeV1 from '../../../data/claim-templates/life/v1.json' with { type: 'json' };
import nonLifeV1 from '../../../data/claim-templates/non_life/v1.json' with { type: 'json' };
import petV1 from '../../../data/claim-templates/pet/v1.json' with { type: 'json' };
import {
  evaluate,
  parseTemplate,
  resolveParties,
  splitBySensitivity,
  validateValues,
  type ClaimTemplate,
  type Condition,
  type TemplateInput,
} from '../src/templates/index.js';

// data/claim-templates/<line>/v<N>.json. 새 템플릿 파일을 추가하면 여기에도 등록한다.
const FILES: Record<string, unknown> = {
  'liability/v0.json': liabilityV0,
  'life/v1.json': lifeV1,
  'non_life/v1.json': nonLifeV1,
  'pet/v1.json': petV1,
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
  ])('%s', (_name, mutate, pattern) => {
    const t = base();
    mutate(t);
    const r = parseTemplate(t);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.join('\n')).toMatch(pattern);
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
