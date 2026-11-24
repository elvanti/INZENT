// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { keystore } from '../../../src/platform/keystore';
import { ME, T1, fakeApi, renderApp, signedIn } from '../../app-harness';

// FN-057 반박 검토 H1·H2·L1: 메모를 입력하지 않은 저장은 메모를 보내지 않는다, 고객을 옮기면 입력 중 평문을 버린다, 취소하면 입력을 비운다
const USER = '33333333-3333-4333-8333-333333333333';
const DEV = '44444444-4444-4444-8444-444444444444';
const A = '55555555-5555-4555-8555-555555555555';
const B = '66666666-6666-4666-8666-666666666666';
const detail = (id: string, name: string) => ({
  id, ownerUserId: USER, createdByUserId: USER, customerType: 'managed', name, phone: null, birthDate: null, gender: null, rrnMasked: null, jobCode: null, jobText: null,
  workplaceName: null, homeAddress: null, homeAddressDetail: null, officeAddress: null, officeAddressDetail: null, isDriver: null, memo: null, createdVia: 'manual',
  version: 1, updatedAt: '2026-11-19T00:00:00Z',
});
async function open() {
  const { keyPair, publicKey } = await keystore.generate();
  await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
  signedIn({ ...ME(T1), security: { totpEnabled: true, keySetupDoneAt: 'x', sessionDeviceId: DEV, mfaAt: Math.floor(Date.now() / 1000) } });
  const api = fakeApi({
    [`GET /v1/customers/${A}`]: () => [200, detail(A, '홍길동')],
    [`GET /v1/customers/${B}`]: () => [200, detail(B, '김배우')],
    'GET /v1/me/features': () => [200, { features: { customer_rrn_storage: true } }],
    [`GET /v1/customers/${A}/relations`]: () => [200, { items: [{ relatedCustomerId: B, relatedName: '김배우', relationCode: '배우자' }] }],
    [`GET /v1/recipient-keys?ownerUserId=${USER}`]: () => [200, { ownerUserId: USER, generation: 1, keys: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] }],
    [`GET /v1/customers/${A}/sensitive`]: () => [200, { rrnEnc: null, medicalNoteEnc: null, wraps: [] }],
    [`PUT /v1/customers/${A}/sensitive`]: () => [200, { id: A, version: 2, hasRrn: true, hasMedicalNote: true }],
  });
  renderApp(`/customers/${A}`);
  await screen.findByRole('button', { name: '새로 쓰기' });
  return api;
}
const panel = () => within(screen.getByRole('region', { name: '진료 메모 (암호화)' }));
const rrnInput = () => screen.findByLabelText('주민등록번호 앞 6자리') as Promise<HTMLInputElement>;
const typeRrn = async () => {
  fireEvent.change(await rrnInput(), { target: { value: '900101' } });
  fireEvent.change(screen.getByLabelText('주민등록번호 뒤 7자리'), { target: { value: '1234567' } });
};
const note = () => screen.getByLabelText('진료 메모') as HTMLTextAreaElement;
const save = () => screen.getByRole('button', { name: '암호화해 저장' }) as HTMLButtonElement;
const puts = (api: Awaited<ReturnType<typeof open>>) => api.calls.filter((c) => c.key.startsWith('PUT ')).map((c) => Object.keys(c.body as object).sort());

beforeEach(async () => {
  await keystore.forget(USER);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('고객 민감 항목 입력', () => {
  it('H1(a): 열지 않고 주민번호만 저장하면 메모는 보내지 않고, 다시 보기 전 상태로 돌아간다', async () => {
    const api = await open();
    fireEvent.click(screen.getByRole('button', { name: '새로 쓰기' }));
    expect(save().disabled).toBe(true);
    await typeRrn();
    fireEvent.click(save());
    await waitFor(() => expect(panel().getByRole('button', { name: '새로 쓰기' })).toBeTruthy());
    expect(puts(api)).toEqual([['dataKey', 'rrnEnc', 'version']]);
    expect(panel().queryByRole('button', { name: '수정' })).toBeNull();
  });

  it('H1(b): 열어 보니 둘 다 비어 있고 주민번호만 입력하면 메모는 보내지 않는다', async () => {
    const api = await open();
    fireEvent.click(screen.getByRole('button', { name: '보기' }));
    await waitFor(() => expect(panel().getByRole('button', { name: '수정' })).toBeTruthy());
    fireEvent.click(panel().getByRole('button', { name: '수정' }));
    await typeRrn();
    fireEvent.click(save());
    await waitFor(() => expect(puts(api)).toEqual([['dataKey', 'rrnEnc', 'version']]));
  });

  it('L1: 취소하면 입력한 주민번호·메모가 남지 않는다', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: '새로 쓰기' }));
    await typeRrn();
    fireEvent.change(note(), { target: { value: '비밀' } });
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    fireEvent.click(screen.getByRole('button', { name: '새로 쓰기' }));
    expect((await rrnInput()).value).toBe('');
    expect(note().value).toBe('');
  });

  it('H2: 관계 고객으로 옮기면 입력 중이던 메모가 보이지 않는다', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: '새로 쓰기' }));
    fireEvent.change(note(), { target: { value: 'A의 비밀 메모' } });
    fireEvent.click(await screen.findByRole('link', { name: '배우자 · 김배우' }));
    await screen.findByRole('heading', { name: '김배우' });
    fireEvent.click(await screen.findByRole('button', { name: '새로 쓰기' }));
    expect(note().value).toBe('');
  });
});
