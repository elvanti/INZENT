import { describe, expect, it } from 'vitest';
import { ageOnDate, deriveClaimPrefillContext } from '../src/claim-prefill/context.js';
import type { PartyRequirement } from '../src/templates/engine.js';
import {
  mergeClaimPartyPrefill,
  planClaimPartyPrefill,
  type ClaimPartyDraft,
  type PrefillCustomer,
} from '../src/claim-prefill/parties.js';
import { planClaimPartyPrefill as rootPlan } from '../src/index.js';

describe('ageOnDate (만 나이)', () => {
  it('생일 전날은 한 살 적고 당일에 늘어남', () => {
    expect(ageOnDate('2007-11-18', '2026-11-17')).toBe(18);
    expect(ageOnDate('2007-11-18', '2026-11-18')).toBe(19);
  });
  it('2월 29일생은 평년 3월 1일에 늘어남', () => {
    expect(ageOnDate('2008-02-29', '2027-02-28')).toBe(18);
    expect(ageOnDate('2008-02-29', '2027-03-01')).toBe(19);
    expect(ageOnDate('2008-02-29', '2028-02-29')).toBe(20);
  });
  it('읽을 수 없거나 미래 생일이면 null', () => {
    expect(ageOnDate('2007-13-01', '2026-11-18')).toBeNull();
    expect(ageOnDate('', '2026-11-18')).toBeNull();
    expect(ageOnDate('2030-01-01', '2026-11-18')).toBeNull();
  });
});

describe('deriveClaimPrefillContext', () => {
  it('사고일 기준 만 19세 미만이면 미성년', () => {
    expect(deriveClaimPrefillContext({ insuredBirthDate: '2007-11-18', accidentDate: '2026-11-17', now: '2026-11-18T10:00' })).toEqual({
      insured_is_minor: true,
    });
    expect(deriveClaimPrefillContext({ insuredBirthDate: '2007-11-18', accidentDate: '2026-11-18', now: '2026-11-18T10:00' })).toEqual({
      insured_is_minor: false,
    });
  });
  it('사고일이 없으면 now의 한국 날짜 기준', () => {
    // 2026-11-17T15:30Z = 한국 11-18 00:30
    expect(deriveClaimPrefillContext({ insuredBirthDate: '2007-11-18', accidentDate: null, now: '2026-11-17T15:30Z' })).toEqual({
      insured_is_minor: false,
    });
  });
  it('생년월일이 없거나 읽을 수 없으면 값을 만들지 않음, now 오류는 RangeError', () => {
    expect(deriveClaimPrefillContext({ insuredBirthDate: null, accidentDate: '2026-11-18', now: '2026-11-18T10:00' })).toEqual({});
    expect(deriveClaimPrefillContext({ insuredBirthDate: 'x', accidentDate: null, now: '2026-11-18T10:00' })).toEqual({});
    expect(() => deriveClaimPrefillContext({ insuredBirthDate: '2000-01-01', accidentDate: null, now: 'x' })).toThrow(RangeError);
  });
});

const cust = (id: string, over: Partial<PrefillCustomer> = {}): PrefillCustomer => ({
  id,
  tenantId: 'T1',
  deletedAt: null,
  name: `고객${id}`,
  phone: '010-1234-5678',
  birthDate: '1985-03-07',
  rrnFront6: '850307',
  rrnBack1: '1',
  hasRrnEnc: true,
  jobCode: 'office',
  jobText: null,
  workplaceName: '보존상사',
  homeAddress: '서울시 중구 세종대로 1',
  homeAddressDetail: '101호',
  ...over,
});
const party = (role: PartyRequirement['role'], over: Partial<PartyRequirement> = {}): PartyRequirement => ({
  role,
  label: role,
  required: true,
  signature: true,
  same_as: [],
  ...over,
});
const KID = cust('kid', { name: '김하늘', birthDate: '2015-05-05', rrnFront6: '150505', rrnBack1: '3' });
const DAD = cust('dad', { name: '김민준' });
const MOM = cust('mom', { name: '이서연', hasRrnEnc: false });
const REL = [
  { customerId: 'kid', relatedCustomerId: 'dad', relationCode: '부' },
  { customerId: 'kid', relatedCustomerId: 'mom', relationCode: '모' },
];
const PARTIES = [
  party('insured'),
  party('guardian_father'),
  party('guardian_mother'),
  party('contractor', { same_as: ['insured'] }),
  party('beneficiary', { same_as: ['insured'] }),
];
const plan = (over: Partial<Parameters<typeof planClaimPartyPrefill>[0]> = {}) =>
  planClaimPartyPrefill({ tenantId: 'T1', parties: PARTIES, insured: KID, customers: [KID, DAD, MOM], relations: REL, ...over });
