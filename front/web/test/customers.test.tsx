// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ToastProvider } from '@yuzu/ui';
import { templatesRoute } from './claim-templates';
import { LinkButton } from '../src/features/unclaimed';
import { generatedApi } from '../src/platform/api/generated';
import '../src/features/sales/api';
import { baseApi } from '../src/platform/api/baseApi';
import { store } from '../src/state/store';
import { encryptFieldsForRecipients, keystore } from '../src/platform/keystore';
import { sessionActions } from '../src/state/sessionSlice';
import { importCustomers } from '../src/features/customers/flows';
import { buildImportReport, ENC_FIELD_TYPE_IDS } from '@yuzu/shared';
import { ME, T1, T2, fakeApi, renderApp, signedIn } from './app-harness';

// TASK-042(웹): 고객 목록·검색·등록(중복 후보)·상세·삭제. 진료 메모·계좌는 평문 칸(0054), 옛 암호문은 키가 있는 기기에서 열 때 옮긴다
const USER = '33333333-3333-4333-8333-333333333333';
const DEV = '44444444-4444-4444-8444-444444444444';
const C1 = '55555555-5555-4555-8555-555555555555';
const NOTE = '2026-01 요추 염좌 진단, 물리치료 6회';
const detail = (over = {}) => ({
  id: C1, ownerUserId: USER, createdByUserId: USER, customerType: 'managed', name: '홍길동', phone: '01012345678', birthDate: '1990-01-01', gender: 'M',
  rrnMasked: '900101-1******', jobCode: null, jobText: '회사원', workplaceName: null, homeAddress: '서울', homeAddressDetail: null, officeAddress: null,
  officeAddressDetail: null, isDriver: true, memo: null, medicalNote: null, medicalNoteLegacy: false, createdVia: 'manual', version: 1, updatedAt: '2026-11-19T00:00:00Z', ...over,
});
const fresh = () => ({ ...ME(T1), security: { totpEnabled: true, keySetupDoneAt: 'x', sessionDeviceId: DEV, mfaAt: Math.floor(Date.now() / 1000) } });
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(async () => {
  await keystore.forget(USER);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('고객 목록·등록', () => {
  // 시안 08 고객 목록-03(2026-12-26): 개요 API 로 조회 상태·다음 상담·할 일까지 한 줄에
  const overviewRow = (over = {}) => ({
    ...detail(),
    lookup: { state: 'none', expiresAt: null, submittedAt: null },
    nextConsultAt: null,
    openClaim: null,
    ...over,
  });
  const LIST = 'GET /v1/customers/overview?sort=next&limit=20&offset=0';

  it('목록은 전화 가림·생년월일·성별, 조회 상태 배지와 할 일, 검색어로 다시 조회', async () => {
    signedIn();
    const api = fakeApi({
      [LIST]: () => [200, { items: [overviewRow()], total: 1 }],
      'GET /v1/customers/overview?q=%ED%99%8D&sort=next&limit=20&offset=0': () => [200, { items: [], total: 0 }],
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
    });
    renderApp('/customers');
    const list = await screen.findByRole('table', { name: '고객 목록' });
    expect(within(list).getByText('1990.01.01 · 남성')).toBeTruthy();
    expect(within(list).getByText('010-****-5678')).toBeTruthy();
    expect(list.textContent).not.toContain('12345678');
    expect(within(list).getByText('링크 보내기 전')).toBeTruthy();
    expect(within(list).getByText('조회 링크를 보내 주세요')).toBeTruthy();
    expect(screen.getByText(/1명 중 1~1/)).toBeTruthy();
    // 시안: 지금 정렬한 칸(다음 상담)에만 화살표, 다른 정렬 칸은 글자만(누르면 정렬은 그대로)
    expect(within(list).getByRole('button', { name: '다음 상담순 정렬' }).querySelector('svg')).toBeTruthy();
    expect(within(list).getByRole('button', { name: '고객순 정렬' }).querySelector('svg')).toBeNull();
    type('이름·전화번호 검색', '홍');
    fireEvent.click(screen.getByRole('button', { name: '검색' }));
    expect(await screen.findByText("'홍'에 맞는 고객이 없습니다.")).toBeTruthy();
    expect(api.calls.map((c) => c.key)).toContain('GET /v1/customers/overview?q=%ED%99%8D&sort=next&limit=20&offset=0');
  });

  it('조회 상태·다음 상담으로 걸러 보고, 표 머리로 이름순 정렬하면 첫 쪽부터 다시 조회, 엑셀 일괄 등록 버튼이 있다', async () => {
    signedIn();
    const api = fakeApi({
      [LIST]: () => [200, { items: [overviewRow()], total: 1 }],
      'GET /v1/customers/overview?lookup=arrived&sort=next&limit=20&offset=0': () => [200, { items: [], total: 0 }],
      'GET /v1/customers/overview?lookup=arrived&next=today&sort=next&limit=20&offset=0': () => [200, { items: [], total: 0 }],
      'GET /v1/customers/overview?lookup=arrived&next=today&sort=name&limit=20&offset=0': () => [200, { items: [], total: 0 }],
    });
    renderApp('/customers');
    await screen.findByRole('table', { name: '고객 목록' });
    fireEvent.change(screen.getByRole('combobox', { name: '조회 상태' }), { target: { value: 'arrived' } });
    expect(await screen.findByText('조건에 맞는 고객이 없습니다.')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '다음 상담' }), { target: { value: 'today' } });
    await waitFor(() =>
      expect(api.calls.map((c) => c.key)).toContain('GET /v1/customers/overview?lookup=arrived&next=today&sort=next&limit=20&offset=0'),
    );
    // 표가 비면 정렬 단추가 없다 — 걸러 보기를 풀고 정렬한다
    fireEvent.change(screen.getByRole('combobox', { name: '조회 상태' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox', { name: '다음 상담' }), { target: { value: '' } });
    fireEvent.click(await screen.findByRole('button', { name: '고객순 정렬' }));
    await waitFor(() => expect(api.calls.map((c) => c.key)).toContain('GET /v1/customers/overview?sort=name&limit=20&offset=0'));
    expect((screen.getByRole('button', { name: '엑셀 일괄 등록' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('할 일 단추: 진행 중인 청구가 있으면 그 청구로, 결과가 도착했으면 고객 상세로', async () => {
    signedIn();
    fakeApi({
      [LIST]: () => [
        200,
        {
          items: [
            overviewRow({ lookup: { state: 'arrived', expiresAt: null, submittedAt: '2026-11-18T00:00:00.000Z' } }),
            overviewRow({
              id: '77777777-7777-4777-8777-777777777777',
              name: '김청구',
              openClaim: { id: '88888888-8888-4888-8888-888888888888', claimNo: 3, status: 'signed', targetCount: 1, signExpiresAt: null },
            }),
          ],
          total: 2,
        },
      ],
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
    });
    renderApp('/customers');
    const list = await screen.findByRole('table', { name: '고객 목록' });
    expect(within(list).getByText('결과 도착')).toBeTruthy();
    expect(within(list).getByText('#3 청구서를 만들 차례예요')).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: '홍길동 결과 보기' }));
    expect(await screen.findByRole('heading', { name: '홍길동' })).toBeTruthy();
  });

  it('오늘 만날 고객: 오늘 잡힌 내 상담만, 목록에 없는 사람은 [고객 등록]으로 이름·연락처를 채워 연다', async () => {
    signedIn();
    const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    const consult = (over = {}) => ({
      id: 'k-' + Math.random(), tenantId: T1, plannerUserId: USER, customerId: null, customerName: '박새로', phone: '01055556666',
      stage: 'first_meeting', status: 'scheduled', at: `${today}T23:50`, memo: '', placeAddress: null, placeDetail: null,
      remindMinutes: null, version: 1, ...over,
    });
    fakeApi({
      [LIST]: () => [200, { items: [overviewRow()], total: 1 }],
      [`GET /v1/consultations?from=${today}&to=${today}`]: () => [
        200,
        {
          items: [
            consult(),
            consult({ customerId: C1, customerName: '홍길동', at: `${today}T23:55` }),
            consult({ customerName: '끝난상담', status: 'done' }),
            consult({ customerName: '남의상담', plannerUserId: '99999999-9999-4999-8999-999999999999' }),
          ],
        },
      ],
      'GET /v1/me/features': () => [200, { features: {} }],
    });
    renderApp('/customers');
    const today_ = await screen.findByRole('list', { name: '오늘 만날 고객' });
    expect(screen.getByRole('heading', { name: '오늘 만날 고객 2명' })).toBeTruthy();
    expect(within(today_).getByText('초회상담 · 목록에 없음')).toBeTruthy();
    expect(within(today_).queryByText('끝난상담')).toBeNull();
    expect(within(today_).queryByText('남의상담')).toBeNull();
    expect(within(today_).getByRole('link', { name: '고객 상세' }).getAttribute('href')).toBe(`/customers/${C1}`);
    expect(screen.getByRole('link', { name: '일정 전체 보기' }).getAttribute('href')).toBe('/my?tab=schedule');
    fireEvent.click(within(today_).getByRole('link', { name: '고객 등록' }));
    expect((await screen.findByLabelText(/^이름/) as HTMLInputElement).value).toBe('박새로');
    expect((screen.getByLabelText(/^휴대폰 번호/) as HTMLInputElement).value).toBe('010-5555-6666');
  });

  it('등록: shared 규칙으로 먼저 검증, 중복 후보면 안내 후 "그래도 새로 등록"', async () => {
    signedIn();
    let n = 0;
    const api = fakeApi({
      'POST /v1/customers': (b) =>
        (b as { allowDuplicate: boolean }).allowDuplicate || n++ > 5
          ? [201, detail()]
          : [409, { error: { code: 'duplicate_candidates', message: '중복', requestId: 'r' }, duplicateIds: ['66666666-6666-4666-8666-666666666666'] }],
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
    });
    renderApp('/customers/new');
    type('주민등록번호 앞 6자리', '901');
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    expect(await screen.findByText('이름을 입력해 주세요.')).toBeTruthy();
    expect(screen.getByText('주민등록번호 앞자리는 숫자 6자리입니다.')).toBeTruthy();
    expect(api.calls.filter((c) => c.key.startsWith('POST'))).toHaveLength(0);
    type(/^이름/, '홍길동');
    type('주민등록번호 앞 6자리', '900101');
    type('주민등록번호 뒤 7자리', '1');
    type(/^휴대폰 번호/, '01012345678');
    expect((screen.getByLabelText(/^휴대폰 번호/) as HTMLInputElement).value).toBe('010-1234-5678');
    fireEvent.click(screen.getByRole('radio', { name: '영업용' }));
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    expect((await screen.findByRole('alert')).textContent).toContain('이미 1명');
    fireEvent.click(screen.getByRole('button', { name: '그래도 새로 등록' }));
    expect(await screen.findByRole('heading', { name: '홍길동' })).toBeTruthy();
    const posts = api.calls.filter((c) => c.key === 'POST /v1/customers').map((c) => c.body as { id: string; allowDuplicate: boolean; fields: { rrnFront6: string; rrnBack1: string; birthDate: string | null; drivingType: string | null } });
    expect(posts.map((p) => p.allowDuplicate)).toEqual([false, true]);
    expect(posts[1]!.fields.rrnFront6).toBe('900101');
    expect(posts[1]!.fields.rrnBack1).toBe('1');
    expect(posts[1]!.fields.drivingType).toBe('commercial');
    expect(posts[1]!.fields.birthDate).toBeNull(); // 생년월일 칸 없음 — 주민번호 앞자리로 서버가 정한다
    // 멱등 키(I-5): 폼을 열 때 만든 id 를 중복 확인 뒤 재등록에도 그대로 보낸다
    expect(posts[0]!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(posts[1]!.id).toBe(posts[0]!.id);
  });

  it('성별: 주민번호가 없으면 직접 고르고, 유효하게 입력하면 파생값으로 고정(고를 수 없음)', () => {
    signedIn();
    fakeApi({ 'GET /v1/me/features': () => [200, { features: {} }] });
    renderApp('/customers/new');
    const male = screen.getByRole('radio', { name: '남성' });
    fireEvent.click(male);
    expect(male.getAttribute('aria-checked')).toBe('true');
    type('주민등록번호 앞 6자리', '900101');
    type('주민등록번호 뒤 7자리', '2');
    const group = screen.getByRole('radiogroup', { name: '성별' });
    const female = within(group).getByRole('radio', { name: '여성' }) as HTMLButtonElement;
    expect([female.getAttribute('aria-checked'), female.disabled]).toEqual(['true', true]);
    expect((within(group).getByRole('radio', { name: '남성' }) as HTMLButtonElement).disabled).toBe(true);
    expect(group.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('주민번호로 정했어요')).toBeTruthy();
  });

  it('오늘 상담 카드에서 넘긴 이름·연락처를 등록 칸에 채우고, 취소는 목록으로', async () => {
    signedIn();
    fakeApi({
      'GET /v1/me/features': () => [200, { features: {} }],
      'GET /v1/customers/overview?sort=next&limit=20&offset=0': () => [200, { items: [], total: 0 }],
    });
    renderApp('/customers/new', { prefill: { name: '김상담', phone: '01098765432' } });
    expect((screen.getByLabelText(/^이름/) as HTMLInputElement).value).toBe('김상담');
    expect((screen.getByLabelText(/^휴대폰 번호/) as HTMLInputElement).value).toBe('010-9876-5432');
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(await screen.findByRole('heading', { name: '고객' })).toBeTruthy();
  });
});

describe('고객 상세', () => {
  it('정보 표시(전화 가림), 진료 메모는 기기 키 없이 바로 보이고 주민번호 입력 칸은 없다, 삭제 확인 다이얼로그 → 목록으로', async () => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail({ medicalNote: NOTE, rrnStored: false })],
      [`DELETE /v1/customers/${C1}`]: () => [204, null],
      'GET /v1/me/features': () => [200, { features: { customer_rrn_storage: true } }],
      'GET /v1/customers/overview?sort=next&limit=20&offset=0': () => [200, { items: [], total: 0 }],
    });
    renderApp(`/customers/${C1}?view=info`);
    expect(await screen.findByRole('heading', { name: '홍길동' })).toBeTruthy();
    // 머리 요약 줄과 기본 정보 목록 둘 다 가린 번호
    expect(screen.getAllByText('010-****-5678')).toHaveLength(2);
    expect(screen.getByText(NOTE, { selector: 'p' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '주민번호 13자리 입력' })).toBeNull();
    expect(screen.queryByLabelText(/주민등록번호/)).toBeNull();
    expect(api.calls.some((x) => x.key.endsWith('/sensitive'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '고객 삭제' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '삭제' }));
    expect(await screen.findByRole('heading', { name: '고객' })).toBeTruthy();
    expect(api.calls.map((x) => x.key)).toContain(`DELETE /v1/customers/${C1}`);
  });

  it('진료 메모: [수정]으로 고쳐 평문 그대로 저장(기기 키·재인증 없음)', async () => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`PUT /v1/customers/${C1}/medical-note`]: (b) => [200, detail({ medicalNote: (b as { medicalNote: string }).medicalNote, version: 2 })],
    });
    renderApp(`/customers/${C1}?view=info`);
    const panel = (await screen.findByRole('heading', { name: '진료 메모' })).closest('section')!;
    fireEvent.click(within(panel).getByRole('button', { name: '수정' }));
    fireEvent.change(screen.getByRole('textbox', { name: '진료 메모' }), { target: { value: NOTE } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText(NOTE, { selector: 'p' })).toBeTruthy();
    const put = api.calls.find((x) => x.key.startsWith('PUT'))!;
    expect(put.key).toBe(`PUT /v1/customers/${C1}/medical-note`);
    expect(put.body).toEqual({ version: 1, medicalNote: NOTE });
    expect(screen.queryByRole('dialog')).toBeNull(); // 재인증 창 없음
  });
});

