import { describe, expect, it } from 'vitest';
import { partyCustomerIds, rrnMissingMessage } from '../src/features/claims/pdf/flow';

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

// 고객에 13자리가 있는데도 "고객 정보에서 입력하라"고만 해 고칠 곳을 못 찾던 문제(2026-12-15 사용자 제보: 삼성생명·수익자)
describe('rrnMissingMessage', () => {
  const insured = { role: 'insured', sameAsRole: null, customerId: 'c1' };

  it('직접 입력한 수익자(고객 연결 없음)는 당사자 연결을 고치라고 안내한다', () => {
    const m = rrnMissingMessage(
      '삼성생명',
      ['beneficiary'],
      [insured, { role: 'beneficiary', sameAsRole: null, customerId: null }],
      'c1',
    );
    expect(m).toContain('수익자이(가) 등록 고객과 연결돼 있지 않아');
    expect(m).toContain('피보험자와(과) 동일');
    expect(m).not.toContain('고객 정보에서 주민번호');
  });

  it('고객과 연결된 역할은 고객 정보에서 입력하라고 안내한다', () => {
    const m = rrnMissingMessage(
      '삼성생명',
      ['beneficiary', 'beneficiary'],
      [insured, { role: 'beneficiary', sameAsRole: 'insured', customerId: null }],
      'c1',
    );
    expect(m).toBe('삼성생명 청구서에 주민번호 13자리가 필요합니다. 수익자: 고객 정보에서 주민번호 13자리를 입력·저장해 주세요.');
  });

  it('저장돼 있는데 이 기기에서 열지 못했으면 입력하라고 하지 않고 재인증·기기를 안내한다', () => {
    const m = rrnMissingMessage('삼성생명', ['insured'], [insured], 'c1', new Set(['c1']));
    expect(m).toContain('피보험자의 주민번호는 저장돼 있지만 이 기기에서 열지 못했습니다');
    expect(m).not.toContain('입력·저장');
  });
});