const byRole = (ds: ClaimPartyDraft[], role: string) => ds.find((d) => d.role === role);

describe('planClaimPartyPrefill', () => {
  it('피보험자 값 채움: 전화 숫자만, 주소 합침, 암호문은 복사 대상 ID만, 머리값', () => {
    const r = plan();
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'insured')).toEqual({
      role: 'insured',
      sameAsRole: null,
      customerId: 'kid',
      name: '김하늘',
      rrnFront6: '150505',
      rrnBack1: '3',
      rrnEncFromCustomerId: 'kid',
      phone: '01012345678',
      jobCode: 'office',
      jobText: null,
      workplace: '보존상사',
      address: '서울시 중구 세종대로 1 101호',
      relationCode: '본인',
    });
    expect(r.header).toEqual({ insuredCustomerId: 'kid', insuredName: '김하늘' });
  });
  it('친권자는 관계 부·모로 찾고, 암호문이 없으면 복사 대상 없음', () => {
    const r = plan();
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'guardian_father')).toMatchObject({ customerId: 'dad', name: '김민준', relationCode: '부' });
    expect(byRole(r.drafts, 'guardian_mother')).toMatchObject({ customerId: 'mom', rrnEncFromCustomerId: null, relationCode: '모' });
  });
  it('계약자·수익자는 템플릿이 허용하면 기본 "피보험자와 동일"(값 없이 sameAsRole만)', () => {
    const r = plan();
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'contractor')).toMatchObject({ sameAsRole: 'insured', customerId: null, name: null });
  });
  it('same_as를 허용하지 않는 역할은 동일로 두지 않고 입력 필요 안내', () => {
    const r = plan({ parties: [party('insured'), party('claimant')] });
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'claimant')).toBeUndefined();
    expect(r.notices).toContainEqual(expect.objectContaining({ role: 'claimant', code: 'needs_input' }));
  });
  it('assign으로 다른 고객 지정, 피보험자 기준 관계 코드', () => {
    const r = plan({ assign: { contractor: 'dad' } });
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'contractor')).toMatchObject({ sameAsRole: null, customerId: 'dad', relationCode: '부' });
  });
  it('관계가 "부모" 하나뿐이면 부·모를 정할 수 없어 비우고 안내', () => {
    const r = plan({ relations: [{ customerId: 'kid', relatedCustomerId: 'dad', relationCode: '부모' }] });
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'guardian_father')).toBeUndefined();
    expect(r.notices).toContainEqual(expect.objectContaining({ role: 'guardian_father', code: 'ambiguous_guardian' }));
  });
  it('필수가 아니고 지정도 안 한 역할은 채우지 않음', () => {
    const r = plan({ parties: [party('insured'), party('guardian_father', { required: false })] });
    if (!r.ok) throw new Error(r.reason);
    expect(r.drafts.map((d) => d.role)).toEqual(['insured']);
  });
  it('삭제·다른 테넌트 고객은 쓰지 않음', () => {
    expect(plan({ insured: { ...KID, deletedAt: '2026-01-01T00:00' } })).toMatchObject({ ok: false, reason: 'bad_insured' });
    expect(plan({ insured: { ...KID, tenantId: 'T2' } })).toMatchObject({ ok: false, reason: 'bad_insured' });
    const r = plan({ customers: [KID, { ...DAD, tenantId: 'T2' }, MOM] });
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'guardian_father')).toBeUndefined();
    expect(r.notices).toContainEqual(expect.objectContaining({ role: 'guardian_father', code: 'not_found' }));
    const a = plan({ assign: { contractor: 'ghost' } });
    expect(a.ok && a.notices).toContainEqual(expect.objectContaining({ role: 'contractor', code: 'bad_customer' }));
  });
  it('루트 export', () => {
    expect(rootPlan({ tenantId: 'T1', parties: [party('insured')], insured: KID, customers: [KID], relations: [] }).ok).toBe(true);
  });
});

