// @vitest-environment jsdom
// 도구: 단리 계산기·질병코드 검색·약 검색·병원 찾기·약국 찾기·간병인 찾기(자리)
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fakeApi, renderApp, signedIn } from './app-harness';
import { SimpleInterestPage } from '../src/features/simple-interest';
import { homepageHref, openedText, telHref, toArgs, EMPTY_FILTER } from '../src/features/reference-search/model/facility';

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

describe('병원·약국 찾기', () => {
  const hospital = {
    id: 'H1',
    name: '가짜의료원',
    kind: '종합병원',
    address: '서울특별시 가짜구 가짜로 1',
    phone: '02-0000-0000',
    homepage: 'http://hospital.example',
    postNo: '02053',
    openedOn: '20110309',
    doctors: 227,
  };
  it('병원: 이름·시도·종별·진료과목으로 찾고, 전화는 걸기 링크·홈페이지는 새 창·의사 수·개설일을 보인다', async () => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/tools/hospitals?name=${enc('가짜')}&sido=110000&page=1&kind=11&dept=05`]: () => [
        200,
        { items: [hospital, { ...hospital, id: 'H2', name: '위험한곳', homepage: 'javascript:alert(1)', doctors: null, phone: '' }], total: 41 },
      ],
    });
    renderApp('/tools/hospital');
    expect(await screen.findByRole('heading', { level: 1, name: '병원 찾기' })).toBeTruthy();
    const go = screen.getByRole('button', { name: '찾기' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true); // 이름·시도·읍면동이 없으면 못 찾는다
    fireEvent.change(screen.getByLabelText('종별'), { target: { value: '11' } });
    expect(go.disabled).toBe(true); // 종별만으로는 전국 목록이라 막는다
    fireEvent.change(screen.getByLabelText('병원 이름'), { target: { value: ' 가짜 ' } });
    fireEvent.change(screen.getByLabelText('시도'), { target: { value: '110000' } });
    fireEvent.change(screen.getByLabelText('진료과목'), { target: { value: '05' } });
    fireEvent.click(go);
    expect(await screen.findByText('가짜의료원')).toBeTruthy();
    expect(screen.getByText('검색 결과 41곳')).toBeTruthy();
    expect(screen.getByRole('link', { name: '02-0000-0000' }).getAttribute('href')).toBe('tel:0200000000');
    const home = screen.getByRole('link', { name: 'http://hospital.example' });
    expect(home.getAttribute('target')).toBe('_blank');
    expect(home.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('227명')).toBeTruthy();
    expect(screen.getAllByText('2011.03.09')).toHaveLength(2);
    expect(screen.queryByText('javascript:alert(1)')).toBeNull(); // http(s) 가 아닌 주소는 보이지 않는다
    expect(screen.getByText('1 / 3')).toBeTruthy();
    expect(api.calls.filter((c) => c.key.includes('/tools/hospitals')).length).toBe(1);
  });
  it('약국: 종별·진료과목 칸이 없고 읍면동으로 찾는다, 없으면 안내, 인증키 미설정(503)은 알아볼 수 있는 문구', async () => {
    signedIn();
    fakeApi({
      [`GET /v1/tools/pharmacies?emdong=${enc('가짜동')}&page=1`]: () => [200, { items: [], total: 0 }],
      [`GET /v1/tools/pharmacies?sido=110000&page=1`]: () => [503, { error: { code: 'internal_error', message: '서버 오류가 발생했습니다.' } }],
    });
    renderApp('/tools/pharmacy');
    expect(await screen.findByRole('heading', { level: 1, name: '약국 찾기' })).toBeTruthy();
    expect(screen.queryByLabelText('종별')).toBeNull();
    expect(screen.queryByLabelText('진료과목')).toBeNull();
    fireEvent.change(screen.getByLabelText('읍면동'), { target: { value: '가짜동' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText(/조건에 맞는 약국이 없습니다/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('읍면동'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('시도'), { target: { value: '110000' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/공공데이터포털 인증키 등록/);
  });
  it('표시 손질: 홈페이지는 http(s)·www 만, 개설일·전화 링크, 빈 조건은 빼고 넘긴다', () => {
    expect(homepageHref('https://a.example/x')).toBe('https://a.example/x');
    expect(homepageHref('www.a.example')).toBe('http://www.a.example');
    expect(['javascript:alert(1)', 'data:text/html,x', 'a b', ''].map(homepageHref)).toEqual([null, null, null, null]);
    expect(openedText('20110309')).toBe('2011.03.09');
    expect(openedText('')).toBe('');
    expect(telHref('02) 123-4567')).toBe('tel:021234567');
    expect(telHref('-')).toBeNull();
    expect(toArgs({ ...EMPTY_FILTER, name: ' 가 ', kind: '11' }, 2)).toEqual({ page: 2, name: '가', kind: '11' });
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
