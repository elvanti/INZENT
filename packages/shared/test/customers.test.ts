import { describe, expect, it } from 'vitest';
import {
  canDecryptCustomerSensitive,
  canEditCustomer,
  canViewCustomer,
  checkNewRelation,
  customerDedupKey,
  deriveFromRrn,
  filterVisibleCustomers,
  findDuplicateGroups,
  findDuplicatesOf,
  formatPhone,
  inverseRelation,
  isPhoneQuery,
  maskPhone,
  maskRrn,
  matchesName,
  normalizeBirthDate,
  normalizeName,
  normalizePhone,
  searchCustomers,
  toChoseong,
  validateCustomerInput,
  withInverse,
  type Customer,
  type CustomerRelation,
  type CustomerViewer,
} from '../src/index.js';

const T1 = 'tenant-1';

function customer(over: Partial<Customer> & Pick<Customer, 'id' | 'name'>): Customer {
  return {
    tenantId: T1,
    ownerUserId: 'planner-a',
    createdByUserId: 'planner-a',
    customerType: 'managed',
    phone: null,
    birthDate: null,
    gender: null,
    rrnFront6: null,
    rrnBack1: null,
    rrnEnc: null,
    jobCode: null,
    jobText: null,
    workplaceName: null,
    homeAddress: null,
    homeAddressDetail: null,
    officeAddress: null,
    officeAddressDetail: null,
    isDriver: null,
    drivingType: null,
    medicalNoteEnc: null,
    memo: null,
    createdVia: 'manual',
    version: 1,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    deletedAt: null,
    ...over,
  };
}

describe('정리(normalize)', () => {
  it('이름 공백 정리', () => {
    expect(normalizeName('  홍  길동 ')).toBe('홍 길동');
  });

  it('전화번호는 숫자만, +82 는 0 으로', () => {
    expect(normalizePhone('010-1234-5678')).toBe('01012345678');
    expect(normalizePhone('+82 10-1234-5678')).toBe('01012345678');
    expect(normalizePhone('+82 (0)10 1234 5678')).toBe('01012345678');
    expect(normalizePhone('  ')).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });

  it('전화번호 표시 형식', () => {
    expect(formatPhone('01012345678')).toBe('010-1234-5678');
    expect(formatPhone('0212345678')).toBe('02-1234-5678');
    expect(formatPhone('021234567')).toBe('02-123-4567');
    expect(formatPhone('0311234567')).toBe('031-123-4567');
    expect(formatPhone('15881234')).toBe('1588-1234');
  });

  it('생년월일 여러 표기 → YYYY-MM-DD, 없는 날짜는 null', () => {
    expect(normalizeBirthDate('19900101')).toBe('1990-01-01');
    expect(normalizeBirthDate('1990.1.1')).toBe('1990-01-01');
    expect(normalizeBirthDate('1990년 1월 2일')).toBe('1990-01-02');
    expect(normalizeBirthDate('2023-02-29')).toBeNull();
    expect(normalizeBirthDate('2024-02-29')).toBe('2024-02-29');
  });

  it('주민번호 앞6+뒤1 → 생년월일·성별(세기별)', () => {
    expect(deriveFromRrn('900101', '1')).toEqual({ birthDate: '1990-01-01', gender: 'M', foreigner: false });
    expect(deriveFromRrn('900101', '2')).toEqual({ birthDate: '1990-01-01', gender: 'F', foreigner: false });
    expect(deriveFromRrn('050315', '3')).toEqual({ birthDate: '2005-03-15', gender: 'M', foreigner: false });
    expect(deriveFromRrn('050315', '4')?.gender).toBe('F');
    expect(deriveFromRrn('850101', '5')).toEqual({ birthDate: '1985-01-01', gender: 'M', foreigner: true });
    expect(deriveFromRrn('100101', '8')).toEqual({ birthDate: '2010-01-01', gender: 'F', foreigner: true });
    expect(deriveFromRrn('990101', '9')?.birthDate).toBe('1899-01-01');
    expect(deriveFromRrn('990101', '0')?.gender).toBe('F');
    expect(deriveFromRrn('901301', '1')).toBeNull();
    expect(deriveFromRrn('90010', '1')).toBeNull();
  });
});