describe('예전에 암호화해 둔 진료 메모 옮기기', () => {
  it('키가 있는 기기에서 열면 이 기기에서 풀어 평문 칸으로 한 번 옮기고 바로 보인다', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    signedIn(fresh());
    const recipients = [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm' as const, publicKey }];
    const { dataKey, envelopes } = await encryptFieldsForRecipients({ tenantId: T1, generation: 1, recipients }, [
      { fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note, plaintext: NOTE },
    ]);
    const wraps = dataKey.wraps.map((w) => ({ dataKeyId: dataKey.id, alg: w.alg, enc: w.enc, wrappedDek: w.wrappedDek }));
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail({ medicalNoteLegacy: true })],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/sensitive`]: () => [200, { rrnEnc: null, medicalNoteEnc: envelopes[0], wraps }],
      [`PUT /v1/customers/${C1}/medical-note`]: (b) =>
        [200, detail({ medicalNote: (b as { medicalNote: string }).medicalNote, medicalNoteLegacy: false, version: 2 })],
    });
    renderApp(`/customers/${C1}?view=info`);
    expect(await screen.findByText(NOTE, { selector: 'p' })).toBeTruthy();
    const puts = api.calls.filter((x) => x.key.startsWith('PUT'));
    expect(puts).toHaveLength(1);
    expect(puts[0]!.body).toEqual({ version: 1, medicalNote: NOTE });
  });

  it('키가 없는 기기에서는 옮기지 않고 안내만 한다', async () => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail({ medicalNoteLegacy: true })],
      'GET /v1/me/features': () => [200, { features: {} }],
    });
    renderApp(`/customers/${C1}?view=info`);
    expect(await screen.findByText(/예전에 이 기기 키로 암호화해 둔 진료 메모가 있습니다/)).toBeTruthy();
    expect(api.calls.some((x) => x.key.endsWith('/sensitive') || x.key.startsWith('PUT'))).toBe(false);
  });
});

describe('고객 부가 기록', () => {
  const C2 = '66666666-6666-4666-8666-666666666666';
  it('청구 이력·이 고객으로 청구 작성, 보험 계약 추가·삭제(보험료 숫자만), 관계 연결·해제', async () => {
    signedIn();
    let policies: object[] = [];
    let relations: object[] = [];
    const api = fakeApi({
      ...templatesRoute,
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/claims?tab=all&limit=10&offset=0&customerId=${C1}`]: () => [200, { items: [{ id: 'cl1', claimNo: 3, line: 'non_life', status: 'sent', tab: 'completed', insuredName: '홍길동', insuredCustomerId: C1, ownerUserId: USER, targetCount: 1, updatedAt: '2026-11-01T00:00:00Z' }], total: 1 }],
      [`GET /v1/customers/${C1}/policies`]: () => [200, { items: policies }],
      [`POST /v1/customers/${C1}/policies`]: (b) => ((policies = [{ id: 'p1', customerId: C1, version: 1, status: 'active', maturityDate: null, maturingSoon: true, premiumKrw: (b as { premium: number }).premium, ...(b as object) }]), [201, policies[0]]),
      'DELETE /v1/policies/p1': () => ((policies = []), [204, null]),
      'GET /v1/insurers?line=life': () => [200, { items: [{ id: 2, code: 'd', name: '다라생명', shortName: '다라', faxAvailable: true, supportsGroupInsurance: false }] }],
      [`GET /v1/customers/${C1}/relations`]: () => [200, { items: relations }],
      'GET /v1/customers?q=%EA%B9%80&sort=name&limit=5&offset=0': () => [200, { items: [{ ...detail({ id: C2, name: '김배우' }), updatedAt: 'x' }], total: 1 }],
      [`POST /v1/customers/${C1}/relations`]: (b) => ((relations = [{ relatedCustomerId: C2, relatedName: '김배우', relationCode: (b as { relationCode: string }).relationCode }]), [201, relations[0]]),
      [`DELETE /v1/customers/${C1}/relations/${C2}`]: () => ((relations = []), [204, null]),
    });
    // 고객 상세는 세 화면(조회 결과 / 상담·청구 이력 / 기본 정보). 예전 ?tab=claims 는 이력 화면으로 연다
    const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
    renderApp(`/customers/${C1}?tab=claims`);
    expect(await screen.findByText('3번')).toBeTruthy();
    expect(screen.getByRole('tab', { name: '상담·청구 이력' }).getAttribute('aria-selected')).toBe('true');
    tab('조회 결과');
    // 조회 결과 카드 머리의 [증권 추가]는 가입내역 전체 화면을 열고, 거기 [증권 추가]로 넣는다
    fireEvent.click(await screen.findByRole('region', { name: /^가입내역/ }).then((r) => within(r).getByRole('button', { name: '증권 추가' })));
    expect(await screen.findByRole('link', { name: '조회 결과' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: '증권 추가' }));
    type(/^상품명/, '무배당 건강보험');
    fireEvent.change(screen.getByRole('combobox', { name: '보험 종류' }), { target: { value: 'life' } });
    await screen.findByRole('option', { name: '다라생명' });
    fireEvent.change(screen.getByRole('combobox', { name: '보험사' }), { target: { value: '2' } });
    type(/^월 보험료/, '52,300원');
    fireEvent.click(screen.getByRole('button', { name: '계약 저장' }));
    expect(await screen.findByText('만기 임박')).toBeTruthy();
    expect(api.calls.find((c) => c.key === `POST /v1/customers/${C1}/policies`)!.body).toEqual({ contractorCustomerId: C1, insuredCustomerId: C1, productName: '무배당 건강보험', line: 'life', insurerId: 2, policyNumber: null, premium: 52300, contractDate: null, contractStatus: 'existing' });
    fireEvent.click(screen.getByRole('button', { name: '무배당 건강보험 삭제' }));
    await waitFor(() => expect(screen.queryByText('만기 임박')).toBeNull());
    tab('기본 정보');
    type(/^연결할 고객 찾기/, '김');
    fireEvent.click(await screen.findByRole('button', { name: '김배우을(를) 가족(으)로 연결' }));
    expect(await screen.findByRole('link', { name: '가족 · 김배우' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '김배우 관계 해제' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: '가족 · 김배우' })).toBeNull());
    tab('상담·청구 이력');
    fireEvent.click(await screen.findByRole('button', { name: '이 고객으로 청구 작성' }));
    expect(await screen.findByRole('heading', { name: '청구 작성' })).toBeTruthy();
  });

  it('보험료가 없는 증권에 월 보험료를 넣어 저장하면 카드와 합계에 바로 들어간다', async () => {
    signedIn();
    const base = { id: 'p1', customerId: C1, insurerId: null, line: null, productName: '가나 종신보험', policyNumber: null, contractorCustomerId: C1, contractorName: null, insuredCustomerId: C1, insuredName: null, contractDate: null, endTermCode: null, endTermText: null, paymentTermCode: null, paymentTermText: null, certificate: null, contractStatus: 'existing', keepStatus: 'in_force', insurerName: null, riders: null, status: 'unknown', maturityDate: null, maturingSoon: false };
    let policy: Record<string, unknown> = { ...base, premiumKrw: null, version: 1 };
    const other = { ...base, id: 'p2', productName: '다라 건강보험', premiumKrw: 30000, version: 1 };
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/policies`]: () => [200, { items: [policy, other], monthlyPremiumKrw: 0, unknownCount: 2 }],
      'PATCH /v1/policies/p1': (b) => ((policy = { ...policy, premiumKrw: (b as { premium: number }).premium, version: 2 }), [200, policy]),
    });
    renderApp(`/customers/${C1}?open=policies`);
    const card = await screen.findByRole('listitem', { name: '가나 종신보험 증권' });
    expect(within(card).getByText(/보험료 없음/)).toBeTruthy();
    expect(screen.getByText('· 월 보험료 합계 30,000원')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: '가나 종신보험 보험료 입력' }));
    const input = within(card).getByLabelText(/가나 종신보험 월 보험료/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '52300' } });
    expect(input.value).toBe('52,300');
    fireEvent.click(within(card).getByRole('button', { name: '저장' }));
    expect(await within(card).findByText(/월 52,300원/)).toBeTruthy();
    expect(screen.getByText('· 월 보험료 합계 82,300원')).toBeTruthy();
    // 다른 칸은 그대로 보내고 보험료만 바꾼다
    expect(api.calls.find((c) => c.key === 'PATCH /v1/policies/p1')!.body).toMatchObject({ version: 1, premium: 52300, productName: '가나 종신보험', contractorCustomerId: C1, insuredCustomerId: C1, contractStatus: 'existing' });
    expect(within(card).getByRole('button', { name: '가나 종신보험 보험료 수정' })).toBeTruthy();
  });

  it('0원 보험료는 없는 것과 다르다: 0원으로 보이고, 고칠 때 0이 채워지고 비워 저장하면 null 로 지운다', async () => {
    signedIn();
    const base = { id: 'p1', customerId: C1, insurerId: null, line: null, productName: '가나 종신보험', policyNumber: null, contractorCustomerId: C1, contractorName: null, insuredCustomerId: C1, insuredName: null, contractDate: null, endTermCode: null, endTermText: null, paymentTermCode: null, paymentTermText: null, certificate: null, contractStatus: 'existing', keepStatus: 'in_force', insurerName: null, riders: null, status: 'unknown', maturityDate: null, maturingSoon: false };
    let policy: Record<string, unknown> = { ...base, premiumKrw: 0, version: 1 };
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/policies`]: () => [200, { items: [policy], monthlyPremiumKrw: 0, unknownCount: 0 }],
      'PATCH /v1/policies/p1': (b) => ((policy = { ...policy, premiumKrw: (b as { premium: number | null }).premium, version: 2 }), [200, policy]),
    });
    renderApp(`/customers/${C1}?open=policies`);
    const card = await screen.findByRole('listitem', { name: '가나 종신보험 증권' });
    expect(within(card).getByText(/월 0원/)).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: '가나 종신보험 보험료 수정' }));
    const input = within(card).getByLabelText(/가나 종신보험 월 보험료/) as HTMLInputElement;
    expect(input.value).toBe('0');
    fireEvent.change(input, { target: { value: '' } });
    const save = within(card).getByRole('button', { name: '저장' }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(await within(card).findByText(/보험료 없음/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'PATCH /v1/policies/p1')!.body).toMatchObject({ premium: null });
  });

  it('가입내역에서 증권 글을 붙여 넣어 분석하면 보험사·특약이 든 카드로 저장한다(원문은 보내지 않는다)', async () => {
    signedIn();
    let policies: object[] = [];
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/policies`]: () => [200, { items: policies }],
      [`POST /v1/customers/${C1}/policies`]: (b) => ((policies = [{ id: 'p9', customerId: C1, version: 1, maturingSoon: false, premiumKrw: (b as { premium: number }).premium, certificate: null, line: null, keepStatus: 'in_force', ...(b as object) }]), [201, policies[0]]),
    });
    renderApp(`/customers/${C1}?open=policies`);
    fireEvent.click(await screen.findByRole('button', { name: '증권 글 붙여 넣기' }));
    const text = `가나손해보험
(무) 가나 튼튼 건강보험
증권번호 2023-0000001 피보험자 900101-1234567
정상 2023.04.12 ~ 2068.04.12
(매월납, 20년)
89,400원

암 진단비 | 무배당 일반암진단금(유사암제외) | 3,000만원 | 유지
질병수술비 | 무배당 질병수술비 | 50만원 | 유지`;
    type('증권 텍스트', text);
    fireEvent.click(screen.getByRole('button', { name: '분석' }));
    const read = screen.getByRole('region', { name: '읽은 증권' });
    expect(within(read).getByText('(무) 가나 튼튼 건강보험')).toBeTruthy();
    fireEvent.click(within(read).getByRole('button', { name: '카드로 저장' }));
    const card = await screen.findByRole('listitem', { name: '(무) 가나 튼튼 건강보험 증권' });
    expect(within(card).getByText('가나손해보험')).toBeTruthy();
    expect(within(card).getByText('특약 2개')).toBeTruthy();
    // 저장한 카드로 보장분석을 한다: 조회 결과의 부족한 보장 카드 → [보장분석 전체 보기]
    fireEvent.click(screen.getByRole('link', { name: '조회 결과' }));
    const gap = await screen.findByRole('region', { name: /^부족한 보장/ });
    expect(within(gap).getByRole('img', { name: /암 진단비|일반암/ })).toBeTruthy();
    fireEvent.click(within(gap).getByRole('button', { name: '보장분석 전체 보기' }));
    const coverage = await screen.findByRole('region', { name: '보장분석' });
    expect(within(coverage).getByRole('region', { name: '보장별 분석' }).textContent).toContain('3,000만원');
    const body = api.calls.find((c) => c.key === `POST /v1/customers/${C1}/policies`)!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      productName: '(무) 가나 튼튼 건강보험',
      insurerName: '가나손해보험',
      premium: 89400,
      contractDate: '2023-04-12',
      endTermCode: 'custom',
      endTermText: '2068-04-12',
      paymentTermCode: 'y20',
      paymentTermText: '20년',
      contractStatus: 'existing',
    });
    expect((body.riders as { name: string; amountKrw: number }[]).map((r) => r.amountKrw)).toEqual([30000000, 500000]);
    // 붙여 넣은 원문(주민번호 포함)은 어느 요청에도 실리지 않는다
    expect(JSON.stringify(api.calls)).not.toContain('1234567');
  });
});

describe('미청구 조회 링크', () => {
  it('[조회 링크 보내기]는 머리줄 오른쪽(화면 나누기 옆) 버튼 하나 — 누르면 링크를 만들어 창에 링크·복사를 보여 주고, 쓰는 중이면 새로 만들지 않는다', async () => {
    signedIn();
    let links: object[] = [];
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/unclaimed-links`]: () => [200, { items: links }],
      [`POST /v1/customers/${C1}/unclaimed-links`]: () => {
        links = [
          {
            id: 'l9',
            status: 'pending',
            expiresAt: '2099-12-12T00:00:00.000Z',
            openedAt: null,
            submittedAt: null,
            inputFileId: null,
          },
        ];
        return [201, { requestId: 'l9', link: 'https://example.test/u#tok', expiresAt: '2099-12-12T00:00:00.000Z' }];
      },
    });
    renderApp(`/customers/${C1}`);
    const header = (await screen.findByRole('heading', { level: 1, name: '홍길동' })).parentElement!.parentElement!;
    // [수정]은 머리줄이 아니라 [기본 정보] 화면에 있다(시안 08)
    expect(within(header).queryByRole('button', { name: '수정' })).toBeNull();
    expect(screen.getByRole('button', { name: '조회 링크 보내기' })).toBeTruthy();
    // 탭 위에 따로 있던 [① 조회 링크] 구역은 없다
    expect(screen.queryByRole('heading', { name: '① 조회 링크' })).toBeNull();
    // 이 고객의 링크 목록을 받기 전에는 만들 수 없다(쓰는 중인 링크가 있는지 모른다)
    const make = screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }) as HTMLButtonElement;
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    const dialog = await screen.findByRole('dialog', { name: '조회 링크' });
    expect(await within(dialog).findByText('https://example.test/u#tok')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '링크만 복사' })).toBeTruthy();
    expect(api.calls.filter((c) => c.key === `POST /v1/customers/${C1}/unclaimed-links`)).toHaveLength(1);
    // [카카오톡으로 보내기]: 공유 기능이 없는 PC 브라우저면 안내문+링크를 복사해 카카오톡에 붙여 넣게 한다
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    fireEvent.click(within(dialog).getByRole('button', { name: '카카오톡으로 보내기' }));
    expect(await within(dialog).findByText(/카카오톡에서 고객 채팅방을 열고 붙여 넣어/)).toBeTruthy();
    expect(writeText.mock.calls[0]![0]).toMatch(/조회 링크입니다[\s\S]*\nhttps:\/\/example\.test\/u#tok$/);
    // 휴대폰처럼 공유 기능이 있으면 공유 창으로 보낸다
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    Object.defineProperty(navigator, 'userAgentData', { value: { mobile: true }, configurable: true });
    fireEvent.click(within(dialog).getByRole('button', { name: '카카오톡으로 보내기' }));
    expect(await within(dialog).findByText(/공유 창에서 카카오톡을 골라/)).toBeTruthy();
    expect(share.mock.calls[0]![0].text).toContain('https://example.test/u#tok');
    delete (navigator as { share?: unknown }).share;
    delete (navigator as { userAgentData?: unknown }).userAgentData;
    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    fireEvent.click(screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }));
    const again = await screen.findByRole('dialog', { name: '조회 링크' });
    expect(within(again).getByRole('button', { name: '회수' })).toBeTruthy();
    expect(api.calls.filter((c) => c.key === `POST /v1/customers/${C1}/unclaimed-links`)).toHaveLength(1);
  });
});

