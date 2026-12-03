// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { ME, T1, renderApp, signedIn } from './app-harness';
import { billingPeriod, findPlan, firstInvoice, payable } from '../src/features/billing/model/plans';

// 결제 화면(요금·PG 미정, 예시): 요금제 선택 → 청구 확인 → 결제 완료. 결제는 소유자만
afterEach(cleanup);
const as = (role: 'owner' | 'admin') => signedIn(ME(T1, [{ tenantId: T1, tenantName: '지점', kind: 'org', role }]));

describe('billing model', () => {
  it('첫 청구서: 월 요금 + 부가세 10%(원 미만 버림)', () => {
    const p = findPlan('team');
    if (!payable(p)) throw new Error('team 은 결제 대상');
    expect(firstInvoice(p)).toEqual({ lines: [], subtotalKrw: 49_000, vatKrw: 4_900, totalKrw: 53_900 });
  });

  it('이용 기간: 한 달 뒤 전날까지, 다음 달에 같은 날이 없으면 그 달 말일', () => {
    expect(billingPeriod(new Date(2026, 0, 15))).toEqual({ start: '2026-01-15', end: '2026-02-14' });
    expect(billingPeriod(new Date(2026, 0, 31))).toEqual({ start: '2026-01-31', end: '2026-02-28' });
    expect(billingPeriod(new Date(2026, 11, 1))).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });
});

describe('/billing', () => {
  it('소유자: 요금제 고르기 → 청구 확인 → 결제 완료', async () => {
    as('owner');
    renderApp('/billing');
    expect(screen.getByRole('radio', { name: /기관/ }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /베이직/ }));
    fireEvent.click(screen.getByRole('button', { name: '다음' }));
    expect(await screen.findByRole('heading', { name: '청구 내용 확인' })).toBeTruthy();
    expect(screen.getByText('20,900원')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '20,900원 결제하기' }));
    expect(await screen.findByRole('heading', { name: '결제 완료' })).toBeTruthy();
    expect(screen.getByText('20,900원(부가세 포함)')).toBeTruthy();
  });

  it('관리자는 볼 수만 있고 결제는 못 한다', () => {
    as('admin');
    renderApp('/billing/invoice?plan=team');
    expect(screen.getByText('요금제 변경과 결제는 조직 소유자만 할 수 있습니다.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '53,900원 결제하기' }).hasAttribute('disabled')).toBe(true);
  });

  it('결제 대상이 아닌 요금제·바로 들어온 완료 화면은 요금제 선택으로', async () => {
    as('owner');
    renderApp('/billing/invoice?plan=enterprise');
    expect(await screen.findByRole('heading', { name: '요금제 선택' })).toBeTruthy();
    cleanup();
    renderApp('/billing/complete');
    expect(await screen.findByRole('heading', { name: '요금제 선택' })).toBeTruthy();
  });
});
