// @inzent/crypto-core 공개 API. 브라우저·Node 22 공용(WebCrypto 만 사용). 설명은 README.md.
export { CRYPTO_ERROR_CODES, CryptoCoreError, type CryptoErrorCode } from './errors.js';
export { WRAP_ALG_P256, WRAP_ALGS, type WrapAlg } from './hpke.js';
export { generateDeviceKeyPair, exportDevicePublicKey, type DeviceKeyPair } from './device-key.js';
export {
  MAX_ENCRYPTIONS_PER_DEK,
  createDataKey,
  disposeDataKey,
  wrapDek,
  unwrapDek,
  rewrapDek,
  type DataKey,
  type WrappedDek,
  type WrapRecipient,
  type UnwrapDevice,
} from './data-key.js';
export {
  ENVELOPE_FMT_V1,
  ENVELOPE_ALG_AES256GCM,
  readEnvelopeHeader,
  encryptField,
  decryptField,
  type EnvelopeContext,
  type EnvelopeHeader,
} from './envelope.js';
export {
  createFieldCrypto,
  createMemoryKeystore,
  uuidV7,
  type DeviceKeystore,
  type FieldCryptoOptions,
} from './field-crypto.js';
export { encryptRsaPkcs1 } from './rsa-pkcs1.js';