describe('쿠폰', () => {
  it('보조는 쿠폰을 살 수 없어 0개여도 구매 링크가 없다', async () => {
    signedIn(ME(T1, [{ tenantId: T1, tenantName: '지점', kind: 'org', role: 'assistant' }]));
    fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/unclaimed-links`]: () => [200, { items: [] }],
      'GET /v1/coupons': () => [200, { balance: 0, reserved: 0, pool: null, members: null, testCharge: false }],
    });
    renderApp(`/customers/${C1}`);
    await screen.findByRole('heading', { level: 1, name: '홍길동' });
    const make = screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }) as HTMLButtonElement;
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    const dialog = await screen.findByRole('dialog', { name: '조회 링크' });
    await within(dialog).findByLabelText('쿠폰');
    expect(within(dialog).queryByRole('link', { name: '쿠폰 구매' })).toBeNull();
  });
  it('링크 창에 쿠폰 수를 보이고, 쿠폰이 없어 서버가 거절하면 그 안내를 보인다', async () => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/unclaimed-links`]: () => [200, { items: [] }],
      'GET /v1/coupons': () => [200, { balance: 2, reserved: 2, pool: null, members: null, testCharge: false }],
      [`POST /v1/customers/${C1}/unclaimed-links`]: () => [
        409,
        { error: { code: 'coupon_insufficient', message: '쿠폰이 없습니다. 조직 대표·관리자에게 쿠폰을 받은 뒤 보내 주세요.' } },
      ],
    });
    renderApp(`/customers/${C1}`);
    await screen.findByRole('heading', { level: 1, name: '홍길동' });
    const make = screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }) as HTMLButtonElement;
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    const dialog = await screen.findByRole('dialog', { name: '조회 링크' });
    expect((await within(dialog).findByLabelText('쿠폰')).textContent).toBe(
      '쿠폰 2장 · 보낸 링크 2개에 잡힘 · 새로 보낼 수 있는 링크 0개',
    );
    expect(await within(dialog).findByText(/쿠폰이 없습니다/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /테스트 충전/ })).toBeNull(); // 운영은 버튼이 없다
    // 보낼 수 있는 링크가 0개면 쿠폰 구매로 이어 준다
    expect(within(dialog).getByRole('link', { name: '쿠폰 구매' }).getAttribute('href')).toBe('/coupons');    // 쿠폰을 채운 뒤 창을 닫지 않고 다시 만들 수 있다
    fireEvent.click(within(dialog).getByRole('button', { name: '다시 만들기' }));
    await waitFor(() =>
      expect(api.calls.filter((c) => c.key === `POST /v1/customers/${C1}/unclaimed-links`)).toHaveLength(2),
    );
  });
  it('테스트 충전이 거절되면 그 사유를 보인다', async () => {
    signedIn();
    fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/unclaimed-links`]: () => [200, { items: [] }],
      'GET /v1/coupons': () => [200, { balance: 0, reserved: 0, pool: null, members: null, testCharge: true }],
      'POST /v1/coupons/test-charge': () => [400, { error: { code: 'invalid_request', message: '충전할 수 없습니다.' } }],
    });
    renderApp(`/customers/${C1}`);
    await screen.findByRole('heading', { level: 1, name: '홍길동' });
    const make = screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }) as HTMLButtonElement;
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    const dialog = await screen.findByRole('dialog', { name: '조회 링크' });
    fireEvent.click(await within(dialog).findByRole('button', { name: '테스트 충전 1장' }));
    expect(await within(dialog).findByText('충전할 수 없습니다.')).toBeTruthy();
  });
  it('개발·스테이징이면 링크 창에서 쿠폰을 결제 없이 테스트 충전한다', async () => {
    signedIn();
    let balance = 0;
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/unclaimed-links`]: () => [200, { items: [] }],
      'GET /v1/coupons': () => [200, { balance, reserved: 0, pool: null, members: null, testCharge: true }],
      'POST /v1/coupons/test-charge': (b) => {
        balance += (b as { quantity: number }).quantity;
        return [200, { balance }];
      },
    });
    renderApp(`/customers/${C1}`);
    await screen.findByRole('heading', { level: 1, name: '홍길동' });
    const make = screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }) as HTMLButtonElement;
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    const dialog = await screen.findByRole('dialog', { name: '조회 링크' });
    fireEvent.click(await within(dialog).findByRole('button', { name: '테스트 충전 1장' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('쿠폰').textContent).toBe('쿠폰 1장 · 새로 보낼 수 있는 링크 1개'),
    );
    expect(api.calls.find((c) => c.key === 'POST /v1/coupons/test-charge')?.body).toEqual({ quantity: 1 });
    // 보낼 수 있게 되면 구매 링크는 사라진다
    expect(within(dialog).queryByRole('link', { name: '쿠폰 구매' })).toBeNull();
  });
});

