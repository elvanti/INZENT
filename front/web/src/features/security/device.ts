// 이 기기 키 등록·연결(TASK-031 웹). 첫 기기만 여기서 등록한다 — 두 번째 기기부터는 기존 기기 승인(N29 결정 대기).
import { authApi, type Me } from '../../platform/api';
import { keystore, WRAP_ALG_P256 } from '../../platform/keystore';
import { selectSession, sessionActions } from '../../state/sessionSlice';
import { store } from '../../state/store';

export const localDeviceId = async (userId: string) => (await keystore.load(userId))?.deviceId ?? null;

export type DeviceState =
  | { kind: 'linked'; deviceId: string } // 이 브라우저에 키가 있고 세션에 연결됨
  | { kind: 'local_unlinked'; deviceId: string } // 키는 있는데 서버가 연결을 거부(회수 등)
  | { kind: 'none_first' } // 서버에 기기가 하나도 없음 → 첫 기기로 등록 가능
  | { kind: 'none_other' }; // 다른 기기가 이미 있음 → 승인 흐름 필요(준비 중)

export async function deviceState(token: string, me: Me): Promise<DeviceState> {
  const local = await keystore.load(me.user.id);
  if (local)
    return me.security.sessionDeviceId === local.deviceId
      ? { kind: 'linked', deviceId: local.deviceId }
      : { kind: 'local_unlinked', deviceId: local.deviceId };
  const { items } = await authApi.devices(token);
  return items.some((d) => d.status === 'active') ? { kind: 'none_other' } : { kind: 'none_first' };
}

/** 첫 기기 등록: 키 생성(extractable:false) → 서버 등록 → IndexedDB 저장 → 키 설정 확인. 새 access(dev 포함)로 세션 갱신 */
export async function registerThisDeviceFirst(label: string): Promise<void> {
  const { accessToken, me } = selectSession(store.getState());
  if (!accessToken || !me) throw new Error('로그인이 필요합니다.');
  const { keyPair, publicKey } = await keystore.generate();
  const standalone = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
  const r = await authApi.registerFirstDevice(accessToken, {
    publicKey,
    alg: WRAP_ALG_P256,
    platform: standalone ? 'pwa' : 'browser',
    label: label.slice(0, 50) || undefined,
  });
  // 서버 등록 뒤 저장이 실패하면 이 키는 영영 못 쓴다 — 오류를 그대로 보여 준다(복구는 분실 선언 흐름, N31)
  await keystore.save({ userId: me.user.id, deviceId: r.deviceId, alg: WRAP_ALG_P256, keyPair });
  await authApi.keySetupAck(r.accessToken);
  store.dispatch(sessionActions.setSession({ accessToken: r.accessToken, me: await authApi.me(r.accessToken) }));
}
