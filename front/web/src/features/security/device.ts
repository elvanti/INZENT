// 이 기기 키 등록·연결(TASK-031 웹). 첫 기기(또는 분실 파기 뒤 재시작)만 여기서 등록한다 — 두 번째 기기부터는 기존 기기 승인(D-053 T1-3, features/devices).
import { authApi, type Me } from '../../platform/api';
import { keystore, WRAP_ALG_P256 } from '../../platform/keystore';
import { selectSession, sessionActions } from '../../state/sessionSlice';
import { store } from '../../state/store';

export const localDeviceId = async (userId: string) => (await keystore.load(userId))?.deviceId ?? null;

export type DeviceState =
  | { kind: 'linked'; deviceId: string } // 이 브라우저에 키가 있고 세션에 연결됨
  | { kind: 'local_unlinked'; deviceId: string } // 키가 있고 서버에서도 사용 중인데 이 세션에 연결되지 않음
  | { kind: 'pending'; deviceId: string } // 이 브라우저 키가 기기 추가 승인 대기 중(D-053 T1-3)
  | { kind: 'none_first' } // 서버에 사용 중인 기기가 없음 → 첫 기기(또는 파기 뒤 재시작)로 등록 가능
  | { kind: 'none_other' }; // 다른 기기가 이미 있음 → 기존 기기 승인으로 추가

export async function deviceState(token: string, me: Me): Promise<DeviceState> {
  const [local, pending] = await Promise.all([keystore.load(me.user.id), keystore.loadPending(me.user.id)]);
  if (local && me.security.sessionDeviceId === local.deviceId) return { kind: 'linked', deviceId: local.deviceId };
  const { items } = await authApi.devices(token);
  // 이 브라우저 키의 서버 상태: 폐기됐거나 없으면(취소된 등록·파기된 세대) 남은 키는 쓸 수 없으니 없는 것으로 본다
  const status = local ? items.find((d) => d.id === local.deviceId)?.status : undefined;
  if (local && status === 'active') return { kind: 'local_unlinked', deviceId: local.deviceId };
  // 기기 추가 대기 키는 키스토어 대기 행에 있다(D-053 T1-3). 승인됐으면 추가 요청 화면이 사용 중 키로 올린다
  const pendingStatus = pending ? items.find((d) => d.id === pending.deviceId)?.status : undefined;
  if (pending && (pendingStatus === 'pending' || pendingStatus === 'active'))
    return { kind: 'pending', deviceId: pending.deviceId };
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
  store.dispatch(
    sessionActions.setSession({ accessToken: r.accessToken, me: await authApi.me(r.accessToken), guard: true }),
  );
}
