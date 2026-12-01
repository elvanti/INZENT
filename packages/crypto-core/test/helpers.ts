import { p256Suite } from '../src/hpke.js';
import type { DeviceKeyPair } from '../src/index.js';

export const fromHex = (h: string): Uint8Array<ArrayBuffer> => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
export const toHex = (b: ArrayBuffer | Uint8Array): string =>
  Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

/**
 * 테스트 전용: 고정 ikm 에서 기기 키쌍을 만든다(RFC 9180 DeriveKeyPair). 실제 기기 키는 generateDeviceKeyPair.
 * @hpke/core 가 만든 개인키는 extractable 이라, 공개 API 검사(PRIVATE_KEY_EXTRACTABLE)를 그대로 통과하도록
 * pkcs8 로 내보낸 뒤 extractable:false 로 다시 import 한다(우회 경로 없음).
 */
export async function deriveTestDevice(ikmHex: string): Promise<DeviceKeyPair> {
  const kp = await deriveExtractableTestKeyPair(ikmHex);
  const pkcs8 = await globalThis.crypto.subtle.exportKey('pkcs8', kp.privateKey);
  const privateKey = await globalThis.crypto.subtle.importKey('pkcs8', pkcs8, EC, false, ['deriveBits']);
  return { alg: 'hpke-p256-sha256-aes256gcm', privateKey, publicKey: kp.publicKey };
}

const EC = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** 거부 테스트용: extractable 개인키 그대로. */
export const deriveExtractableTestKeyPair = (ikmHex: string): Promise<CryptoKeyPair> =>
  p256Suite().kem.deriveKeyPair(fromHex(ikmHex).buffer);
