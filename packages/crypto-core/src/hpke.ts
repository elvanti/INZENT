// DEK 래핑 스위트 레지스트리. alg 문자열은 schema §1-1·§3-2(device_key.alg, data_key_wrap.alg)와 같다.
// 'hpke-x25519-sha256-aes256gcm' 은 schema CHECK 에 있지만 아직 구현하지 않았다(TASK-101) → UNKNOWN_ALG.
import { Aes256Gcm, CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from '@hpke/core';
import { CryptoCoreError } from './errors.js';

export const WRAP_ALG_P256 = 'hpke-p256-sha256-aes256gcm';
export const WRAP_ALGS = [WRAP_ALG_P256] as const;
export type WrapAlg = (typeof WRAP_ALGS)[number];

/** HPKE base 모드, DHKEM(P-256, HKDF-SHA256) / HKDF-SHA256 / AES-256-GCM (RFC 9180 kem 0x0010, kdf 0x0001, aead 0x0002). */
export const p256Suite = (): CipherSuite =>
  new CipherSuite({ kem: new DhkemP256HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });

let cached: CipherSuite | undefined;

export function assertWrapAlg(alg: string): asserts alg is WrapAlg {
  if (!(WRAP_ALGS as readonly string[]).includes(alg)) throw new CryptoCoreError('UNKNOWN_ALG');
}

export function suiteFor(alg: string): CipherSuite {
  assertWrapAlg(alg);
  return (cached ??= p256Suite());
}
