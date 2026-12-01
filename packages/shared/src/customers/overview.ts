// 고객 상세 화면에 보여 줄 값을 한곳에 모은다(TASK-042 상세).
// 보험내역·병력·청구는 각 엔진(coverage-analysis·hira-disclosure·templates)과 나중에 합친다.
// 지금은 자리(section)만 두고, 합칠 때 호출자가 items 를 채워 넘긴다. 이 파일은 그 엔진들을 import 하지 않는다.
import { canDecryptCustomerSensitive, canEditCustomer, canViewCustomer, type CustomerViewer } from './access.js';
import { maskPhone, maskRrn } from './mask.js';
import { formatPhone } from './normalize.js';
import type { CustomerRelation, RelationCode } from './relations.js';
import type { Customer, CustomerType, Gender } from './types.js';

/**
 * 다른 엔진에서 올 목록 한 칸.
 * - not_connected: 아직 엔진과 합치지 않았다(화면은 '준비 중').
 * - loaded: 불러왔다. 비어 있으면 '없음'.
 * - locked: 볼 권한이 없다(병력처럼 등록자만 복호화하는 정보).
 */
export type CustomerSection<T> =
  { state: 'not_connected' } | { state: 'locked'; reason: string } | { state: 'loaded'; items: T[] };

export const NOT_CONNECTED = { state: 'not_connected' } as const;

export const SENSITIVE_LOCKED_REASON = '등록한 설계사만 볼 수 있는 정보입니다.';

export interface CustomerFamilyMember {
  customerId: string;
  name: string;
  relationCode: RelationCode;
  /** 관계 상대를 볼 권한이 없으면 false. 화면은 이름 대신 '비공개'로 둔다. */
  visible: boolean;
}

export interface CustomerOverview<P = unknown, M = unknown, C = unknown> {
  id: string;
  name: string;
  customerType: CustomerType;
  /** 표시용. 기본은 가운데를 가린 번호, 등록자 본인이면 전체 번호. */
  phoneDisplay: string;
  birthDate: string | null;
  gender: Gender | null;
  /** 만 나이. 생년월일이 없으면 null. */
  age: number | null;
  /** 항상 앞6+뒤1 마스킹. 13자리 전체는 복호화 화면(TASK-046)에서만 보인다. */
  rrnDisplay: string;
  hasEncryptedRrn: boolean;
  job: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  officeAddress: string | null;
  isDriver: boolean | null;
  memo: string | null;
  updatedAt: string;
  version: number;
  permissions: { canEdit: boolean; canDecrypt: boolean };
  family: CustomerFamilyMember[];
  policies: CustomerSection<P>;
  medical: CustomerSection<M>;
  claims: CustomerSection<C>;
}

export interface OverviewOptions<P, M, C> {
  /** 오늘(YYYY-MM-DD). 만 나이 계산용. 테스트에서 고정하려고 받는다. */
  today: string;
  relations?: readonly CustomerRelation[];
  /** 관계 상대 고객을 찾는 곳(id → 고객). */
  customersById?: ReadonlyMap<string, Customer>;
  policies?: CustomerSection<P>;
  medical?: CustomerSection<M>;
  claims?: CustomerSection<C>;
}

/** 만 나이. birthDate·today 는 YYYY-MM-DD. */
export function ageOn(birthDate: string | null, today: string): number | null {
  if (!birthDate) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age < 0 ? null : age;
}

const joinAddress = (main: string | null, detail: string | null): string | null =>
  main ? (detail ? `${main} ${detail}` : main) : null;

/**
 * 고객 한 명의 상세 화면 데이터를 만든다. 볼 권한이 없으면 null.
 * 병력(medical)은 복호화 권한이 없으면 넘겨받은 값과 상관없이 locked 로 바꾼다.
 */
export function buildCustomerOverview<P = unknown, M = unknown, C = unknown>(
  customer: Customer,
  viewer: CustomerViewer,
  options: OverviewOptions<P, M, C>,
): CustomerOverview<P, M, C> | null {
  if (customer.deletedAt !== null || !canViewCustomer(viewer, customer)) return null;
  const canDecrypt = canDecryptCustomerSensitive(viewer, customer);
  const canEdit = canEditCustomer(viewer, customer);

  const family: CustomerFamilyMember[] = [];
  for (const rel of options.relations ?? []) {
    if (rel.customerId !== customer.id) continue;
    const other = options.customersById?.get(rel.relatedCustomerId);
    if (!other || other.deletedAt !== null) continue;
    const visible = canViewCustomer(viewer, other);
    family.push({
      customerId: other.id,
      name: visible ? other.name : '비공개',
      relationCode: rel.relationCode,
      visible,
    });
  }

  const phoneDisplay = customer.phone ? (canEdit ? formatPhone(customer.phone) : maskPhone(customer.phone)) : '';

  return {
    id: customer.id,
    name: customer.name,
    customerType: customer.customerType,
    phoneDisplay,
    birthDate: customer.birthDate,
    gender: customer.gender,
    age: ageOn(customer.birthDate, options.today),
    rrnDisplay: maskRrn(customer.rrnFront6, customer.rrnBack1),
    hasEncryptedRrn: customer.rrnEnc !== null,
    job: customer.jobText ?? customer.jobCode,
    workplaceName: customer.workplaceName,
    homeAddress: joinAddress(customer.homeAddress, customer.homeAddressDetail),
    officeAddress: joinAddress(customer.officeAddress, customer.officeAddressDetail),
    isDriver: customer.isDriver,
    memo: customer.memo,
    updatedAt: customer.updatedAt,
    version: customer.version,
    permissions: { canEdit, canDecrypt },
    family,
    policies: options.policies ?? NOT_CONNECTED,
    medical: canDecrypt ? (options.medical ?? NOT_CONNECTED) : { state: 'locked', reason: SENSITIVE_LOCKED_REASON },
    claims: options.claims ?? NOT_CONNECTED,
  };
}