describe('계좌', () => {
  it('평문 계좌는 기기 키 없이 바로 보이고, 추가는 계좌번호·예금주를 그대로 보낸다', async () => {
    signedIn();
    const items: unknown[] = [
      { id: 'a1', bankName: '가나은행', label: null, number: '110-000-000000', holderName: '홍길동', encrypted: false, createdAt: 'x' },
    ];
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: { customer_account_storage: true } }],
      [`GET /v1/customers/${C1}/accounts`]: () => [200, { items }],
      [`POST /v1/customers/${C1}/accounts`]: (b) => {
        const x = { id: 'a2', ...(b as object), encrypted: false, createdAt: 'x' };
        items.push(x);
        return [201, x];
      },
    });
    renderApp(`/customers/${C1}?view=info`);
    const panel = await screen.findByRole('region', { name: '기본 정보' });
    expect(await within(panel).findByText(/110-000-000000 · 홍길동/)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: '계좌 추가' }));
    type(/^은행/, '다라은행');
    type(/^계좌번호/, '220-11-2222');
    type(/^예금주/, '김철수');
    fireEvent.click(within(panel).getByRole('button', { name: '저장' }));
    expect(await within(panel).findByText(/220-11-2222 · 김철수/)).toBeTruthy();
    expect(api.calls.find((x) => x.key.startsWith('POST'))!.body).toEqual({
      bankName: '다라은행',
      number: '220-11-2222',
      holderName: '김철수',
      label: null,
    });
  });

  it('관계 링크로 다른 고객에 가면, 그 고객 상세가 오기 전에는 이전 고객 이름 아래 새 고객 계좌를 보이지 않는다', async () => {
    signedIn();
    const C2 = '66666666-6666-4666-8666-666666666666';
    let release: () => void = () => {};
    const slow = new Promise<void>((r) => (release = r));
    const acc = (id: string, number: string, holderName: string) => ({
      id, bankName: '가나은행', label: null, number, holderName, encrypted: false, createdAt: 'x',
    });
    fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      [`GET /v1/customers/${C2}`]: async () => (await slow, [200, detail({ id: C2, name: '김배우' })]),
      'GET /v1/me/features': () => [200, { features: { customer_account_storage: true } }],
      [`GET /v1/customers/${C1}/accounts`]: () => [200, { items: [acc('a1', '110-000-000000', '홍길동')] }],
      [`GET /v1/customers/${C2}/accounts`]: () => [200, { items: [acc('a9', '330-99-9999', '김배우')] }],
      [`GET /v1/customers/${C1}/relations`]: () => [
        200,
        { items: [{ relatedCustomerId: C2, relatedName: '김배우', relationCode: '가족' }] },
      ],
    });
    renderApp(`/customers/${C1}?view=info`);
    expect(await screen.findByText(/110-000-000000 · 홍길동/)).toBeTruthy();
    // 관계는 [기본 정보] 화면 안에 있다
    fireEvent.click(await screen.findByRole('link', { name: '가족 · 김배우' }));
    expect(await screen.findByText('불러오는 중…')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50)); // 새 고객 계좌 응답이 먼저 온다
    expect(screen.queryByRole('heading', { level: 1, name: '홍길동' })).toBeNull();
    expect(screen.queryByText(/330-99-9999/)).toBeNull();
    release();
    expect(await screen.findByRole('heading', { level: 1, name: '김배우' })).toBeTruthy();
    // 관계 링크는 그 고객의 [조회 결과]로 연다 — 계좌는 [기본 정보]에서 본다
    fireEvent.mouseDown(screen.getByRole('tab', { name: '기본 정보' }), { button: 0 });
    expect(await screen.findByText(/330-99-9999 · 김배우/)).toBeTruthy();
  });

  it('계좌는 기본 정보 목록의 주소 아래 줄에 가림 없이 보이고, 바로 복사·수정한다', async () => {
    signedIn();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    let account: Record<string, unknown> = { version: 1, id: 'a1', bankName: '가나은행', label: null, number: '110-000-000000', holderName: '홍길동', encrypted: false, createdAt: 'x' };
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail({ homeAddress: '서울시 가나구' })],
      'GET /v1/me/features': () => [200, { features: { customer_account_storage: true } }],
      [`GET /v1/customers/${C1}/accounts`]: () => [200, { items: [account] }],
      [`PUT /v1/customers/${C1}/accounts/a1`]: (b) => ((account = { ...account, ...(b as object) }), [200, account]),
    });
    renderApp(`/customers/${C1}?view=info`);
    const panel = await screen.findByRole('region', { name: '기본 정보' });
    await within(panel).findByText(/110-000-000000 · 홍길동/);
    // 주소 줄 바로 다음이 계좌 줄
    const terms = Array.from(panel.querySelectorAll('dt')).map((d) => d.textContent);
    expect(terms[terms.indexOf('주소') + 1]).toBe('계좌');
    fireEvent.click(within(panel).getByRole('button', { name: '가나은행 계좌번호 복사' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('110-000-000000'));
    fireEvent.click(within(panel).getByRole('button', { name: '가나은행 계좌 수정' }));
    const form = within(panel).getByRole('region', { name: '가나은행 계좌 수정' });
    fireEvent.change(within(form).getByLabelText(/^계좌번호/), { target: { value: '110-999-999999' } });
    fireEvent.click(within(form).getByRole('button', { name: '저장' }));
    expect(await within(panel).findByText(/110-999-999999 · 홍길동/)).toBeTruthy();
    expect(api.calls.find((x) => x.key.startsWith('PUT'))!.body).toEqual({ version: 1, number: '110-999-999999', holderName: '홍길동' });
  });

  it('주소에서 시도·읍면동을 찾으면 [근처 병원]으로 그 지역 병원 찾기를 바로 연다(주소는 URL 에 싣지 않는다)', async () => {
    signedIn();
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail({ homeAddress: '부산 해운대구 가짜로 1 (좌동, 가짜아파트)', homeAddressDetail: '101동' })],
      [`GET /v1/tools/hospitals?sido=210000&emdong=${encodeURIComponent('좌동')}&page=1`]: () => [200, { items: [], total: 0 }],
    });
    renderApp(`/customers/${C1}?view=info`);
    const panel = await screen.findByRole('region', { name: '기본 정보' });
    const link = await within(panel).findByRole('link', { name: '좌동 근처 병원 찾기' });
    expect(link.getAttribute('href')).toBe('/tools/hospital');
    expect(within(panel).getByRole('link', { name: '좌동 근처 약국 찾기' })).toBeTruthy();
    fireEvent.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: '병원 찾기' })).toBeTruthy();
    expect(screen.getByText(/고객 집 주소 근처 부산\(좌동\)로 찾았습니다/)).toBeTruthy();
    expect((screen.getByLabelText('읍면동') as HTMLInputElement).value).toBe('좌동');
    await waitFor(() => expect(api.calls.some((c) => c.key.startsWith('GET /v1/tools/hospitals'))).toBe(true));
    expect(await screen.findByText(/조건에 맞는 병원이 없습니다/)).toBeTruthy();
  });

  it('주소에서 읍면동을 못 찾으면 [근처 병원] 링크가 없다', async () => {
    signedIn();
    fakeApi({ [`GET /v1/customers/${C1}`]: () => [200, detail({ homeAddress: '서울특별시 중랑구 가짜로 215' })] });
    renderApp(`/customers/${C1}?view=info`);
    const panel = await screen.findByRole('region', { name: '기본 정보' });
    await within(panel).findByText(/서울특별시 중랑구 가짜로 215/);
    expect(within(panel).queryByRole('link', { name: /근처 병원/ })).toBeNull();
  });

  it('예전에 암호화해 둔 계좌: 키가 있는 기기에서 풀어 평문으로 옮긴다. 실패하면 그 계좌에 [다시 시도]', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    signedIn(fresh());
    const { dataKey, envelopes } = await encryptFieldsForRecipients(
      { tenantId: T1, generation: 1, recipients: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] },
      [{ fieldTypeId: ENC_FIELD_TYPE_IDS.bank_account, plaintext: JSON.stringify({ number: '110-000-000000', holderName: '홍길동' }) }],
    );
    const wraps = dataKey.wraps.map((w) => ({ dataKeyId: dataKey.id, alg: w.alg, enc: w.enc, wrappedDek: w.wrappedDek }));
    let n = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let account: Record<string, unknown> = { version: 1, id: 'a1', bankName: '가나은행', label: null, number: null, holderName: null, encrypted: true, createdAt: 'x' };
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: { customer_account_storage: true } }],
      [`GET /v1/customers/${C1}/accounts`]: () => [200, { items: [account] }],
      [`GET /v1/customers/${C1}/accounts/a1/sensitive`]: async () =>
        ++n === 1
          ? (await gate, [502, { error: { code: 'internal_error', message: '잠시 뒤 다시 시도해 주세요.' } }])
          : [200, { accountEnc: envelopes[0], wraps }],
      [`PUT /v1/customers/${C1}/accounts/a1`]: (b) => {
        account = { ...account, ...(b as object), encrypted: false };
        return [200, account];
      },
    });
    renderApp(`/customers/${C1}?view=info`);
    const panel = await screen.findByRole('region', { name: '기본 정보' });
    expect(await within(panel).findByText('예전 계좌번호를 옮기는 중…')).toBeTruthy();
    release();
    expect((await within(panel).findByRole('alert')).textContent).toContain('옮기지 못했습니다');
    fireEvent.click(within(panel).getByRole('button', { name: '다시 시도' }));
    expect(await within(panel).findByText(/110-000-000000 · 홍길동/)).toBeTruthy();
    expect(within(panel).queryByRole('alert')).toBeNull();
    expect(api.calls.find((x) => x.key.startsWith('PUT'))!.body).toEqual({ version: 1, number: '110-000-000000', holderName: '홍길동' });
  });
});

