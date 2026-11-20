import { buildRenderModel, resolveParties, splitBySensitivity, validateValues } from '@bozone/shared';
import { describe, expect, it } from 'vitest';
import { CODE_OPTIONS } from '../src/data/codes';
import { DEFAULT_CUSTOMER } from '../src/data/customers';
import { BUILTIN_TEMPLATES, registerTemplate } from '../src/data/templates';
import { defaultValues, isDentalClaim } from '../src/domain/claim';
import sampleNewLine from '../src/features/studio/sample-new-line.json';

const TODAY = '2026-11-12';

function template(id: string) {
  const entry = BUILTIN_TEMPLATES.find((e) => e.id === id);
  if (!entry) throw new Error(`템플릿 없음: ${id}`);
  return entry.template;
}

describe('templates/ 폴더', () => {
  it('JSON 파일을 모두 읽어 정해진 순서로 등록한다', () => {
    expect(BUILTIN_TEMPLATES.map((e) => e.id)).toEqual([
      'non_life/v1',
      'dental/v1',
      'life/v1',
      'pet/v1',
      'liability/v0',
    ]);
  });

  it.each(BUILTIN_TEMPLATES.map((e) => [e.id, e.template] as const))(
    '%s: 기본값만으로는 없는 항목·잘못된 선택 오류가 나지 않는다',
    (_id, t) => {
      const model = buildRenderModel(t, defaultValues(t, DEFAULT_CUSTOMER, TODAY), { codeOptions: CODE_OPTIONS });
      const codes = model.issues.map((i) => i.code);
      expect(codes).not.toContain('unknown_field');
      expect(codes).not.toContain('invalid_option');
    },
  );
});

describe('통합청구(non_life)', () => {
  const t = template('non_life/v1');
  const base = {
    claim_category: 'disease',
    accident_date: '2026-04-10',
    accident_detail: '급성 위염 통원',
    payout_method: 'registered',
  };

  it('치아보험을 고르면 사고 위치는 숨겨지고 남은 값도 빠진다', () => {
    const values = { ...base, claim_category: 'dental', accident_location: '예전에 적은 위치' };
    const v = validateValues(t, values);
    expect(v.ok).toBe(true);
    expect(v.values).not.toHaveProperty('accident_location');
    expect(isDentalClaim(t, values)).toBe(true);
  });

  it('상해·교통사고는 사고 위치가 필수', () => {
    expect(validateValues(t, { ...base, claim_category: 'traffic' }).issues).toEqual([
      { key: 'accident_location', code: 'required' },
    ]);
  });

  it('계좌 직접 입력을 고르면 은행·계좌번호·예금주가 필수', () => {
    const v = validateValues(t, { ...base, payout_method: 'manual' }, { codes: { bank: ['004'] } });
    expect(v.issues.map((i) => i.key)).toEqual(['payout_bank', 'payout_account_no', 'payout_holder']);
  });

  it('성인은 친권자 항목이 없고, 미성년 단독 친권(부)이면 아버지만 서명 대상', () => {
    const adult = buildRenderModel(t, base, { context: { insured_is_minor: false } });
    expect(adult.sections.map((s) => s.key)).toEqual(['reason', 'payout']);
    expect(adult.signatureParties.map((p) => p.role)).toEqual(['insured', 'beneficiary']);

    const minor = { insured_is_minor: true };
    expect(validateValues(t, base, { context: minor }).issues).toEqual([{ key: 'guardian_mode', code: 'required' }]);
    const parties = resolveParties(t, { ...base, guardian_mode: 'single', guardian_single_relation: 'father' }, minor);
    expect(parties.filter((p) => p.required).map((p) => p.role)).toEqual(['insured', 'beneficiary', 'guardian_father']);
  });
});

describe('펫보험(pet)', () => {
  const t = template('pet/v1');
  const base = {
    pet_name: '보리',
    claim_category: 'injury',
    accident_date: '2026-04-05',
    accident_location: '반포한강공원',
    symptoms: ['joint'],
    accident_detail: '산책 중 발바닥 찰과상 처치',
    payout_method: 'registered',
  };

  it("주요 증상에 '기타'를 넣으면 기타 증상 입력이 필수", () => {
    expect(validateValues(t, { ...base, symptoms: ['skin', 'other'] }).issues).toEqual([
      { key: 'symptoms_other_detail', code: 'required' },
    ]);
  });

  it('진단명과 계좌번호는 민감 값으로 나뉜다', () => {
    const { plain, sensitive } = splitBySensitivity(t, { ...base, payout_account_no: '110-222-333333' });
    expect(Object.keys(sensitive).sort()).toEqual(['accident_detail', 'payout_account_no']);
    expect(plain).toMatchObject({ pet_name: '보리' });
    expect(plain).not.toHaveProperty('accident_detail');
  });

  it('렌더 모델: 섹션 2개, 서명 대상 2명', () => {
    const model = buildRenderModel(t, base, { codeOptions: CODE_OPTIONS });
    expect(model.ok).toBe(true);
    expect(model.sections.map((s) => s.key)).toEqual(['reason', 'payout']);
    expect(model.signatureParties.map((p) => p.label)).toEqual(['피보험자', '수익자']);
  });
});

describe('편집기 등록(registerTemplate)', () => {
  it('새 업권 예시를 코드 수정 없이 등록한다', () => {
    const result = registerTemplate(BUILTIN_TEMPLATES, sampleNewLine);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.id).toBe('dental_special/v1');
    expect(result.list).toHaveLength(BUILTIN_TEMPLATES.length + 1);
    expect(result.list.at(-1)?.builtin).toBe(false);
  });

  it('같은 line·version 초안은 덮어쓴다', () => {
    const edited = { ...template('pet/v1'), title: '고친 제목' };
    const result = registerTemplate(BUILTIN_TEMPLATES, edited);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.list).toHaveLength(BUILTIN_TEMPLATES.length);
    expect(result.list.find((e) => e.id === 'pet/v1')?.template.title).toBe('고친 제목');
  });

  it('잘못된 템플릿은 이유와 함께 거부한다', () => {
    const broken = { ...sampleNewLine, parties: [{ role: 'beneficiary', label: '수익자' }] };
    const result = registerTemplate(BUILTIN_TEMPLATES, broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join('\n')).toMatch(/'insured' 역할 필수/);
  });

  it('게시된 템플릿은 고칠 수 없다', () => {
    const published = registerTemplate(BUILTIN_TEMPLATES, { ...sampleNewLine, status: 'published' });
    if (!published.ok) throw new Error(published.issues.join('\n'));
    const again = registerTemplate(published.list, { ...sampleNewLine, status: 'published', title: '몰래 수정' });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.issues[0]).toMatch(/게시된 템플릿/);
  });
});
