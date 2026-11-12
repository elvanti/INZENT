// 당사자(피보험자·수익자·친권자 등)가 실제로 누구인지와, 서명이 그 사람 것인지 판단한다.
import type { PartyRole } from '@bozone/shared';
import type { SavedCustomer } from '../data/customers';
import { KEYS, type FormValues } from './claim';

export interface PartyPerson {
  name: string;
  rrn: string;
  phone: string;
  /** 피보험자 본인과 같은 사람인지 */
  isInsured: boolean;
  /** 고객 정보로는 알 수 없어 화면에서 이름을 받아야 하는 당사자인지 */
  nameEditable: boolean;
}

export type PartyNames = Partial<Record<PartyRole, string>>;

export function resolvePerson(
  role: PartyRole,
  customer: SavedCustomer,
  values: FormValues,
  names: PartyNames,
): PartyPerson {
  const self: PartyPerson = {
    name: customer.name,
    rrn: customer.rrn,
    phone: customer.phone,
    isInsured: true,
    nameEditable: false,
  };
  switch (role) {
    case 'insured':
    case 'contractor':
    case 'claimant':
      return self;
    case 'beneficiary':
    case 'account_holder': {
      // 계좌를 직접 입력하면서 예금주를 다른 사람으로 적으면 수익자는 그 사람이다.
      const holder = values[KEYS.payoutHolder];
      const name = values[KEYS.payoutMethod] === 'manual' && typeof holder === 'string' ? holder.trim() : '';
      return name && name !== customer.name
        ? { name, rrn: '', phone: '', isInsured: false, nameEditable: false }
        : self;
    }
    default:
      return { name: names[role]?.trim() ?? '', rrn: '', phone: '', isInsured: false, nameEditable: true };
  }
}

export interface StoredSignature {
  dataUrl: string;
  /** 서명한 사람. 고객이나 이름이 바뀌면 이 서명은 더 쓰지 않는다. */
  signerKey: string;
}

export type Signatures = Partial<Record<PartyRole, StoredSignature>>;

export function signerKey(customerId: string, person: Pick<PartyPerson, 'name'>): string {
  return `${customerId}|${person.name}`;
}

/** 지금 그 자리에 서야 할 사람이 한 서명일 때만 돌려준다. 다른 사람의 서명이 남아 다음 청구에 찍히는 일을 막는다. */
export function validSignature(signatures: Signatures, role: PartyRole, key: string): string | null {
  const s = signatures[role];
  return s && s.signerKey === key ? s.dataUrl : null;
}