describe('검증(validateCustomerInput)', () => {
  it('정상 입력은 정리된 값으로, 주민번호에서 생년월일·성별을 채운다', () => {
    const r = validateCustomerInput({
      name: ' 홍길동 ',
      phone: '010-1234-5678',
      rrnFront6: '900101',
      rrnBack1: '1',
      memo: '  ',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      customerType: 'managed',
      name: '홍길동',
      phone: '01012345678',
      birthDate: '1990-01-01',
      gender: 'M',
      memo: null,
    });
  });

  it('이름 없음, 전화 형식, 메모 길이 오류를 한 번에 모은다', () => {
    const r = validateCustomerInput({ name: '  ', phone: '123', memo: 'a'.repeat(4001) });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.field).sort()).toEqual(['memo', 'name', 'phone']);
  });

  it('메모 4000자는 통과', () => {
    expect(validateCustomerInput({ name: '김', memo: 'a'.repeat(4000) }).ok).toBe(true);
  });

  it('주민번호와 다른 생년월일·성별은 오류', () => {
    const r = validateCustomerInput({
      name: '홍길동',
      birthDate: '1991-01-01',
      gender: 'F',
      rrnFront6: '900101',
      rrnBack1: '1',
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.field).sort()).toEqual(['birthDate', 'gender']);
  });

  it('주민번호 앞6·뒤1 은 함께 있어야 하고 형식이 맞아야 한다', () => {
    const only = validateCustomerInput({ name: '홍길동', rrnFront6: '900101' });
    expect(only.ok).toBe(false);
    const bad = validateCustomerInput({ name: '홍길동', rrnFront6: '9001', rrnBack1: '12' });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.errors.map((e) => e.field).sort()).toEqual(['rrnBack1', 'rrnFront6']);
    const badDate = validateCustomerInput({ name: '홍길동', rrnFront6: '901399', rrnBack1: '1' });
    expect(badDate.ok).toBe(false);
  });

  it('없는 생년월일은 오류', () => {
    const r = validateCustomerInput({ name: '홍길동', birthDate: '1990-02-30' });
    expect(r.ok).toBe(false);
  });

  it('타입이 틀린 입력은 거부', () => {
    expect(validateCustomerInput({ name: 1 }).ok).toBe(false);
    expect(validateCustomerInput({ name: '홍', customerType: 'vip' }).ok).toBe(false);
    expect(validateCustomerInput(null).ok).toBe(false);
  });
});

describe('마스킹', () => {
  it('주민번호는 앞6+뒤1만', () => {
    expect(maskRrn('900101', '1')).toBe('900101-1******');
    expect(maskRrn('900101', null)).toBe('900101-*******');
    expect(maskRrn(null, null)).toBe('');
  });

  it('전화번호 가운데를 가린다', () => {
    expect(maskPhone('01012345678')).toBe('010-****-5678');
    expect(maskPhone('0212345678')).toBe('02-****-5678');
    expect(maskPhone('15881234')).toBe('1588-1234');
    expect(maskPhone(null)).toBe('');
  });
});

describe('검색', () => {
  const list = [
    customer({ id: 'c1', name: '홍길동', phone: '01012345678', updatedAt: '2026-11-03T00:00:00Z' }),
    customer({ id: 'c2', name: '김철수', phone: '01098765432', updatedAt: '2026-11-05T00:00:00Z' }),
    customer({ id: 'c3', name: '홍길순', phone: null, updatedAt: '2026-11-04T00:00:00Z' }),
    customer({ id: 'c4', name: '홍길동', deletedAt: '2026-11-06T00:00:00Z' }),
    customer({ id: 'c5', name: 'Alice Kim', phone: '0212345678' }),
  ];

  it('초성 변환', () => {
    expect(toChoseong('홍길동')).toBe('ㅎㄱㄷ');
    expect(toChoseong('A홍')).toBe('Aㅎ');
  });

  it('이름 부분 일치·초성·섞어 쓰기, 공백·대소문자 무시', () => {
    expect(matchesName('홍길동', '길동')).toBe(true);
    expect(matchesName('홍길동', 'ㄱㄷ')).toBe(true);
    expect(matchesName('홍길동', '홍ㄱ동')).toBe(true);
    expect(matchesName('홍길동', 'ㄱㅅ')).toBe(false);
    expect(matchesName('Alice Kim', 'alicek')).toBe(true);
    expect(matchesName('홍길동', '')).toBe(true);
  });

  it('숫자 검색어는 전화번호로 찾는다', () => {
    expect(isPhoneQuery('5678')).toBe(true);
    expect(isPhoneQuery('12')).toBe(false);
    expect(isPhoneQuery('010-1234')).toBe(true);
    expect(searchCustomers(list, '5678').map((c) => c.id)).toEqual(['c1', 'c5']);
    expect(searchCustomers(list, '010-9876').map((c) => c.id)).toEqual(['c2']);
  });

  it('삭제 고객 제외, 기본은 최근 수정순', () => {
    expect(searchCustomers(list, 'ㅎㄱ').map((c) => c.id)).toEqual(['c3', 'c1']);
    expect(searchCustomers(list, 'ㅎㄱ', { includeDeleted: true }).map((c) => c.id)).toContain('c4');
  });

  it('이름순 정렬(한국어 정렬: 한글 가나다 다음 영문)', () => {
    expect(searchCustomers(list, '', { sort: 'name' }).map((c) => c.name)).toEqual([
      '김철수',
      '홍길동',
      '홍길순',
      'Alice Kim',
    ]);
  });
});

