// CodeRabbit 전체 점검(2026-12-01) 작은 지적들의 회귀 테스트
import { describe, expect, it } from 'vitest';
import { FakeObjectStore } from '../src/fakes/index.js';
import {
  analyzeRrn,
  applyMessageAdFormat,
  buildImportReport,
  buildMessageBatch,
  calculateSilson,
  checkAuditMetaKeys,
  checkMessageAd,
  faxDeliveredUsage,
  faxRefundUsage,
  mergeUsageRecords,
  messageUsage,
  ocrUsage,
  parseBinderState,
  parsePolicyPremium,
  renderMessage,
  scheduleResolveMaturity,
  toTime24,
  toYearMonth,
  validateCustomerInput,
} from '../src/index.js';

const sender = { plannerName: '김설계', plannerPhone: '01012345678' };

describe('문자·사용량·실손·일정(shared-b)', () => {
  it('광고 점검은 존대·반말 문구 모두, 수신거부 번호까지 있어야 통과', () => {
    const tpl = { polite: '(광고)김설계\n안내\n무료수신거부 0801234567', casual: '안내' };
    const rs = [
      { id: '1', customerId: null, name: '가', phone: '01011112222', adConsent: true },
      { id: '2', customerId: null, name: '나', phone: '01033334444', adConsent: true, speech: 'casual' as const },
    ];
    const b = buildMessageBatch(tpl, rs, sender, { isAd: true, sendAt: '2026-11-17T10:00' });
    expect(b.adIssues).toEqual(expect.arrayContaining(['missing_ad_prefix', 'missing_opt_out']));
    expect(checkMessageAd('(광고)A\n무료수신거부 방법은 아래 참고', { isAd: true, sendAt: '2026-11-17T10:00' })).toContain('missing_opt_out');
    expect(applyMessageAdFormat('안내', { ...sender, senderName: '  ' }, { optOutNumber: '0801234567' })).toMatch(/^\(광고\)김설계/);
  });

  it('상속 이름 자리표시자({toString})는 값이 아니라 빠진 값', () => {
    const r = renderMessage({ polite: '{toString} 안녕' }, { id: '1', customerId: null, name: '가', phone: '01011112222' }, sender);
    expect(r.missing).toContain('toString');
  });

  it('수신거부한 첫 행 뒤 같은 번호는 중복으로 건너뛴다', () => {
    const b = buildMessageBatch(
      { polite: '안내' },
      [
        { id: '1', customerId: null, name: '가', phone: '01011112222', optedOut: true },
        { id: '2', customerId: null, name: '가', phone: '010-1111-2222' },
      ],
      sender,
      { isAd: false, sendAt: '2026-11-17T10:00' },
    );
    expect(b.items).toHaveLength(0);
  });

  it('월 형식은 전체가 맞아야 한다', () => {
    expect(toYearMonth('2026-1101')).toBeNull();
    expect(toYearMonth('2026-11-01')).toBe('2026-11');
  });

  it('입원 급여 보험금은 연간 한도를 넘지 않는다', () => {
    const r = calculateSilson({ generation: 'gen4', careType: 'inpatient', grade: 'general', coveredSelfPay: 100_000_000, nonCovered: [] });
    expect(r.totalPayout).toBeLessThanOrEqual(50_000_000);
    expect(r.warnings).toContain('inpatient_annual_limit');
  });

  it('사용량: 빈 발송·작업 id 거부, 다른 달 환불은 고아 환불', () => {
    expect(messageUsage({ tenantId: 't', channel: 'sms', dispatchId: ' ', occurredAt: '2026-11-01T10:00' })).toEqual({ ok: false, reason: 'missing_key' });
    expect(ocrUsage({ tenantId: 't', jobId: '', pages: 1, occurredAt: '2026-11-01T10:00' })).toEqual({ ok: false, reason: 'missing_key' });
    const d = faxDeliveredUsage({ tenantId: 't', receiptNo: 'R1', pages: 2, occurredAt: '2026-11-30T10:00' });
    const refund = faxRefundUsage({ tenantId: 't', receiptNo: 'R1', pages: 2, occurredAt: '2026-12-02T10:00', deliveredAt: '2026-12-01T10:00' });
    if (!d.ok || !refund.ok) throw new Error('fixture');
    expect(mergeUsageRecords([d.record], [refund.record]).conflicts.map((c) => c.reason)).toEqual(['orphan_refund']);
  });

  it('보험료: 원 아래 금액은 받지 않고, 한 자리 나이 만기는 읽는다', () => {
    expect(parsePolicyPremium('0.00000001만')).toBeNull();
    expect(parsePolicyPremium('1.5만')).toBe(15_000);
    expect(scheduleResolveMaturity('5세 만기', '2022-03-01')).toEqual({ date: '2027-03-01' });
  });
});

describe('작은 지적', () => {
  it('감사 meta: 점이 든 최상위 키는 중첩 허용 경로로 통과하지 않는다', () => {
    expect(checkAuditMetaKeys({ 'a.b': 'x' }, ['a', 'a.b'])).toEqual(['a.b']);
    expect(checkAuditMetaKeys({ a: { b: 'x' } }, ['a', 'a.b'])).toEqual([]);
  });

  it('바인더 반려동물 정보: 틀린 칸만 버리고 맞는 칸은 남긴다', () => {
    const s = parseBinderState({ petInfo: { 이름: '보리', memo: 'x'.repeat(2001) } });
    expect(s.petInfo).toEqual({ 이름: '보리' });
  });

  it('상담 시각: 분·시를 고르지 않으면(빈 값) 시각이 아니다', () => {
    expect(toTime24('pm', '2', '')).toBeNull();
    expect(toTime24('pm', '  ', '05')).toBeNull();
    expect(toTime24('pm', '2', '05')).toBe('14:05');
  });

  it('주민번호: 앞 7자리면 생년월일·성별을 낸다(입력 중)', () => {
    expect(analyzeRrn('900101', '1')).toMatchObject({ complete: false, derived: { birthDate: '1990-01-01' } });
  });

  it('연락처: 숫자가 없는 입력은 지우기가 아니라 형식 오류', () => {
    const r = validateCustomerInput({ name: '홍길동', phone: 'abc' });
    expect(r.ok).toBe(false);
  });

  it('엑셀 가져오기: 주민번호 앞자리 칸의 공백은 검증과 같이 무시하고 비교한다', () => {
    const r = buildImportReport(
      [
        ['이름', '주민등록번호', '주민번호 앞자리'],
        ['홍길동', '900101-1234567', '900 101'],
      ],
      [],
    );
    expect(r.rows[0]!.errors.map((e) => e.message).join(' ')).not.toContain('앞자리·뒷자리 첫 숫자 열이 다릅니다');
  });

  it('가짜 저장소: 넣은 뒤·꺼낸 뒤 버퍼를 바꿔도 저장본은 그대로', async () => {
    const store = new FakeObjectStore();
    // Buffer 처럼 subarray 로 메모리를 나눠 쓰는 뷰(shared 는 Node 타입을 쓰지 않는다)
    const b = new Uint8Array([0, 1, 2, 3]).subarray(1);
    await store.put('k', b);
    b[0] = 9;
    const got = (await store.get('k'))!;
    got[1] = 9;
    expect([...(await store.get('k'))!]).toEqual([1, 2, 3]);
  });
});
