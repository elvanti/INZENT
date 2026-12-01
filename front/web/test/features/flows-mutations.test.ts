// @vitest-environment jsdom
// R39a(검토 M1): 흐름(thunk) 안 mutation은 track:false라 응답(서명자 실명 등)이 state.api.mutations에 남지 않는다. 구독도 남기지 않는다.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keystore } from '../../src/platform/keystore';
import { saveInPersonSignature } from '../../src/features/claims/flows';
import { store } from '../../src/state/store';
import { ME, T1, fakeApi, signedIn } from '../app-harness';

afterEach(() => vi.unstubAllGlobals());

describe('흐름 실행 뒤 store', () => {
  it('대면 서명 흐름 뒤 api.mutations·queries가 비어 있다', async () => {
    const { publicKey } = await keystore.generate();
    signedIn(ME(T1));
    const api = fakeApi({
      'GET /v1/recipient-keys?ownerUserId=u': () => [
        200,
        { ownerUserId: 'u', generation: 1, keys: [{ deviceKeyId: '44444444-4444-4444-8444-444444444444', alg: 'hpke-p256-sha256-aes256gcm', publicKey }] },
      ],
      'POST /v1/files': () => [201, { fileId: 'f1', uploadPath: 'x' }],
      'PUT /v1/files/f1/content': () => [204, null],
      'POST /v1/claims/c1/signatures': (b) => [201, { id: 's1', method: 'in_person', ...(b as object) }],
    });
    const claim = { id: 'c1', ownerUserId: 'u' } as never;
    await store.dispatch(saveInPersonSignature(claim, 'insured', '홍길동', Uint8Array.from([1, 2, 3]), 'p'));
    expect(api.calls.map((c) => c.key)).toContain('POST /v1/claims/c1/signatures');
    const s = store.getState().api;
    expect(Object.keys(s.mutations)).toEqual([]);
    expect(JSON.stringify(s)).not.toContain('홍길동');
    expect(Object.keys(s.subscriptions).flatMap((k) => Object.keys(s.subscriptions[k] ?? {}))).toEqual([]);
  });
});