describe('mergeClaimPartyPrefill', () => {
  const pre = () => {
    const r = plan();
    if (!r.ok) throw new Error(r.reason);
    return r.drafts;
  };
  it('기존 행이 없으면 그대로, 빈 칸만 채우고 다른 값은 conflicts(덮어쓰지 않음)', () => {
    const existing: ClaimPartyDraft[] = [{ ...byRole(pre(), 'insured')!, phone: null, workplace: '다른회사', address: '' }];
    const m = mergeClaimPartyPrefill(existing, pre());
    const ins = byRole(m.drafts, 'insured')!;
    expect(ins.phone).toBe('01012345678');
    expect(ins.address).toBe('서울시 중구 세종대로 1 101호');
    expect(ins.workplace).toBe('다른회사');
    expect(m.filled).toEqual(expect.arrayContaining([{ role: 'insured', field: 'phone' }, { role: 'insured', field: 'address' }]));
    expect(m.conflicts).toEqual([{ role: 'insured', field: 'workplace', existing: '다른회사', fromCustomer: '보존상사' }]);
    expect(byRole(m.drafts, 'guardian_father')!.customerId).toBe('dad');
  });
  it('전화는 숫자만 비교(형식 차이는 충돌 아님)', () => {
    const existing: ClaimPartyDraft[] = [{ ...byRole(pre(), 'insured')!, phone: '010 1234 5678' }];
    expect(mergeClaimPartyPrefill(existing, pre()).conflicts).toEqual([]);
  });
  it('기존 행이 다른 고객이면 그 역할은 건드리지 않고 customerId 충돌', () => {
    const existing: ClaimPartyDraft[] = [{ ...byRole(pre(), 'guardian_mother')!, customerId: 'other', name: '박지수', phone: null }];
    const m = mergeClaimPartyPrefill(existing, pre());
    expect(byRole(m.drafts, 'guardian_mother')).toEqual(existing[0]);
    expect(m.conflicts).toContainEqual({ role: 'guardian_mother', field: 'customerId', existing: 'other', fromCustomer: 'mom' });
  });
  it('사용자가 정한 "동일" 여부는 유지', () => {
    const existing: ClaimPartyDraft[] = [{ ...byRole(pre(), 'contractor')!, sameAsRole: null, customerId: null, name: '직접입력' }];
    const m = mergeClaimPartyPrefill(existing, pre());
    expect(byRole(m.drafts, 'contractor')).toMatchObject({ sameAsRole: null, name: '직접입력' });
  });
});

