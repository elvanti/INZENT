// @vitest-environment jsdom
// 도구: 단리 계산기·질병코드 검색·약 검색·병원 찾기·약국 찾기·간병인 찾기(자리)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fakeApi, renderApp, signedIn } from './app-harness';
import { SimpleInterestPage } from '../src/features/simple-interest';
import { atcClassName } from '../src/features/reference-search/model/atc';
import { dataStatusText, pageCount } from '../src/features/reference-search/model/search';
import {
  distanceText,
  homepageHref,
  openedText,
  telHref,
  toArgs,
  todayStatus,
  EMPTY_FILTER,
} from '../src/features/reference-search/model/facility';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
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
      [`GET /v1/tools/diseases?q=${enc('고혈압')}&page=1`]: () => [200, { items: [{ code: 'I10', name: '본태성(일차성) 고혈압', aliases: '가짜 다른 이름' }], total: 1 }],
    });
    renderApp('/tools/disease');
    const box = await screen.findByLabelText('병명 또는 질병코드');
    fireEvent.change(box, { target: { value: '고혈압' } });
    expect(api.calls.some((c) => c.key.includes('/tools/diseases'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('본태성(일차성) 고혈압')).toBeTruthy();
    expect(screen.getByText('I10')).toBeTruthy();
    expect(screen.getByText('다른 이름: 가짜 다른 이름')).toBeTruthy();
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
  it('검색 자료를 아직 넣지 않았으면(503) 알아볼 수 있는 문구', async () => {
    signedIn();
    fakeApi({
      [`GET /v1/tools/drugs?q=${enc('타이레놀')}&page=1`]: () => [503, { error: { code: 'internal_error', message: '서버 오류가 발생했습니다.' } }],
    });
    renderApp('/tools/drug');
    fireEvent.change(await screen.findByLabelText('약 이름(제품명)'), { target: { value: '타이레놀' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/검색 자료가 아직 준비되지 않았습니다/);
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
  it('제품 목록으로 찾은 약: 전문/일반·제형 배지, 설명이 없는 약은 안내 문구', async () => {
    signedIn();
    const empty = { efficacy: '', usage: '', warning: '', caution: '', interaction: '', sideEffect: '', storage: '' };
    fakeApi({
      [`GET /v1/tools/drugs?q=${enc('가짜')}&page=1`]: () => [
        200,
        {
          items: [
            { itemSeq: 'P1', name: '가짜처방정', company: '가짜제약', rxType: '전문의약품', form: '정', atc: 'C09DA01', ...empty },
            { itemSeq: 'P2', name: '가짜한약재', company: '가짜제약', rxType: '', form: '', atc: '', ...empty },
          ],
          total: 2,
        },
      ],
    });
    renderApp('/tools/drug');
    fireEvent.change(await screen.findByLabelText('약 이름(제품명)'), { target: { value: '가짜' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('가짜처방정')).toBeTruthy();
    expect(screen.getByText('전문의약품')).toBeTruthy();
    expect(screen.getByText('정')).toBeTruthy();
    expect(screen.getAllByText(/효능·사용법 설명이 없는 약입니다/)).toHaveLength(2);
    expect(screen.getByText('혈압약(ARB 복합)').getAttribute('title')).toMatch(/ATC C09DA01/);
    expect(screen.getAllByText(/혈압약|해열|진통/)).toHaveLength(1); // ATC 가 없는 약은 배지가 없다
  });
  it('ATC 약효 분류: 3단계 → 2단계 → 1단계 순으로 찾고, 모양이 틀리면 없음', () => {
    expect(atcClassName('N02BE01')).toBe('해열·진통제');
    expect(atcClassName('r05x')).toBe('종합감기약');
    expect(atcClassName('A05')).toBe('간·담즙 치료제');
    expect(atcClassName('A10BA02')).toBe('당뇨약(인슐린 제외)'); // 먹는 약만이 아니다(GLP-1 주사 포함)
    expect(atcClassName('J02AC01')).toBe('전신용 항진균제');
    expect(atcClassName('A16AX01')).toBe('기타 소화기·대사 약');
    expect(atcClassName('V99ZZ')).toBe('기타 약');
    expect(['', 'X', '12345', undefined].map(atcClassName)).toEqual([null, null, null, null]);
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
    distance: null,
    detail: null,
    transit: [],
    specialties: [],
    subjects: [],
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
  it('세부정보: 오늘 진료시간·지금 진료 중(한국 시각), 전문병원·응급실 배지, 펼치면 요일별 시간·휴진·주차·교통', async () => {
    // 2026-12-14(월) 10:00 한국 시각. Date 만 흉내 내고 타이머는 그대로 둔다(응답 대기)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T01:00:00Z'));
    try {
      signedIn();
      const week = [null, ...Array.from({ length: 5 }, () => ({ open: '0900', close: '1800' })), { open: '0900', close: '0930' }];
      fakeApi({
        [`GET /v1/tools/hospitals?name=${enc('가짜')}&page=1`]: () => [
          200,
          {
            items: [
              {
                ...hospital,
                detail: {
                  hours: week,
                  lunch: '13:00~14:00',
                  lunchSat: '',
                  reception: '',
                  receptionSat: '',
                  closedSun: '전부 휴진',
                  closedHoliday: '휴진',
                  emergencyDay: true,
                  emergencyNight: false,
                  emergencyPhone: '02-111-1111',
                  parkingSpaces: 30,
                  parkingFee: 'free',
                  parkingNote: '',
                  place: '가짜역 2번 출구',
                },
                transit: [{ mode: '지하철', route: '2호선', stop: '가짜역', direction: '', distance: '100m', note: '' }],
                specialties: ['척추'],
                subjects: [
                  { name: '내과', specialists: null },
                  { name: '정형외과', specialists: 2 },
                ],
              },
              { ...hospital, id: 'H2', name: '자료없는의원', homepage: '', phone: '' },
            ],
            total: 2,
          },
        ],
      });
      renderApp('/tools/hospital');
      fireEvent.change(await screen.findByLabelText('병원 이름'), { target: { value: '가짜' } });
      fireEvent.click(screen.getByRole('button', { name: '찾기' }));
      expect(await screen.findByText('오늘 09:00–18:00 · 지금 진료 중')).toBeTruthy();
      expect(screen.getByText('척추 전문병원')).toBeTruthy();
      expect(screen.getByText('내과, 정형외과(전문의 2)')).toBeTruthy();
      expect(screen.getByText('응급실', { selector: 'span' })).toBeTruthy();
      expect(screen.getAllByText('진료시간·찾아가는 길')).toHaveLength(1); // 자료가 없는 기관은 펼침이 없다
      expect(screen.getByText('토요일').nextSibling?.textContent).toBe('09:00–09:30');
      expect(screen.getByText('일요일', { selector: 'dt' }).nextSibling?.textContent).toBe('정보 없음');
      expect(screen.getByText('일요일 안내').nextSibling?.textContent).toBe('전부 휴진');
      expect(screen.getByText('30대 · 무료')).toBeTruthy();
      expect(screen.getByText('지하철 2호선 · 가짜역 하차 · 100m')).toBeTruthy();
      expect(screen.getByRole('link', { name: '02-111-1111' }).getAttribute('href')).toBe('tel:021111111');
    } finally {
      vi.useRealTimers();
    }
  });
  it('약국: 종별·진료과목 칸이 없고 읍면동으로 찾는다, 없으면 안내, 자료 미준비(503)는 알아볼 수 있는 문구', async () => {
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
    expect((await screen.findByRole('alert')).textContent).toMatch(/검색 자료가 아직 준비되지 않았습니다/);
  });
  /** navigator.geolocation 흉내: ok 면 그 좌표, 아니면 그 오류 코드(1 = 권한 거부) */
  const geo = (r: { lat: number; lng: number } | { code: number }) => {
    const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>((ok, fail) =>
      'code' in r
        ? fail!({ code: r.code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: '' } as GeolocationPositionError)
        : ok({ coords: { latitude: r.lat, longitude: r.lng } } as GeolocationPosition),
    );
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition } }));
    return getCurrentPosition;
  };
  it('내 주변: 위치(소수 넷째 자리로 줄임)·반경과 적어 둔 진료과목으로 찾고, 거리를 보인다. 시도·읍면동은 빼고 보낸다', async () => {
    signedIn();
    const pos = geo({ lat: 37.123456, lng: 127.987654 });
    const api = fakeApi({
      [`GET /v1/tools/hospitals?lat=37.1235&lng=127.9877&radius=3000&page=1&dept=05`]: () => [
        200,
        { items: [{ ...hospital, distance: 1234 }, { ...hospital, id: 'H2', name: '가까운의원', distance: 350 }], total: 2 },
      ],
    });
    renderApp('/tools/hospital');
    fireEvent.change(await screen.findByLabelText('읍면동'), { target: { value: '가짜동' } });
    fireEvent.change(screen.getByLabelText('진료과목'), { target: { value: '05' } });
    fireEvent.change(screen.getByLabelText('내 주변 반경'), { target: { value: '3000' } });
    fireEvent.click(screen.getByRole('button', { name: '내 주변 찾기' }));
    expect(await screen.findByText('내 위치 3km 안 2곳')).toBeTruthy();
    expect(screen.getByText('1.2km')).toBeTruthy();
    expect(screen.getByText('350m')).toBeTruthy();
    expect(pos.mock.calls[0]![2]).toMatchObject({ enableHighAccuracy: false });
    expect(api.calls.filter((c) => c.key.includes('/tools/hospitals'))).toHaveLength(1); // 읍면동(가짜동)은 보내지 않았다
  });
  it('내 주변: 위치 권한을 거부하면 지역으로 찾으라는 안내, 검색은 하지 않는다', async () => {
    signedIn();
    geo({ code: 1 });
    const api = fakeApi({});
    renderApp('/tools/pharmacy');
    fireEvent.click(await screen.findByRole('button', { name: '내 주변 찾기' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/위치 사용이 허용되지 않았습니다/);
    expect(api.calls.filter((c) => c.key.includes('/tools/pharmacies'))).toEqual([]);
  });
  it('내 주변: 위치를 기다리는 사이 지역으로 찾았으면 늦게 온 위치로 덮어쓰지 않는다', async () => {
    signedIn();
    let give: (p: GeolocationPosition) => void = () => {};
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator), {
        geolocation: { getCurrentPosition: (ok: (p: GeolocationPosition) => void) => (give = ok) },
      }),
    );
    const api = fakeApi({
      'GET /v1/tools/hospitals?sido=210000&page=1': () => [200, { items: [hospital], total: 1 }],
    });
    renderApp('/tools/hospital');
    fireEvent.click(await screen.findByRole('button', { name: '내 주변 찾기' }));
    fireEvent.change(screen.getByLabelText('시도'), { target: { value: '210000' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText(hospital.name)).toBeTruthy();
    give({ coords: { latitude: 37.5, longitude: 127 } } as GeolocationPosition);
    await new Promise((r) => setTimeout(r, 50));
    expect(api.calls.filter((c) => c.key.includes('lat='))).toEqual([]);
    expect(screen.getByText(hospital.name)).toBeTruthy();
  });
  it('쪽 수는 서버가 받는 100쪽까지만', () => {
    expect([0, 20, 21, 1_999, 2_000, 50_000].map(pageCount)).toEqual([1, 1, 2, 100, 100, 100]);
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
    expect(toArgs({ ...EMPTY_FILTER, near: { lat: 37.5, lng: 127, radius: 500 } }, 1)).toEqual({ page: 1, lat: 37.5, lng: 127, radius: 500 });
    expect([0, 999, 1000, 1234, 12_345].map(distanceText)).toEqual(['0m', '999m', '1km', '1.2km', '12km']);
  });
});

describe('진료시간 판정', () => {
  it('자정을 넘는 진료(월 2200–0200)는 월 22:30·화 01:00 모두 진료 중, 화 03:00 은 아니다', () => {
    const hours = [null, { open: '2200', close: '0200' }, null, null, null, null, null];
    // 2026-12-14 는 월요일. 한국 시각 = UTC + 9
    expect(todayStatus(hours, new Date('2026-12-14T13:30:00Z'))).toEqual({
      text: '오늘 22:00–02:00 · 지금 진료 중',
      open: true,
    });
    expect(todayStatus(hours, new Date('2026-12-14T16:00:00Z'))).toEqual({
      text: '어제부터 22:00–02:00 · 지금 진료 중',
      open: true,
    });
    expect(todayStatus(hours, new Date('2026-12-14T18:00:00Z'))?.open).toBe(false);
    expect(todayStatus(hours, new Date('2026-12-14T12:00:00Z'))).toEqual({ text: '오늘 22:00–02:00 · 진료 전', open: false });
  });
  it('같은 날 진료(0900–1800)는 그대로', () => {
    const day = { open: '0900', close: '1800' };
    const hours = [day, day, day, day, day, day, day];
    expect(todayStatus(hours, new Date('2026-12-14T01:00:00Z'))?.open).toBe(true);
    expect(todayStatus(hours, new Date('2026-12-14T10:00:00Z'))?.text).toBe('오늘 09:00–18:00 · 진료 끝');
  });
});

describe('검색 자료 상태', () => {
  const st = (dataset: string, source: string) => ({ dataset, source, importedAt: '2026-12-12T01:00:00Z', rowCount: 10_000 });
  it('원본 자료의 기준월·일을 모아 보이고, 아직 넣지 않은 자료가 있으면 안내', () => {
    const items = [
      st('hospital', 'facility-2026-09'),
      st('hospital_dept', 'dept-2026-09'),
      st('hira_detail', 'hira-2026-06'),
      st('disease', 'kcd-20260331'),
    ] as Parameters<typeof dataStatusText>[0];
    expect(dataStatusText(items, ['hospital', 'hospital_dept', 'hira_detail'])).toBe('자료 기준: 2026.06 · 2026.09 (심평원·식약처 공공데이터)');
    expect(dataStatusText(items, ['disease'])).toBe('자료 기준: 2026.03.31 (심평원·식약처 공공데이터)');
    expect(dataStatusText(items, ['pharmacy'])).toMatch(/아직 다 들어가지 않았습니다/);
  });
  it('약 검색 화면에 자료 기준이 보인다', async () => {
    signedIn();
    fakeApi({
      'GET /v1/tools/reference-status': () => [200, { items: [st('drug_product', 'drug-20261130')] }],
    });
    renderApp('/tools/drug');
    expect(await screen.findByText(/자료 기준: 2026\.11\.30/)).toBeTruthy();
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
