// 기기 키쌍(L1, D-024). 개인키는 extractable:false CryptoKey 핸들로만 다루고 바이트로 꺼내는 API 는 없다.
// 보관(IndexedDB)은 TASK-031 이 CryptoKey 를 그대로 structured clone 한다.
import { copy, subtle, type Bytes } from './bytes.js';
import { CryptoCoreError } from './errors.js';
import { assertWrapAlg, WRAP_ALG_P256, type WrapAlg } from './hpke.js';

const EC = { name: 'ECDH', namedCurve: 'P-256' } as const;

export interface DeviceKeyPair {
  readonly alg: WrapAlg;
  /** extractable:false. exportKey 는 InvalidAccessError 로 거부된다. */
  readonly privateKey: CryptoKey;
  readonly publicKey: CryptoKey;
}

export async function generateDeviceKeyPair(alg: string = WRAP_ALG_P256): Promise<DeviceKeyPair> {
  assertWrapAlg(alg);
  const kp = (await subtle().generateKey(EC, false, ['deriveBits'])) as CryptoKeyPair;
  return Object.freeze({ alg, privateKey: kp.privateKey, publicKey: kp.publicKey });
}

/** 개인키를 받는 공개 함수 진입부 검사. extractable 개인키(실수로 저장·생성된 키)를 거부한다. */
export function assertNonExtractable(pair: DeviceKeyPair): void {
  if (pair.privateKey.extractable !== false) throw new CryptoCoreError('PRIVATE_KEY_EXTRACTABLE');
}

/** 서버 등록용 공개키 raw(P-256 비압축 65B, schema device_key.public_key). */
export async function exportDevicePublicKey(pair: DeviceKeyPair): Promise<Bytes> {
  assertNonExtractable(pair);
  return new Uint8Array(await subtle().exportKey('raw', pair.publicKey));
}

export async function importDevicePublicKey(alg: string, publicKeyRaw: Uint8Array): Promise<CryptoKey> {
  assertWrapAlg(alg);
  if (publicKeyRaw.length !== 65 || publicKeyRaw[0] !== 0x04) throw new CryptoCoreError('INVALID_INPUT');
  try {
    return await subtle().importKey('raw', copy(publicKeyRaw), EC, true, []);
  } catch {
    throw new CryptoCoreError('INVALID_INPUT');
  }
}
