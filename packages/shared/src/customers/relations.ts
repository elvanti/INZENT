// 가족·관계(F03). schema `customer_relation`: "customer 기준 related 는 ~이다".
// 코드값은 plan/schema.md §6 `relation` 원문(한글) 그대로다. 영문 키 여부가 미정이라 [제안]으로 둔다.
import type { Customer, Gender } from './types.js';

/** '본인'은 관계 행에 쓰지 않는다(schema CHECK customer_id <> related_customer_id). 청구 당사자 관계에서만 쓴다. */
// 고객 화면에서 고르는 값은 가족·지인·소개·기타(2026-11-26 사용자 지시). 앞의 세부 가족 코드는 기존 기록·청구 당사자 자동 채움(친권자 찾기)용으로 남긴다.
export const RELATION_CODES = [
  '본인',
  '배우자',
  '부',
  '모',
  '부모',
  '자녀',
  '형제자매',
  '가족',
  '지인',
  '소개',
  '기타',
] as const;
export type RelationCode = (typeof RELATION_CODES)[number];

export interface CustomerRelation {
  customerId: string;
  relatedCustomerId: string;
  relationCode: RelationCode;
}

/**
 * 반대 방향 관계. related 가 customer 의 '부'이면 customer 는 related 의 '자녀'다.
 * related 가 '자녀'이면 customer 의 성별로 '부'·'모'를 정하고, 성별을 모르면 '부모'.
 */
export function inverseRelation(code: RelationCode, customerGender: Gender | null): RelationCode {
  switch (code) {
    case '부':
    case '모':
    case '부모':
      return '자녀';
    case '자녀':
      return customerGender === 'M' ? '부' : customerGender === 'F' ? '모' : '부모';
    case '배우자':
    case '형제자매':
    case '가족':
    case '지인':
    case '소개':
    case '기타':
    case '본인':
      return code;
  }
}

/** 관계 하나를 반대 방향 행까지 만든다. 고객 성별은 inverseRelation 에 쓴다. */
export function withInverse(
  rel: CustomerRelation,
  customerGender: Gender | null,
): [CustomerRelation, CustomerRelation] {
  return [
    rel,
    {
      customerId: rel.relatedCustomerId,
      relatedCustomerId: rel.customerId,
      relationCode: inverseRelation(rel.relationCode, customerGender),
    },
  ];
}

export type RelationError = 'self' | 'self_code' | 'duplicate' | 'cross_tenant' | 'missing_customer';

export const RELATION_ERROR_MESSAGES: Record<RelationError, string> = {
  self: '자기 자신과는 관계를 맺을 수 없습니다.',
  self_code: "'본인'은 다른 고객과의 관계로 쓸 수 없습니다.",
  duplicate: '이미 관계가 등록된 고객입니다.',
  cross_tenant: '다른 조직의 고객과는 관계를 맺을 수 없습니다.',
  missing_customer: '고객을 찾을 수 없습니다.',
};

/**
 * 관계를 추가해도 되는지. schema 제약(자기 자신 금지, (customer, related) 유일)과 같은 테넌트 여부를 본다.
 * 오류가 없으면 null.
 */
export function checkNewRelation(
  rel: CustomerRelation,
  existing: readonly CustomerRelation[],
  customers: ReadonlyMap<string, Pick<Customer, 'tenantId' | 'deletedAt'>>,
): RelationError | null {
  if (rel.customerId === rel.relatedCustomerId) return 'self';
  if (rel.relationCode === '본인') return 'self_code';
  const a = customers.get(rel.customerId);
  const b = customers.get(rel.relatedCustomerId);
  if (!a || !b || a.deletedAt !== null || b.deletedAt !== null) return 'missing_customer';
  if (a.tenantId !== b.tenantId) return 'cross_tenant';
  if (existing.some((e) => e.customerId === rel.customerId && e.relatedCustomerId === rel.relatedCustomerId)) {
    return 'duplicate';
  }
  return null;
}
