// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { fakeApi, signedIn } from '../../app-harness';
import { customersApi } from '../../../src/features/customers/api';
import { ReentryNotice } from '../../../src/features/key-loss';
import { baseApi } from '../../../src/platform/api/baseApi';
import { store } from '../../../src/state/store';

const ID = '55555555-5555-4555-8555-555555555555';
const PATH = `GET /v1/sensitive-reentries?entityType=customer&entityId=${ID}`;
const show = () => {
  store.dispatch(baseApi.util.resetApiState());
  signedIn();
  return render(
    <Provider store={store}>
      <ReentryNotice entityType="customer" entityId={ID} />
    </Provider>,
  );
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ReentryNotice', () => {
  it('열린 항목 이름을 보이고, 민감 값을 저장하면 다시 조회해 사라진다', async () => {
    let items = [
      { field: 'medical_note_enc', createdAt: 'x' },
      { field: 'rrn_enc', createdAt: 'x' },
    ];
    fakeApi({
      [PATH]: () => [200, { items }],
      [`PUT /v1/customers/${ID}/sensitive`]: () => ((items = []), [200, { id: ID, version: 2, hasRrn: true, hasMedicalNote: true }]),
    });
    show();
    expect((await screen.findByRole('status')).textContent).toContain('진료 메모, 주민등록번호');
    await store.dispatch(customersApi.endpoints.putCustomerSensitive.initiate({ id: ID, body: { version: 1 } }, { track: false }));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });
  it('없거나 조회에 실패하면 아무것도 보이지 않는다', async () => {
    for (const res of [[200, { items: [] }], [403, { error: { code: 'forbidden', message: 'x' } }]] as [number, unknown][]) {
      const api = fakeApi({ [PATH]: () => res });
      const { container } = show();
      await waitFor(() => expect(api.calls.length).toBeGreaterThan(0));
      await new Promise((r) => setTimeout(r, 50));
      expect(container.textContent).toBe('');
      cleanup();
    }
  });
});
