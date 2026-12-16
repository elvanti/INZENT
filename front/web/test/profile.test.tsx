// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link } from 'react-router';
import { PlannerCardPage } from '../src/features/profile/PlannerCardPage';
import { ME, T1, fakeApi, renderApp, signedIn, signedOut } from './app-harness';

// 내 페이지 > 프로필·명함(0079): 기본 정보·전문 분야·약력 저장, 명함 링크, 보험사별 사번, 공개 명함(/card/:slug)
const planner = () => signedIn(ME(T1, [{ tenantId: T1, tenantName: '김설계 사무소', kind: 'personal', role: 'planner' }]));
const SLUG = 'AbCdEfGhIjKlMnOpQrStUv';
const profile = (over = {}) => ({
  name: '김설계',
  email: 'p@x.com',
  orgName: '김설계 사무소',
  teamName: null,
  title: null,
  phone: null,
  fax: null,
  officeAddress: null,
  intro: null,
  specialties: [] as string[],
  careers: [] as { year: number; text: string }[],
  photo: null,
  cardSlug: null as string | null,
  insurerCodes: [] as object[],
  ...over,
});
// 내 페이지 머리 요약이 늘 부르는 재료
const SUMMARY = {
  'GET /v1/schedule/sources?from=2026-11-14&to=2027-01-13': () => [200, { customers: [], policies: [], consultations: [] }] as [number, unknown],
  'GET /v1/performance?month=2026-12': () =>
    [200, { members: [], teams: [], assignedPlannerIds: [], contracts: [], targets: [], team: null }] as [number, unknown],
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('프로필·명함(0079)', () => {
  it('기본 정보·전문 분야·약력을 한 번에 저장하고, 이름·이메일은 계정 것을 보여 주기만 한다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T01:00:00Z'));
    planner();
    let cur = profile();
    const api = fakeApi({
      ...SUMMARY,
      'GET /v1/me/planner-profile': () => [200, cur],
      'PUT /v1/me/planner-profile': (b) => {
        cur = { ...cur, ...(b as object) };
        return [200, cur];
      },
    });
    renderApp('/my?tab=profile');
    expect(((await screen.findByLabelText('이름')) as HTMLInputElement).readOnly).toBe(true);
    type('나만의 타이틀', '보험심사평가사 1급');
    type('명함 휴대폰', '010-1234-5678');
    type('팩스 번호', '0504-263-0000');
    type('사무실 주소', '서울 예시구 예시로 1');
    type('고객용 한 줄 소개', '꼼꼼하게 챙깁니다');
    expect(screen.getByText('9 / 60자')).toBeTruthy();
    type('분야 키워드', '실손 청구');
    fireEvent.click(within(screen.getByRole('region', { name: '전문 분야' })).getByRole('button', { name: '추가' }));
    expect(within(screen.getByRole('list', { name: '전문 분야 목록' })).getByText('실손 청구')).toBeTruthy();
    // 연도 없이 약력을 넣으면 막는다
    type('약력 내용', 'MDRT 달성');
    fireEvent.click(within(screen.getByRole('region', { name: '주요 약력' })).getByRole('button', { name: '추가' }));
    expect(await screen.findByText('약력은 연도(4자리)와 내용을 같이 넣어 주세요.')).toBeTruthy();
    type('연도', '2024년');
    fireEvent.click(within(screen.getByRole('region', { name: '주요 약력' })).getByRole('button', { name: '추가' }));
    expect(within(screen.getByRole('list', { name: '약력 목록' })).getByText('MDRT 달성')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '변경사항 저장' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.key === 'PUT /v1/me/planner-profile')?.body).toEqual({
        title: '보험심사평가사 1급',
        phone: '010-1234-5678',
        fax: '0504-263-0000',
        officeAddress: '서울 예시구 예시로 1',
        intro: '꼼꼼하게 챙깁니다',
        specialties: ['실손 청구'],
        careers: [{ year: 2024, text: 'MDRT 달성' }],
      }),
    );
    expect(await screen.findByText('저장했습니다. 명함에도 바로 보입니다.')).toBeTruthy();
    // 미리보기 명함에 바로 나온다
    const card = await screen.findByRole('article', { name: '김설계 명함' });
    expect(await within(card).findByText('보험심사평가사 1급')).toBeTruthy();
    expect(within(card).getByText('“꼼꼼하게 챙깁니다”')).toBeTruthy();
  });

  it('명함 링크를 만들면 /card/:slug 링크와 보내기가 보이고, 닫을 수 있다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T01:00:00Z'));
    planner();
    let cur = profile({ phone: '01012345678' });
    const api = fakeApi({
      ...SUMMARY,
      'GET /v1/me/planner-profile': () => [200, cur],
      'POST /v1/me/planner-profile/card': (b) => {
        cur = { ...cur, cardSlug: (b as { enabled: boolean }).enabled ? SLUG : null };
        return [200, { cardSlug: cur.cardSlug }];
      },
    });
    renderApp('/my?tab=profile');
    fireEvent.click(await screen.findByRole('button', { name: '명함 링크 만들기' }));
    expect(await screen.findByText(`${location.origin}/card/${SLUG}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '명함 닫기' }));
    expect(await screen.findByRole('button', { name: '명함 링크 만들기' })).toBeTruthy();
    expect(api.calls.filter((c) => c.key === 'POST /v1/me/planner-profile/card').map((c) => c.body)).toEqual([
      { enabled: true },
      { enabled: false },
    ]);
  });

  it('보험사별 사번: 업권·보험사를 골라 넣고, 이미 넣은 보험사는 고를 수 없으며, 고치고 지운다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T01:00:00Z'));
    planner();
    const codes = [{ insurerId: 1, insurerName: '가나생명', lines: ['life', 'dental'], code: '20528925' }];
    const api = fakeApi({
      ...SUMMARY,
      'GET /v1/me/planner-profile': () => [200, profile({ insurerCodes: codes })],
      'GET /v1/insurers?line=life': () => [
        200,
        {
          items: [
            { id: 1, code: 'ga', name: '가나생명', shortName: '가나', faxAvailable: false, supportsGroupInsurance: false, claimFaxMode: 'unknown', callCenterPhone: null },
            { id: 3, code: 'ma', name: '마바생명', shortName: '마바', faxAvailable: false, supportsGroupInsurance: false, claimFaxMode: 'unknown', callCenterPhone: null },
          ],
        },
      ],
      'PUT /v1/me/insurer-codes/3': () => [204, null],
      'PUT /v1/me/insurer-codes/1': () => [204, null],
      'DELETE /v1/me/insurer-codes/1': () => [204, null],
    });
    renderApp('/my?tab=profile');
    const card = await screen.findByRole('listitem', { name: '가나생명 사번' });
    // 업권은 한국어 이름으로(영어 코드 dental 이 그대로 나오던 것)
    expect(within(card).getByText('생명보험')).toBeTruthy();
    expect(within(card).getByText('치아보험')).toBeTruthy();
    expect(within(card).getByText('20528925')).toBeTruthy();
    const select = screen.getByLabelText('보험사') as HTMLSelectElement;
    await waitFor(() => expect(select.querySelectorAll('option')).toHaveLength(3));
    expect((select.querySelector('option[value="1"]') as HTMLOptionElement).disabled).toBe(true);
    fireEvent.change(select, { target: { value: '3' } });
    type('사번', 'A-77');
    fireEvent.click(within(screen.getByRole('region', { name: '보험사별 사번' })).getByRole('button', { name: '추가' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === 'PUT /v1/me/insurer-codes/3')?.body).toEqual({ code: 'A-77' }));
    fireEvent.click(within(card).getByRole('button', { name: '가나생명 사번 고치기' }));
    type('가나생명 새 사번', '20528926');
    fireEvent.click(within(card).getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === 'PUT /v1/me/insurer-codes/1')?.body).toEqual({ code: '20528926' }));
    fireEvent.click(within(card).getByRole('button', { name: '가나생명 사번 지우기' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'DELETE /v1/me/insurer-codes/1')).toBe(true));
  });

  it('공개 명함은 로그인 없이 연락처·전문 분야·약력을 보이고, 닫힌 링크는 안내한다', async () => {
    signedOut();
    const api = fakeApi({
      [`GET /v1/public/cards/${SLUG}`]: () => [
        200,
        {
          ...profile({ title: '보험 전문가', phone: '01012345678', fax: '05042630000', officeAddress: '서울 예시구 1', intro: '잘 챙깁니다', specialties: ['실손'], careers: [{ year: 2024, text: '예시 수상' }] }),
          cardSlug: undefined,
          insurerCodes: undefined,
        },
      ],
    });
    renderApp(`/card/${SLUG}`);
    const card = await screen.findByRole('article', { name: '김설계 명함' });
    expect(within(card).getByRole('link', { name: '전화' }).getAttribute('href')).toBe('tel:01012345678');
    expect(within(card).getByRole('link', { name: '이메일' }).getAttribute('href')).toBe('mailto:p@x.com');
    expect(within(card).getByText('010-1234-5678')).toBeTruthy();
    expect(within(card).getByText('0504-263-0000')).toBeTruthy();
    expect(within(card).getByText('실손')).toBeTruthy();
    expect(within(card).getByText('예시 수상')).toBeTruthy();
    // 조직 이름이 설계사 이름과 다르면 보인다
    expect(within(card).getByText('김설계 사무소')).toBeTruthy();
    // 로그인 토큰 없이 부른다
    expect(api.calls.every((c) => c.auth === null)).toBe(true);
    cleanup();
    fakeApi({});
    renderApp('/card/ZZZZZZZZZZZZZZZZZZZZZZ');
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
  it('개인 사무소(조직 이름 = 설계사 이름)는 명함에 이름을 되풀이하지 않는다', async () => {
    signedOut();
    fakeApi({ [`GET /v1/public/cards/${SLUG}`]: () => [200, { ...profile({ orgName: '김설계' }), cardSlug: undefined, insurerCodes: undefined }] });
    renderApp(`/card/${SLUG}`);
    const card = await screen.findByRole('article', { name: '김설계 명함' });
    expect(within(card).getAllByText('김설계')).toHaveLength(1);
  });
});

it('같은 탭에서 닫힌 명함으로 이동하면 이전 명함을 숨긴다', async () => {
  const other = 'ZZZZZZZZZZZZZZZZZZZZZZ';
  const api = fakeApi({
    ['GET /v1/public/cards/' + SLUG]: () => [200, profile()],
    ['GET /v1/public/cards/' + other]: () => [404, { error: { code: 'not_found', message: '닫힌 링크입니다.' } }],
  });
  render(
    <MemoryRouter initialEntries={['/card/' + SLUG]}>
      <Link to={'/card/' + other}>이동</Link>
      <Routes>
        <Route path="/card/:slug" element={<PlannerCardPage />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('article');
  fireEvent.click(screen.getByText('이동'));
  await waitFor(() => expect(api.calls.length).toBe(2));
  await screen.findByRole('alert');
  expect(Boolean(screen.queryByRole('article'))).toBe(false);
});
