import { describe, expect, it } from 'vitest';
import { partyCustomerIds } from '../src/features/claims/pdf/flow';

// 청구서 신원(주민번호) 대상: 피보험자 행이 없을 때만 청구의 피보험 고객으로 대신한다(CodeRabbit 전체 점검 #9)
describe('partyCustomerIds', () => {
  it('피보험자 당사자 행이 없으면 청구의 피보험 고객을 쓴다', () => {
    expect(partyCustomerIds([{ role: 'claimant', customerId: 'c2' }], 'c1')).toEqual(
      new Map([
        ['claimant', 'c2'],
        ['insured', 'c1'],
      ]),
    );
  });

  it('피보험자 행이 있는데 고객 연결이 없으면 대신하지 않는다(다른 사람 주민번호가 이름 옆에 찍히지 않게)', () => {
    expect(partyCustomerIds([{ role: 'insured', customerId: null }], 'c1').get('insured')).toBeNull();
  });

  it('피보험자 행의 고객이 있으면 그것을 쓴다', () => {
    expect(partyCustomerIds([{ role: 'insured', customerId: 'c3' }], 'c1').get('insured')).toBe('c3');
  });
});
