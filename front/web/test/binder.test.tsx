// @vitest-environment jsdom
// 증권 바인더 속지(/binder): 템플릿만 고르고 고객·설계사 프로필이 자동으로 들어간다, 손으로 적는 칸 없음, 인쇄 제외, 빈 프로필 안내·연락처 넣기, CSP(인라인 style 없음)·스타일 누락 검사
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BINDER_TEMPLATE_KEYS, createBinderState, renderBinder } from '@inzent/shared';
import { bindProfile, companyOf, plannerProfile, profileGaps } from '../src/features/binder/model';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

const CU = '44444444-4444-4444-8444-444444444444';
const me = ME(T1, [{ tenantId: T1, tenantName: '강남지점', kind: 'org', role: 'planner' }]);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function server(phone: string | null = null, hold?: Promise<void>) {
  const s = { phone, patches: [] as unknown[] };
  const api = fakeApi({
    'GET /v1/me': () => [200, { ...me, user: { ...me.user, phone: s.phone }, legalPending: false }],
    'PATCH /v1/me/profile': async (b) => {
      if (hold) await hold;
      s.patches.push(b);
      s.phone = (b as { phone: string | null }).phone;
      return [200, { phone: s.phone }];
    },
    [`GET /v1/customers/${CU}`]: () => [200, { id: CU, name: '홍길동' }],
    'GET /v1/customers?q=%ED%99%8D&sort=name&limit=5&offset=0': () => [
      200,
      { items: [{ id: CU, name: '홍길동' }], total: 1 },
    ],
  });
  return { s, api };
}
const sheet = () => document.querySelector('[class*="sheet"]') as HTMLElement;
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
/** 속지에 들어가는 내용(dt → dd 글자) */
const bound = (label: string) => {
  const dl = document.querySelector('dl[aria-label="속지에 들어가는 내용"]') as HTMLElement;
  const dt = within(dl).getByText(label, { selector: 'dt' });
  return dt.nextElementSibling!.textContent;
};

