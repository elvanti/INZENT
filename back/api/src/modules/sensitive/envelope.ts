// 서버 봉투 암·복호화(D-060 ③). 형식은 crypto-core envelope.ts 와 바이트 단위로 같다(schema §1-1):
//   0 "BZ" | 2 fmt 1 | 3 alg 1 | 4 field_type | 5 dek_id(16) | 21 nonce(12) | 33 ciphertext | 끝 16 GCM tag
//   AAD = "bz1" | tenant_id(16) | dek_id(16) | field_type(1)
// crypto-core DataKey 는 원문 키 바이트로 만들 수 없어(SE-03 남은 이슈 7) node:crypto 로 같은 형식을 만든다.
// 이 파일은 sensitive 모듈 내부 전용이다(경계 R9). 평문을 다루는 함수는 service.ts 를 거쳐서만 쓴다.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const HEADER_LEN = 33;
const TAG_LEN = 16;

const uuidBytes = (id: string): Buffer => {
  const hex = id.replace(/-/g, '');
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) throw new Error('invalid uuid');
  return Buffer.from(hex, 'hex');
};

const aad = (tenantId: string, dekId: string, fieldTypeId: number) =>
  Buffer.concat([Buffer.from('bz1', 'ascii'), uuidBytes(tenantId), uuidBytes(dekId), Buffer.of(fieldTypeId)]);

export function sealEnvelope(
  key: Buffer,
  tenantId: string,
  dekId: string,
  fieldTypeId: number,
  plaintext: Buffer,
): Buffer {
  const nonce = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_LEN });
  c.setAAD(aad(tenantId, dekId, fieldTypeId));
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  return Buffer.concat([Buffer.of(0x42, 0x5a, 1, 1, fieldTypeId), uuidBytes(dekId), nonce, ct, c.getAuthTag()]);
}

/** 헤더 검사(형식·종류·dek)는 호출자가 crypto-core readEnvelopeHeader 로 먼저 한다. 실패하면 이유 없이 던진다 */
export function openEnvelope(
  key: Buffer,
  tenantId: string,
  dekId: string,
  fieldTypeId: number,
  env: Uint8Array,
): Buffer {
  const b = Buffer.from(env.buffer, env.byteOffset, env.byteLength);
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(21, HEADER_LEN), { authTagLength: TAG_LEN });
  d.setAAD(aad(tenantId, dekId, fieldTypeId));
  d.setAuthTag(b.subarray(b.length - TAG_LEN));
  return Buffer.concat([d.update(b.subarray(HEADER_LEN, b.length - TAG_LEN)), d.final()]);
}