describe('LinkButton 고객 바꾸기', () => {
  it('다른 고객으로 옮기면 이전 고객 링크·창을 보이지 않고, 그 고객 목록을 받기 전에는 만들지 못한다', async () => {
    signedIn();
    const C2 = '66666666-6666-4666-8666-666666666666';
    const pending = (id: string) => ({ id, status: 'pending', expiresAt: '2099-12-12T00:00:00.000Z', openedAt: null, submittedAt: null, inputFileId: null });
    let releaseB: () => void = () => {};
    const gateB = new Promise<void>((r) => (releaseB = r));
    fakeApi({
      [`GET /v1/customers/${C1}/unclaimed-links`]: () => [200, { items: [pending('la')] }],
      [`GET /v1/customers/${C2}/unclaimed-links`]: async () => (await gateB, [200, { items: [] }]),
    });
    const wrap = (id: string) => (
      <Provider store={store}>
        <ToastProvider>
          <LinkButton customerId={id} />
        </ToastProvider>
      </Provider>
    );
    store.dispatch(baseApi.util.resetApiState());
    const { rerender } = render(wrap(C1));
    const make = screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }) as HTMLButtonElement;
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    expect(await screen.findByRole('button', { name: '회수' })).toBeTruthy();
    rerender(wrap(C2));
    expect(screen.queryByRole('dialog', { name: '조회 링크' })).toBeNull();
    expect((screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }) as HTMLButtonElement).disabled).toBe(true);
    releaseB();
    await waitFor(() => expect((screen.getByRole('button', { name: /조회 링크 (다시 )?보내기/ }) as HTMLButtonElement).disabled).toBe(false));
  });
});

