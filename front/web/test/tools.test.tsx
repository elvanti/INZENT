// @vitest-environment jsdom
// 도구: 단리 계산기·질병코드 검색·약 검색·간병인 찾기(자리)
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fakeApi, renderApp, signedIn } from './app-harness';
import { SimpleInterestPage } from '../src/features/simple-interest';

afterEach(cleanup);
const enc = encodeURIComponent;

describe('단리 계산기', () => {
  it('예금 1천만원 3.5% 12개월 → 세후 만기 10,296,100원, 적금으로 바꾸면 매달 금액 기준', () => {
    render(<SimpleInterestPage />);
    fireEvent.change(screen.getByLabelText('맡기는 금액(원)'), { target: { value: '10000000' } });
    fireEvent.change(screen.getByLabelText('연 이율(%)'), { target: { value: '3.5' } });
    expect(screen.getByTestId('interest').textContent).toBe('350,000원');
    expect(screen.getByTestId('tax').textContent).toBe('53,900원');
    expect(screen.getByTestId('maturity').textContent).toBe('10,296,100원');
    fireEvent.click(screen.getByRole('radio', { name: '적금(매달 같은 금액)' }));
    expect(screen.getByLabelText('매달 넣는 금액(원)')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '비과세' }));
    // 1천만 × 3.5% ÷ 12 × 78 = 2,275,000
    expect(screen.getByTestId('interest').textContent).toBe('2,275,000원');
    expect(screen.getByTestId('tax').textContent).toBe('0원');
  });
  it('이율은 숫자와 소수 둘째 자리까지만, 범위 밖이면 안내', () => {
    render(<SimpleInterestPage />);
    const rate = screen.getByLabelText('연 이율(%)') as HTMLInputElement;
    fireEvent.change(rate, { target: { value: '3.456%' } });
    expect(rate.value).toBe('3.45');
    fireEvent.change(screen.getByLabelText('맡기는 금액(원)'), { target: { value: '1000' } });
    fireEvent.change(rate, { target: { value: '200' } });
    expect(screen.getByText(/금액·이율\(0~100%\)·기간\(1~600개월\)을 확인해 주세요/)).toBeTruthy();
  });
  it('금액에 쉼표·소수점이 붙어 와도 원 단위로(1,000,000.00 → 1000000)', () => {
    render(<SimpleInterestPage />);
    const amount = screen.getByLabelText('맡기는 금액(원)') as HTMLInputElement;
    fireEvent.change(amount, { target: { value: '1,000,000.00' } });
    expect(amount.value).toBe('1000000');
    fireEvent.change(amount, { target: { value: '2500000' } });
    expect(amount.value).toBe('2500000');
  });
});

describe('질병코드·약 검색', () => {
  it('찾기를 눌러야 검색하고, 코드·병명을 보여 준다', async () => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/tools/diseases?q=${enc('고혈압')}&page=1`]: () => [200, { items: [{ code: 'I10', name: '본태성(일차성) 고혈압' }], total: 1 }],
    });
    renderApp('/tools/disease');
    const box = await screen.findByLabelText('병명 또는 질병코드');
    fireEvent.change(box, { target: { value: '고혈압' } });
    expect(api.calls.some((c) => c.key.includes('/tools/diseases'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('본태성(일차성) 고혈압')).toBeTruthy();
    expect(screen.getByText('I10')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '검색 결과 1건' })).toBeTruthy();
  });
  it('실패한 검색을 같은 검색어로 다시 찾으면 다시 부른다', async () => {
    signedIn();
    let n = 0;
    const api = fakeApi({
      [`GET /v1/tools/diseases?q=${enc('고혈압')}&page=1`]: () =>
        ++n === 1
          ? [502, { error: { code: 'internal_error', message: '서버 오류가 발생했습니다.' } }]
          : [200, { items: [{ code: 'I10', name: '본태성(일차성) 고혈압' }], total: 1 }],
    });
    renderApp('/tools/disease');
    fireEvent.change(await screen.findByLabelText('병명 또는 질병코드'), { target: { value: '고혈압' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('본태성(일차성) 고혈압')).toBeTruthy();
    expect(api.calls.filter((c) => c.key.includes('/tools/diseases')).length).toBe(2);
  });
  it('인증키 미설정(503)·연결 실패(502)는 알아볼 수 있는 문구', async () => {
    signedIn();
    fakeApi({
      [`GET /v1/tools/drugs?q=${enc('타이레놀')}&page=1`]: () => [503, { error: { code: 'internal_error', message: '서버 오류가 발생했습니다.' } }],
      [`GET /v1/tools/drugs?q=${enc('게보린')}&page=1`]: () => [502, { error: { code: 'internal_error', message: '서버 오류가 발생했습니다.' } }],
    });
    renderApp('/tools/drug');
    const box = await screen.findByLabelText('약 이름(제품명)');
    fireEvent.change(box, { target: { value: '타이레놀' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/공공데이터포털 인증키 등록/);
    fireEvent.change(box, { target: { value: '게보린' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText(/검색 서비스에 연결하지 못했습니다/)).toBeTruthy();
  });
  it('약은 이름·업체를 보이고 펼치면 효능·주의사항, 빈 항목은 숨긴다', async () => {
    signedIn();
    const drug = { itemSeq: '1', name: '가짜정', company: '가짜제약', efficacy: '두통', usage: '1정', warning: '', caution: '졸릴 수 있음', interaction: '', sideEffect: '', storage: '' };
    fakeApi({ [`GET /v1/tools/drugs?q=${enc('가짜')}&page=1`]: () => [200, { items: [drug], total: 45 }] });
    renderApp('/tools/drug');
    fireEvent.change(await screen.findByLabelText('약 이름(제품명)'), { target: { value: '가짜' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('가짜정')).toBeTruthy();
    expect(screen.getByText('가짜제약')).toBeTruthy();
    expect(screen.getByText('졸릴 수 있음')).toBeTruthy();
    expect(screen.queryByText('보관법')).toBeNull();
    expect(screen.getByText('1 / 3')).toBeTruthy();
  });
});

describe('간병인 찾기', () => {
  it('메뉴에서 열리고 준비 중 안내', async () => {
    signedIn();
    fakeApi({});
    renderApp('/tools/caregiver');
    expect(await screen.findByRole('heading', { level: 1, name: '간병인 찾기' })).toBeTruthy();
    expect(screen.getByText(/간병인 찾기 서비스를 준비하고 있습니다/)).toBeTruthy();
  });
});