describe('증권 바인더 속지', () => {
  it('고객 상세에서 열면 고객·설계사·소속(INZENT / 조직)이 들어가고, 인라인 style 없이 CSSOM 으로 색을 입힌다', async () => {
    signedIn(me);
    server('010-1234-5678');
    renderApp(`/binder?customer=${CU}`);
    await waitFor(() => expect(bound('고객')).toBe('홍길동'));
    await waitFor(() => expect(bound('연락처')).toBe('010-1234-5678'));
    expect(bound('담당 설계사')).toBe('김설계');
    expect(bound('이메일')).toBe('p@x.com');
    expect(bound('소속')).toBe('INZENT / 강남지점');
    // 손으로 적는 칸이 없다(템플릿 고르기만)
    expect(document.querySelectorAll('input[type="text"], input:not([type]), textarea')).toHaveLength(0);
    expect(screen.queryByRole('note')).toBeNull(); // 프로필이 다 있으면 안내 없음
    const s = sheet();
    expect(s.querySelectorAll('section.a4-page')).toHaveLength(9);
    expect(s.innerHTML).toContain('홍길동');
    expect(s.innerHTML).toContain('INZENT / 강남지점');
    expect(s.querySelector('[style]:not([data-style])')).toBeNull(); // 속성으로 들어간 인라인 style 없음
    const tinted = s.querySelector<HTMLElement>('[data-style*="background-color"]')!;
    expect(tinted.style.backgroundColor).not.toBe('');
    expect(s.style.getPropertyValue('--theme-outer')).not.toBe('');
  });

  it('검색으로 고객을 고르면 고객 이름이 들어가고, 템플릿을 바꿔도 프로필 값이 그대로 들어간다, 페이지를 인쇄에서 뺄 수 있다', async () => {
    signedIn(me);
    server();
    renderApp('/binder');
    await waitFor(() => expect(bound('담당 설계사')).toBe('김설계'));
    expect(bound('고객')).toBe('고객을 고르면 들어갑니다');
    fireEvent.change(field('고객 찾기'), { target: { value: '홍' } });
    fireEvent.click(await screen.findByRole('button', { name: '홍길동' }));
    await waitFor(() => expect(bound('고객')).toBe('홍길동'));
    await waitFor(() => expect(sheet().innerHTML).toContain('홍길동'));
    fireEvent.change(screen.getByLabelText('템플릿'), { target: { value: 'pet' } });
    await waitFor(() => expect(sheet().querySelector('[data-pet-field]')).not.toBeNull());
    expect(sheet().innerHTML).toContain('김설계');
    expect(sheet().innerHTML).toContain('홍길동');
    fireEvent.change(screen.getByLabelText('템플릿'), { target: { value: 'family' } });
    await waitFor(() => expect(sheet().querySelector('[data-pet-field]')).toBeNull());
    const first = within(sheet()).getAllByRole('button', { name: '인쇄 포함' })[0]!;
    fireEvent.click(first);
    await waitFor(() => expect(sheet().querySelectorAll('section.page-excluded')).toHaveLength(1));
    // 인쇄용 사본은 뺀 페이지 없이
    const copies = document.querySelectorAll('[class*="printCopy"] section.a4-page');
    expect(copies).toHaveLength(8);
  });

  it('프로필에 연락처가 없으면 안내하고, 내 연락처를 넣으면 PATCH /me/profile 뒤 속지에 바로 들어간다', async () => {
    signedIn(me);
    const { s } = server();
    renderApp('/binder');
    await waitFor(() => expect(bound('담당 설계사')).toBe('김설계'));
    expect(bound('연락처')).toBe('비어 있음');
    expect((await screen.findByRole('note')).textContent).toContain('내 정보에 비어 있는 항목(연락처)');
    fireEvent.click(screen.getByRole('button', { name: '내 연락처 넣기' }));
    fireEvent.change(field('내 연락처'), { target: { value: '010-9999-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(s.patches).toEqual([{ phone: '010-9999-0000' }]));
    await waitFor(() => expect(bound('연락처')).toBe('010-9999-0000'));
    expect(sheet().innerHTML).toContain('010-9999-0000');
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.queryByLabelText('내 연락처')).toBeNull();
    expect(screen.getByRole('button', { name: '내 연락처 바꾸기' })).toBeTruthy();
  });

  it('연락처 저장을 기다리는 동안은 고치거나 취소하지 못한다(늦게 온 성공이 새 편집을 닫지 않게)', async () => {
    signedIn(me);
    let release: () => void = () => {};
    server(null, new Promise<void>((r) => (release = r)));
    renderApp('/binder');
    fireEvent.click(await screen.findByRole('button', { name: '내 연락처 넣기' }));
    fireEvent.change(field('내 연락처'), { target: { value: '010-9999-0000' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect((field('내 연락처') as HTMLInputElement).disabled).toBe(true));
    expect((screen.getByRole('button', { name: '취소' }) as HTMLButtonElement).disabled).toBe(true);
    release();
    await waitFor(() => expect(screen.getByRole('button', { name: '내 연락처 바꾸기' })).toBeTruthy());
  });

  it('펫 템플릿: 정보 칸을 속지에서 바로 적으면 인쇄본에 들어가고(커서를 잃지 않게 미리보기는 다시 그리지 않는다), 사진을 넣는다', async () => {
    signedIn(me);
    server();
    renderApp('/binder');
    fireEvent.change(await screen.findByLabelText('템플릿'), { target: { value: 'pet' } });
    await waitFor(() => expect(sheet().querySelector('[data-pet-field]')).not.toBeNull());
    const name = sheet().querySelector<HTMLElement>('[data-pet-field]')!;
    name.textContent = '초코';
    fireEvent.input(name);
    await waitFor(() => expect(document.querySelector('[class*="printCopy"]')!.innerHTML).toContain('초코'));
    expect(sheet().querySelector('[data-pet-field]')).toBe(name); // 같은 요소 그대로(다시 그리지 않음)
    const memo = sheet().querySelector<HTMLElement>('[data-pet-memo]')!;
    memo.textContent = '닭고기 알레르기';
    fireEvent.input(memo);
    await waitFor(() => expect(document.querySelector('[class*="printCopy"]')!.innerHTML).toContain('닭고기 알레르기'));

    const input = screen.getByLabelText('반려동물 사진') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText(/사진은 JPG·PNG/)).toBeTruthy();
    fireEvent.change(input, { target: { files: [new File([new Uint8Array([137, 80, 78, 71])], 'a.png', { type: 'image/png' })] } });
    await waitFor(() => expect(sheet().querySelector('img[alt="반려동물 사진"]')?.getAttribute('src')).toMatch(/^data:image\/png;base64,/));
    expect(sheet().querySelector('[data-pet-field]')!.textContent).toBe('초코'); // 사진을 넣어 다시 그려도 적은 값은 남는다
  });
});

describe('속지 스타일시트', () => {
  it('렌더러가 쓰는 클래스마다 규칙이 있다(Tailwind 없이 그려진다)', () => {
    const css = readFileSync('front/web/src/features/binder/components/BinderSheet.module.css', 'utf8');
    const used = new Set<string>();
    for (const t of BINDER_TEMPLATE_KEYS)
      for (const s of [createBinderState(t), { ...createBinderState(t), excludedPages: [0], petPhoto: 'data:image/png;base64,AA==' }])
        for (const m of renderBinder(s).matchAll(/class="([^"]*)"/g)) for (const c of m[1]!.split(/\s+/)) if (c) used.add(c);
    const missing = [...used].filter((c) => !css.includes(`.${c.replace(/[^a-zA-Z0-9_-]/g, '\\$&')}`));
    expect(missing).toEqual([]);
  });

  it('소속: 여럿이 쓰는 조직만 조직 이름을 붙인다', () => {
    expect(companyOf({ tenantName: '강남지점', kind: 'org' })).toBe('INZENT / 강남지점');
    expect(companyOf({ tenantName: '김설계', kind: 'solo' })).toBe('INZENT');
    expect(companyOf(null)).toBe('INZENT');
  });

  it('프로필 바인딩: 직책이 있으면 이름 뒤에 붙고, 빈 값은 빈 칸과 안내 항목이 된다', () => {
    const full = plannerProfile(
      { name: ' 김설계 ', title: '팀장', email: 'p@x.com', phone: '010-1' },
      { tenantName: '강남지점', kind: 'org' },
    );
    expect(bindProfile('홍길동', full)).toEqual({
      customerName: '홍길동',
      plannerName: '김설계 팀장',
      phone: '010-1',
      faxOrEmail: 'p@x.com',
      companyName: 'INZENT / 강남지점',
    });
    expect(profileGaps(full)).toEqual([]);
    const empty = plannerProfile(null, null);
    expect(bindProfile(null, empty)).toEqual({
      customerName: '',
      plannerName: '',
      phone: '',
      faxOrEmail: '',
      companyName: 'INZENT',
    });
    expect(profileGaps(empty)).toEqual(['name', 'phone', 'email']);
  });
});
