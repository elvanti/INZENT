// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { fakeApi, ME, renderApp, signedIn, T1 } from '../app-harness';

// 조직 팩스(팝빌) 설정: 대표·관리자가 조직 키를 넣으면 구성원 모두가 그 계정으로 보낸다. 비밀 키는 다시 보여 주지 않는다
const NONE = { available: true, configured: false, linkId: null, corpNum: null, senderNumber: null, testMode: false, updatedAt: null };
const SAVED = { available: true, configured: true, linkId: 'INZENT_TEST', corpNum: '1234567890', senderNumber: '0212345678', testMode: true, updatedAt: '2026-12-04T03:00:00Z' };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const setup = (setting: object, extra: Record<string, () => [number, unknown]> = {}) => {
  signedIn();
  const api = fakeApi({
    'GET /v1/tenant/members': () => [200, { members: [] }],
    'GET /v1/tenant/assistant-assignments': () => [200, { items: [] }],
    'GET /v1/tenant/fax-setting': () => [200, setting],
    ...extra,
  });
  renderApp('/organization');
  return api;
};
const puts = (api: ReturnType<typeof fakeApi>) => api.calls.filter((c) => c.key === 'PUT /v1/tenant/fax-setting').map((c) => c.body);

describe('조직 팩스 설정', () => {
  it('처음에는 비밀 키까지 넣어야 저장할 수 있고, 기본은 테스트 환경, 입력값 그대로 보낸다', async () => {
    const api = setup(NONE, { 'PUT /v1/tenant/fax-setting': () => [200, SAVED] });
    expect(await screen.findByText(/설정 안 됨/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^연동 아이디/), { target: { value: 'INZENT_TEST' } });
    fireEvent.change(screen.getByLabelText(/^사업자번호/), { target: { value: '123-45-67890' } });
    fireEvent.change(screen.getByLabelText(/^발신번호/), { target: { value: '02-1234-5678' } });
    const save = () => screen.getByRole('button', { name: '확인하고 저장' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^비밀 키/), { target: { value: 'ZmFrZQ==' } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(puts(api)).toEqual([
        { linkId: 'INZENT_TEST', secretKey: 'ZmFrZQ==', corpNum: '123-45-67890', senderNumber: '02-1234-5678', testMode: true },
      ]),
    );
  });

  it('저장된 뒤에는 비밀 키를 비워 두면 보내지 않는다, 팝빌 거절 문구를 보여 준다', async () => {
    const api = setup(SAVED, {
      'PUT /v1/tenant/fax-setting': () => [422, { error: { code: 'fax_setting_rejected', message: '팝빌이 이 연동 정보를 받지 않았습니다.' } }],
    });
    expect(await screen.findByText(/사용 중\(테스트 환경\)/)).toBeTruthy();
    expect((screen.getByLabelText(/^연동 아이디/) as HTMLInputElement).value).toBe('INZENT_TEST');
    expect((screen.getByLabelText(/^비밀 키/) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: '확인하고 저장' }));
    expect(await screen.findByText('팝빌이 이 연동 정보를 받지 않았습니다.')).toBeTruthy();
    expect(puts(api)).toEqual([{ linkId: 'INZENT_TEST', corpNum: '1234567890', senderNumber: '0212345678', testMode: true }]);
  });

  it('설계사에게는 팩스 설정이 보이지 않는다', async () => {
    signedIn(ME(T1, [{ tenantId: T1, tenantName: '김설계 사무소', kind: 'personal', role: 'planner' }]));
    fakeApi({ 'GET /v1/org/chart': () => [200, { teams: [], members: [] }] });
    renderApp('/organization');
    // 설계사는 구성원·초대 탭(팩스 설정이 있는 곳)이 없다
    expect(await screen.findByRole('tab', { name: '조직도' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: '구성원·초대' })).toBeNull();
    expect(screen.queryByText('팩스(팝빌)')).toBeNull();
  });
});