describe('중복 판별(이름+생년월일+성별+연락처)', () => {
  const base = { birthDate: '1990-01-01', gender: 'M' as const, phone: '01012345678' };
  const list = [
    customer({ id: 'c1', name: '홍길동', ...base }),
    customer({ id: 'c2', name: '홍 길동', ...base }),
    customer({ id: 'c3', name: '홍길동', ...base, gender: 'F' }),
    customer({ id: 'c4', name: '홍길동', ...base, deletedAt: '2026-11-02T00:00:00Z' }),
    customer({ id: 'c5', name: '홍길동', ...base, phone: null }),
  ];

  it('네 값이 모두 있어야 키가 생긴다', () => {
    expect(customerDedupKey({ name: '홍길동', ...base })).toBe('홍길동|1990-01-01|M|01012345678');
    expect(customerDedupKey({ name: '홍길동', ...base, phone: null })).toBeNull();
  });

  it('후보와 같은 고객(삭제·자기 자신 제외)', () => {
    expect(findDuplicatesOf({ name: '홍길동', ...base }, list).map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(findDuplicatesOf({ name: '홍길동', ...base }, list, 'c1').map((c) => c.id)).toEqual(['c2']);
    expect(findDuplicatesOf({ name: '홍길동', ...base, phone: null }, list)).toEqual([]);
  });

  it('목록 안 중복 묶음', () => {
    const groups = findDuplicateGroups(list);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.map((c) => c.id)).toEqual(['c1', 'c2']);
  });
});

describe('접근 규칙(RLS owner_scope 와 같은 판단)', () => {
  const c = customer({ id: 'c1', name: '홍길동', ownerUserId: 'planner-a' });
  const viewer = (over: Partial<CustomerViewer>): CustomerViewer => ({
    tenantId: T1,
    userId: 'u',
    role: 'planner',
    ...over,
  });

  it.each([
    ['등록자 본인', viewer({ userId: 'planner-a' }), true, true, true],
    ['다른 planner', viewer({ userId: 'planner-b' }), false, false, false],
    ['owner', viewer({ role: 'owner' }), true, false, false],
    ['admin', viewer({ role: 'admin' }), true, false, false],
    ['배정된 assistant', viewer({ role: 'assistant', assignedPlannerIds: ['planner-a'] }), true, true, false],
    ['미배정 assistant', viewer({ role: 'assistant', assignedPlannerIds: ['planner-b'] }), false, false, false],
    ['다른 테넌트의 등록자 id', viewer({ tenantId: 'tenant-2', userId: 'planner-a', role: 'owner' }), false, false, false],
  ])('%s: 열람 %s · 수정 %s · 복호화 %s', (_label, v, view, edit, decrypt) => {
    expect(canViewCustomer(v, c)).toBe(view);
    expect(canEditCustomer(v, c)).toBe(edit);
    expect(canDecryptCustomerSensitive(v, c)).toBe(decrypt);
  });

  it('볼 수 있는 고객만 남긴다', () => {
    const list = [c, customer({ id: 'c2', name: '김', ownerUserId: 'planner-b' })];
    expect(filterVisibleCustomers(viewer({ userId: 'planner-b' }), list).map((x) => x.id)).toEqual(['c2']);
  });
});

describe('가족·관계', () => {
  it('반대 방향 관계', () => {
    expect(inverseRelation('부', null)).toBe('자녀');
    expect(inverseRelation('모', 'F')).toBe('자녀');
    expect(inverseRelation('자녀', 'M')).toBe('부');
    expect(inverseRelation('자녀', 'F')).toBe('모');
    expect(inverseRelation('자녀', null)).toBe('부모');
    expect(inverseRelation('배우자', 'M')).toBe('배우자');
    expect(inverseRelation('형제자매', 'F')).toBe('형제자매');
  });

  it('관계 한 쌍 만들기', () => {
    const [a, b] = withInverse({ customerId: 'mom', relatedCustomerId: 'kid', relationCode: '자녀' }, 'F');
    expect(a.relationCode).toBe('자녀');
    expect(b).toEqual({ customerId: 'kid', relatedCustomerId: 'mom', relationCode: '모' });
  });

  it('추가 가능 여부', () => {
    const customers = new Map([
      ['a', { tenantId: T1, deletedAt: null }],
      ['b', { tenantId: T1, deletedAt: null }],
      ['x', { tenantId: 'tenant-2', deletedAt: null }],
      ['d', { tenantId: T1, deletedAt: '2026-11-01T00:00:00Z' }],
    ]);
    const existing: CustomerRelation[] = [{ customerId: 'a', relatedCustomerId: 'b', relationCode: '배우자' }];
    const rel = (customerId: string, relatedCustomerId: string, relationCode: CustomerRelation['relationCode'] = '기타') => ({
      customerId,
      relatedCustomerId,
      relationCode,
    });
    expect(checkNewRelation(rel('a', 'a'), existing, customers)).toBe('self');
    expect(checkNewRelation(rel('a', 'b', '본인'), [], customers)).toBe('self_code');
    expect(checkNewRelation(rel('a', 'b'), existing, customers)).toBe('duplicate');
    expect(checkNewRelation(rel('a', 'x'), existing, customers)).toBe('cross_tenant');
    expect(checkNewRelation(rel('a', 'd'), existing, customers)).toBe('missing_customer');
    expect(checkNewRelation(rel('a', 'zz'), existing, customers)).toBe('missing_customer');
    expect(checkNewRelation(rel('b', 'a', '배우자'), existing, customers)).toBeNull();
  });
});