describe('증권 파일(FN-061)', () => {
  const FILE = '99999999-9999-4999-8999-999999999999';
  const base = { id: 'p1', customerId: C1, insurerId: null, line: null, productName: '건강보험', policyNumber: null, contractorCustomerId: C1, contractorName: null, insuredCustomerId: C1, insuredName: null, premiumKrw: null, contractDate: null, endTermCode: null, endTermText: null, paymentTermCode: null, paymentTermText: null, status: 'active', maturityDate: null, maturingSoon: false, contractStatus: 'existing', keepStatus: 'in_force' };
  it('이 기기에서 암호화해 올리고 연결 → 받기는 복호화해 저장 → 떼기', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    signedIn(fresh());
    let cert: object | null = null;
    let version = 1;
    let cipher = new Uint8Array();
    let key: Record<string, string> = {};
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/policies`]: () => [200, { items: [{ ...base, certificate: cert, version }], monthlyPremiumKrw: 0, unknownCount: 0 }],
      [`GET /v1/recipient-keys?ownerUserId=${USER}`]: () => [200, { ownerUserId: USER, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
      'POST /v1/files': (b) => {
        const k = (b as { dataKey: { id: string; wraps: { alg: string; enc: string; wrappedDek: string }[] } }).dataKey;
        key = { dataKeyId: k.id, alg: k.wraps[0]!.alg, enc: k.wraps[0]!.enc, wrappedDek: k.wraps[0]!.wrappedDek };
        return [201, { fileId: FILE, uploadPath: 'x' }];
      },
      [`PUT /v1/files/${FILE}/content`]: (_b, init) => ((cipher = new Uint8Array(init.body as ArrayBuffer)), [204, null]),
      [`GET /v1/files/${FILE}/key`]: () => [200, key],
      'PUT /v1/policies/p1/certificate': (b) => ((cert = (b as { fileId: string | null }).fileId ? { fileId: FILE, mime: 'application/pdf' } : null), version++, [200, { ...base, certificate: cert, version }]),
    });
    const inner = globalThis.fetch;
    vi.stubGlobal('fetch', (i: Request, o?: RequestInit) => (i instanceof Request && i.url.endsWith(`/files/${FILE}/content`) && i.method === 'GET' ? Promise.resolve(new Response(cipher.slice().buffer)) : inner(i, o)));
    const saved: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (saved.push(b), 'blob:x'), revokeObjectURL: () => undefined }));
    renderApp(`/customers/${C1}?open=policies`);
    const input = (await screen.findByLabelText('건강보험 증권 올리기')) as HTMLInputElement;
    const f = new File(['증권 비밀 내용'], '홍길동_증권.pdf', { type: 'application/pdf' });
    Object.assign(f, { arrayBuffer: async () => new TextEncoder().encode('증권 비밀 내용').buffer });
    fireEvent.change(input, { target: { files: [f] } });
    fireEvent.click(await screen.findByRole('button', { name: '건강보험 증권 받기' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.type).toBe('application/pdf');
    expect(saved[0]!.size).toBe(new TextEncoder().encode('증권 비밀 내용').length);
    expect(api.calls.find((c) => c.key === 'POST /v1/files')!.body).toMatchObject({ purpose: 'policy_certificate', ownerUserId: USER });
    expect(JSON.stringify(api.calls.map((c) => c.body))).not.toContain('증권.pdf');
    expect(new TextDecoder().decode(cipher)).not.toContain('증권 비밀');
    fireEvent.click(screen.getByRole('button', { name: '건강보험 증권 떼기' }));
    expect(cert).not.toBeNull();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '떼기' }));
    expect(await screen.findByLabelText('건강보험 증권 올리기')).toBeTruthy();
  });
  it('남의 고객이면 조직 owner는 받기·떼기·올리기가 없고, assistant는 올릴 수 있되 형식을 검사한다', async () => {
    signedIn(fresh());
    const other = '12121212-1212-4212-8212-121212121212';
    const api = fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail({ ownerUserId: other })],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/policies`]: () => [200, { items: [{ ...base, certificate: { fileId: FILE, mime: 'application/pdf' }, version: 1 }, { ...base, id: 'p2', productName: '암보험', certificate: null, version: 1, contractStatus: 'planned' }], monthlyPremiumKrw: 0, unknownCount: 0 }],
    });
    renderApp(`/customers/${C1}?open=policies`);
    expect(await screen.findByText('증권 있음')).toBeTruthy();
    // 기존 보험·신규 제안을 나눠 증권 1건당 카드 1장(2026-11-26, 0078)
    expect(within(screen.getByRole('list', { name: '기존 보험 목록' })).getByRole('listitem', { name: '건강보험 증권' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: '신규 제안 목록' })).getByRole('listitem', { name: '암보험 증권' })).toBeTruthy();
    // 쓸 수 없으면 상태는 표시만, 제안의 [계약 완료]도 없다
    expect(within(screen.getByRole('listitem', { name: '건강보험 증권' })).getByText('유지')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: '건강보험 상태' })).toBeNull();
    expect(screen.queryByRole('button', { name: '암보험 계약 완료' })).toBeNull();
    expect(screen.queryByRole('button', { name: '건강보험 증권 받기' })).toBeNull();
    expect(screen.queryByRole('button', { name: '건강보험 증권 떼기' })).toBeNull();
    expect(screen.queryByLabelText('암보험 증권 올리기')).toBeNull();
    act(() => signedIn({ ...fresh(), memberships: [{ tenantId: T1, tenantName: 'x', kind: 'organization', role: 'assistant' }] }));
    fireEvent.change(await screen.findByLabelText('암보험 증권 올리기'), { target: { files: [new File(['x'], 'a.html', { type: 'text/html' })] } });
    expect(await screen.findByText('JPG·PNG 사진 또는 PDF만 올릴 수 있습니다.')).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'POST /v1/files')).toBe(false);
  });
});