describe('리뷰 반영', () => {
  const pre = () => {
    const r = plan({ assign: { contractor: 'dad' } });
    if (!r.ok) throw new Error(r.reason);
    return r.drafts;
  };
  it('사용자가 직접 입력한 사람 행(고객 없음)에는 아무것도 채우지 않고 충돌로 알림', () => {
    const existing: ClaimPartyDraft[] = [{ ...byRole(pre(), 'guardian_mother')!, customerId: null, name: '박지수', rrnFront6: null, rrnBack1: null, rrnEncFromCustomerId: null, phone: null, relationCode: null }];
    const m = mergeClaimPartyPrefill(existing, pre());
    expect(byRole(m.drafts, 'guardian_mother')).toEqual(existing[0]);
    expect(m.conflicts).toContainEqual(expect.objectContaining({ role: 'guardian_mother', field: 'customerId' }));
  });
  it('사용자가 "동일"로 둔 행에는 값을 채우지 않음', () => {
    const existing: ClaimPartyDraft[] = [{ ...byRole(pre(), 'contractor')!, sameAsRole: 'insured', customerId: null, name: null, rrnFront6: null, rrnBack1: null, rrnEncFromCustomerId: null, phone: null, jobCode: null, jobText: null, workplace: null, address: null, relationCode: null }];
    const m = mergeClaimPartyPrefill(existing, pre());
    expect(byRole(m.drafts, 'contractor')).toEqual(existing[0]);
  });
  it('완전히 빈 행은 자동 채움으로 바꿈(동일 기본값 포함)', () => {
    const r = plan();
    if (!r.ok) throw new Error(r.reason);
    const blank: ClaimPartyDraft = { ...byRole(r.drafts, 'contractor')!, sameAsRole: null };
    const m = mergeClaimPartyPrefill([blank], r.drafts);
    expect(byRole(m.drafts, 'contractor')!.sameAsRole).toBe('insured');
  });
  it('같은 관계 코드(부)가 둘이면 고르지 않고 ambiguous_guardian', () => {
    const r = plan({ customers: [KID, DAD, MOM, cust('step', { name: '정우성' })], relations: [...REL, { customerId: 'kid', relatedCustomerId: 'step', relationCode: '부' }] });
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'guardian_father')).toBeUndefined();
    expect(r.notices).toContainEqual(expect.objectContaining({ role: 'guardian_father', code: 'ambiguous_guardian' }));
  });
  it('"부모" 관계가 쓸 수 없는 고객을 가리키면 not_found', () => {
    const r = plan({ customers: [KID, { ...DAD, deletedAt: NOW_D }], relations: [{ customerId: 'kid', relatedCustomerId: 'dad', relationCode: '부모' }] });
    if (!r.ok) throw new Error(r.reason);
    expect(r.notices).toContainEqual(expect.objectContaining({ role: 'guardian_father', code: 'not_found' }));
  });
});
const NOW_D = '2026-01-01T00:00';

describe('별도 수익자 자동 연결', () => {
  const ADULT = cust('adult', { name: '가상갑', birthDate: '1990-05-06' });
  const SPOUSE = cust('spouse', { name: '가상배우자' });
  const parties = [party('insured'), party('beneficiary', { same_as: ['insured'] })];
  const run = (relations: { customerId: string; relatedCustomerId: string; relationCode: string }[]) =>
    planClaimPartyPrefill({
      tenantId: 'T1',
      parties,
      insured: ADULT,
      customers: [ADULT, SPOUSE],
      relations,
      separateBeneficiary: true,
      beneficiaryRelation: 'spouse',
    });

  it('청구서의 수익자 관계(배우자)로 고객 관계에서 한 명만 찾아지면 그 고객으로 채운다', () => {
    const r = run([{ customerId: 'adult', relatedCustomerId: 'spouse', relationCode: '배우자' }]);
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'beneficiary')).toMatchObject({ customerId: 'spouse', name: '가상배우자', sameAsRole: null });
  });

  it('맞는 관계가 없으면 직접 입력하게 둔다', () => {
    const r = run([{ customerId: 'adult', relatedCustomerId: 'spouse', relationCode: '지인' }]);
    if (!r.ok) throw new Error(r.reason);
    expect(byRole(r.drafts, 'beneficiary')).toBeUndefined();
    expect(r.notices.some((n) => n.role === 'beneficiary' && n.code === 'needs_input')).toBe(true);
  });
});
