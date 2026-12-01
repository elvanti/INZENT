// 암호화 파일 열기: 이 기기 키로 복호화해 바이트를 돌려준다(청구서 PDF·증권 파일 등). 평문은 호출자의 지역 변수에만 두고 store·캐시에 넣지 않는다.
// 파일 키는 민감 응답이라 keepUnusedDataFor 0, 암호문은 track:false 변이로 받아 mutations에 남지 않는다. 최근 MFA(step-up)는 호출 전에 확보한다.
import { createFieldCrypto, envelopeBytes, keystore } from '../../platform/keystore';
import { selectSession } from '../../state/sessionSlice';
import type { Flow } from '../../state/store';
import { claimsApi } from './api';
import { claimPdfApi } from './pdf/api';

export function openEncryptedFile(fileId: string): Flow<Uint8Array> {
  return async (dispatch, getState) => {
    const me = selectSession(getState()).me!;
    const key = await dispatch(
      claimsApi.endpoints.getFileKey.initiate({ id: fileId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    const cipher = await dispatch(
      claimPdfApi.endpoints.fetchFileCipher.initiate({ id: fileId }, { track: false }),
    ).unwrap();
    return createFieldCrypto(keystore.forUser(me.user.id)).decryptField({
      tenantId: me.activeTenantId!,
      fieldType: 'file',
      envelope: envelopeBytes(cipher),
      wrap: {
        dataKeyId: key.dataKeyId,
        deviceKeyId: me.security.sessionDeviceId ?? '',
        alg: key.alg,
        enc: envelopeBytes(key.enc),
        wrappedDek: envelopeBytes(key.wrappedDek),
      },
    });
  };
}