describe('동의', () => {
  // 동의는 고객이 미청구 조회 링크에서 한다. 고객 상세는 기본 정보 안에 상태만 보여 주고 받는 UI(종이 업로드)는 없다
  const consentApi = (ready: boolean) =>
    fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/consents`]: () => [200, { ready, statuses: [] }],
    });
  it('5종이 모두 유효하면 기본 정보에 "동의 완료"만', async () => {
    signedIn();
    const api = consentApi(true);
    renderApp(`/customers/${C1}?view=info`);
    const row = (await screen.findByText('개인정보 동의')).parentElement!;
    expect(await within(row).findByText('동의 완료')).toBeTruthy();
    expect(screen.queryByLabelText(/서명된 동의서/)).toBeNull();
    expect(api.calls.some((c) => c.key === 'GET /v1/consent-documents')).toBe(false);
  });

  it('아직이면 "동의 전"과 링크에서 받는다는 안내', async () => {
    signedIn();
    consentApi(false);
    renderApp(`/customers/${C1}?view=info`);
    const row = (await screen.findByText('개인정보 동의')).parentElement!;
    expect(await within(row).findByText('동의 전')).toBeTruthy();
    expect(within(row).getByText(/미청구 조회 링크를 보내면 고객이 링크에서 동의합니다/)).toBeTruthy();
  });
});

describe('신규 계약 = 실적(0078)', () => {
  const base = { id: 'p1', customerId: C1, insurerId: null, line: null, productName: '건강보험', policyNumber: null, contractorCustomerId: C1, contractorName: null, insuredCustomerId: C1, insuredName: null, premiumKrw: 40000, contractDate: null, endTermCode: null, endTermText: null, paymentTermCode: null, paymentTermText: null, status: 'active', maturityDate: null, maturingSoon: false, contractStatus: 'existing', keepStatus: 'in_force', certificate: null, insurerName: null, riders: null, version: 1 };
  const setup = (items: object[]) => {
    signedIn();
    let list = items as Record<string, unknown>[];
    return fakeApi({
      [`GET /v1/customers/${C1}`]: () => [200, detail()],
      'GET /v1/me/features': () => [200, { features: {} }],
      [`GET /v1/customers/${C1}/policies`]: () => [200, { items: list, monthlyPremiumKrw: 0, unknownCount: 0 }],
      'PATCH /v1/policies/p1': (b) => ((list = list.map((p) => (p.id === 'p1' ? { ...p, ...(b as object), version: 2 } : p))), [200, list[0]]),
      [`POST /v1/customers/${C1}/policies`]: (b) => [201, { ...base, id: 'p9', ...(b as object) }],
    });
  };

  it('카드 상태를 실효로 바꾸면 그 칸만 바꿔 보낸다', async () => {
    const api = setup([base]);
    renderApp(`/customers/${C1}?open=policies`);
    const select = (await screen.findByRole('combobox', { name: '건강보험 상태' })) as HTMLSelectElement;
    expect(select.value).toBe('in_force');
    fireEvent.change(select, { target: { value: '' } });
    expect(api.calls.some((c) => c.key === 'PATCH /v1/policies/p1')).toBe(false);
    fireEvent.change(select, { target: { value: 'lapsed' } });
    await waitFor(() => expect(api.calls.find((c) => c.key === 'PATCH /v1/policies/p1')?.body).toMatchObject({ version: 1, keepStatus: 'lapsed', contractStatus: 'existing', premium: 40000 }));
  });

  it('제안의 [계약 완료]는 신규 계약으로 바꾸고 계약일이 없으면 오늘로, 보험료가 없으면 막는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T16:00:00Z')); // KST 12월 16일 01시
    onTestFinished(() => void vi.useRealTimers());
    const api = setup([{ ...base, contractStatus: 'planned' }, { ...base, id: 'p2', productName: '암보험', premiumKrw: null, contractStatus: 'planned' }]);
    renderApp(`/customers/${C1}?open=policies`);
    fireEvent.click(await screen.findByRole('button', { name: '암보험 계약 완료' }));
    expect(await screen.findByText('신규 계약은 계약일과 월 보험료를 넣어 주세요.')).toBeTruthy();
    expect(api.calls.some((c) => c.key.startsWith('PATCH'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '건강보험 계약 완료' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === 'PATCH /v1/policies/p1')?.body).toMatchObject({ contractStatus: 'new', contractDate: '2026-12-16', premium: 40000 }));
    expect(await within(await screen.findByRole('list', { name: '신규 계약 목록' })).findByRole('listitem', { name: '건강보험 증권' })).toBeTruthy();
  });

  it('신규 계약으로 추가하려면 계약일·월 보험료가 있어야 한다', async () => {
    const api = setup([]);
    renderApp(`/customers/${C1}?open=policies`);
    fireEvent.click(await screen.findByRole('button', { name: '증권 추가' }));
    fireEvent.click(screen.getByRole('radio', { name: '신규 계약(내 실적)' }));
    type(/^상품명/, '새 건강보험');
    type(/^월 보험료/, '55,000');
    fireEvent.click(screen.getByRole('button', { name: '계약 저장' }));
    expect(await screen.findByText('신규 계약은 계약일과 월 보험료를 넣어 주세요.')).toBeTruthy();
    type(/^계약일/, '2026-12-03');
    fireEvent.click(screen.getByRole('button', { name: '계약 저장' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === `POST /v1/customers/${C1}/policies`)?.body).toMatchObject({ contractStatus: 'new', premium: 55000, contractDate: '2026-12-03' }));
  });
});

it('새 고객 기본정보가 먼저 도착할 때 이전 고객 계좌를 보이지 않는다', async () => {
  signedIn();
  const C2 = '66666666-6666-4666-8666-666666666666';
  let release: () => void = () => {};
  const slow = new Promise<void>((r) => (release = r));
  const acc = (id: string, number: string, holderName: string) => ({
    id,
    bankName: '가나은행',
    label: null,
    number,
    holderName,
    encrypted: false,
    createdAt: 'x',
  });
  fakeApi({
    [`GET /v1/customers/${C1}`]: () => [200, detail()],
    [`GET /v1/customers/${C2}`]: () => [200, detail({ id: C2, name: '김배우' })],
    'GET /v1/me/features': () => [200, { features: { customer_account_storage: true } }],
    [`GET /v1/customers/${C1}/accounts`]: () => [200, { items: [acc('a1', '110-000-000000', '홍길동')] }],
    [`GET /v1/customers/${C2}/accounts`]: async () => (
      await slow,
      [200, { items: [acc('a9', '330-99-9999', '김배우')] }]
    ),
    [`GET /v1/customers/${C1}/relations`]: () => [
      200,
      { items: [{ relatedCustomerId: C2, relatedName: '김배우', relationCode: '가족' }] },
    ],
  });
  renderApp(`/customers/${C1}?view=info`);
  expect(await screen.findByText(/110-000-000000 · 홍길동/)).toBeTruthy();
  fireEvent.click(await screen.findByRole('link', { name: '가족 · 김배우' }));
  expect(await screen.findByRole('heading', { level: 1, name: '김배우' })).toBeTruthy();
  // 관계 링크는 그 고객의 [조회 결과]로 연다 — 계좌가 있는 [기본 정보]로 옮겨 본다
  fireEvent.mouseDown(screen.getByRole('tab', { name: '기본 정보' }), { button: 0 });
  const prev = Boolean(screen.queryByText(/110-000-000000/));
  const copy = Boolean(screen.queryByRole('button', { name: '가나은행 계좌번호 복사' }));
  release();
  expect(await screen.findByText(/330-99-9999 · 김배우/)).toBeTruthy();
  expect({ prev, copy }).toEqual({ prev: false, copy: false });
});
it('파일 등록 중 조직이 바뀌면 새 조직으로 남은 고객을 넣지 않는다', async () => {
  const ctx = (id: string) =>
    ME(
      id,
      [T1, T2].map((tenantId, i) => ({ tenantId, tenantName: '가상조직' + i, kind: 'org', role: 'owner' })),
    );
  const change = (id: string) =>
    store.dispatch(sessionActions.setSession({ me: ctx(id), accessToken: id === T1 ? 'mock1' : 'mock2' }));
  change(T1);
  const api = fakeApi({ 'POST /v1/customers': () => [201, detail()] });
  const rows = buildImportReport([['이름'], ['가상고객가'], ['가상고객나']], []).rows.map((r) => ({
    rowNumber: r.rowNumber,
    fields: r.value!,
    rrn: null,
  }));
  expect(rows).toHaveLength(2);
  const outcome = await store.dispatch(
    importCustomers(rows, {
      allowDuplicate: false,
      onProgress: (n) => {
        if (n === 1) change(T2);
      },
    }),
  );
  expect(outcome.map((x) => x.status)).toEqual(['created', 'failed']);
  expect(api.calls.filter((c) => c.key === 'POST /v1/customers').map((c) => c.auth)).toEqual(['Bearer mock1']);
});

it('평문 계좌를 청구 지급계좌로 읽으면 이전용 암호문을 요청하지 않는다', async () => {
  signedIn(fresh());
  const api = fakeApi({
    [`GET /v1/customers/${C1}/accounts`]: () => [
      200,
      { items: [{ id: 'p1', bankName: '가상은행', holderName: '가상고객', number: '000-00', encrypted: false }] },
    ],
  });
  const { readCustomerAccountForPayout } = await import('../src/features/claims/flows');
  expect(await store.dispatch(readCustomerAccountForPayout(C1, 'p1'))).toEqual({
    payout_bank: '가상은행',
    payout_account_holder: '가상고객',
    payout_account_number: '000-00',
  });
  expect(api.calls.map((c) => c.key)).toEqual([`GET /v1/customers/${C1}/accounts`]);
});

it('고객 삭제 뒤 실적 탭에 재진입하면 이전 고객 계약은 빠진다', async () => {
  signedIn();
  const month = '2026-12';
  let deleted = false;
  fakeApi({
    ['GET /v1/performance?month=' + month]: () => [
      200,
      {
        contracts: deleted ? [] : [{ customerId: C1, productName: '예시상품' }],
        targets: [],
        teams: [],
        members: [],
        assignedPlannerIds: [],
        team: null,
      },
    ],
    ['DELETE /v1/customers/' + C1]: () => {
      deleted = true;
      return [204, null];
    },
  });
  const open = () => store.dispatch(generatedApi.endpoints.getPerformanceSources.initiate({ month }));
  const sub = open();
  expect((await sub.unwrap()).contracts.length).toBe(1);
  sub.unsubscribe();
  await new Promise((r) => setTimeout(r, 25));
  await store.dispatch(generatedApi.endpoints.deleteCustomer.initiate({ id: C1 })).unwrap();
  expect(deleted).toBe(true);
  const back = open();
  const seen = (await back.unwrap()).contracts.length;
  back.unsubscribe();
  expect(seen).toBe(0);
});

it('기한이 지난 대기 링크가 있으면 새 링크를 만들 수 있다', async () => {
  signedIn();
  const api = fakeApi({
    [`GET /v1/customers/${C1}`]: () => [200, detail()],
    'GET /v1/me/features': () => [200, { features: {} }],
    [`GET /v1/customers/${C1}/unclaimed-links`]: () => [
      200,
      {
        items: [
          {
            id: 'l7',
            status: 'pending',
            expiresAt: '2020-12-12T00:00:00.000Z',
            openedAt: null,
            submittedAt: null,
            inputFileId: null,
          },
        ],
      },
    ],
    [`POST /v1/customers/${C1}/unclaimed-links`]: () => [
      201,
      { requestId: 'l9', link: 'https://example.test/u#tok', expiresAt: '2099-12-12T00:00:00.000Z' },
    ],
  });
  renderApp('/customers/' + C1);
  const button = (await screen.findByRole('button', { name: /조회 링크 (다시 )?보내기/ })) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  const dialog = await screen.findByRole('dialog', { name: '조회 링크' });
  const noOption = !!within(dialog).queryByText(/회수한 뒤 새로 만들어/);
  const posts = api.calls.filter((c) => c.key === 'POST /v1/customers/' + C1 + '/unclaimed-links').length;
  expect({ noOption, posts }).toEqual({ noOption: false, posts: 1 });
});

it('목록을 읽는 사이 다른 기기가 계좌를 이전하면 최신 지급계좌를 다시 읽는다', async () => {
  signedIn(fresh());
  const { readCustomerAccountForPayout } = await import('../src/features/claims/flows');
  let migrated = false;
  const account = {
    id: 'a1',
    bankName: '가상은행',
    holderName: '가상고객',
    number: '001-01',
    encrypted: false,
    version: 2,
  };
  const api = fakeApi({
    ['GET /v1/customers/' + C1 + '/accounts']: () => [
      200,
      { items: [migrated ? account : { ...account, holderName: null, number: null, encrypted: true, version: 1 }] },
    ],
    ['GET /v1/customers/' + C1 + '/accounts/a1/sensitive']: () => {
      migrated = true;
      return [404, { error: { code: 'not_found', message: '이미 이전함' } }];
    },
  });
  expect(await store.dispatch(readCustomerAccountForPayout(C1, 'a1'))).toEqual({
    payout_bank: account.bankName,
    payout_account_holder: account.holderName,
    payout_account_number: account.number,
  });
  expect(api.calls).toHaveLength(3);
});

it('다른 기기에서 이미 옮긴 구형 계좌는 다시 저장하지 않고 화면을 갱신한다', async () => {
  signedIn(fresh());
  let migrated = false;
  const account = {
    id: 'a1',
    bankName: '가상은행',
    holderName: '가상고객',
    number: '001-01',
    encrypted: false,
    version: 2,
  };
  const api = fakeApi({
    ['GET /v1/customers/' + C1]: () => [200, detail()],
    'GET /v1/me/features': () => [200, { features: { customer_account_storage: true } }],
    ['GET /v1/customers/' + C1 + '/accounts']: () => [
      200,
      { items: [migrated ? account : { ...account, holderName: null, number: null, encrypted: true, version: 1 }] },
    ],
    ['GET /v1/customers/' + C1 + '/accounts/a1/sensitive']: () => {
      migrated = true;
      return [404, { error: { code: 'not_found', message: '이미 이전함' } }];
    },
  });
  renderApp('/customers/' + C1 + '?view=info');
  expect(await screen.findByText(/001-01 · 가상고객/)).toBeTruthy();
  expect(api.calls.filter((c) => c.key.startsWith('PUT '))).toHaveLength(0);
});

it('다른 조직으로 바꾼 뒤에는 이전 고객의 진료 메모를 옮기지 않는다', async () => {
  const { migrateLegacyMedicalNote } = await import('../src/features/customers/flows');
  const { keyPair, publicKey } = await keystore.generate();
  await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
  signedIn(fresh());
  const recipients = [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm' as const, publicKey }];
  const { dataKey, envelopes } = await encryptFieldsForRecipients({ tenantId: T1, generation: 1, recipients }, [
    { fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note, plaintext: NOTE },
  ]);
  const wraps = dataKey.wraps.map((w) => ({ dataKeyId: dataKey.id, ...w }));
  const api = fakeApi({
    ['GET /v1/customers/' + C1 + '/sensitive']: () => [200, { medicalNoteEnc: envelopes[0], wraps }],
  });
  const crypto = await import('../src/platform/keystore');
  const decrypt = crypto.decryptEnvelopes;
  const spy = vi.spyOn(crypto, 'decryptEnvelopes').mockImplementationOnce(async (...args) => {
    const result = await decrypt(...args);
    signedIn(ME(T2));
    return result;
  });
  onTestFinished(() => spy.mockRestore());
  await store.dispatch(migrateLegacyMedicalNote(C1, 1));
  expect(spy).toHaveBeenCalledOnce();
  expect(api.calls.filter((c) => c.key.startsWith('PUT '))).toHaveLength(0);
});
