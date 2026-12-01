// 우리 봉투 형식 골든 벡터 생성기. 실행: node packages/crypto-core/scripts/gen-golden.mjs
// src/ 코드를 쓰지 않고 schema §1-1 레이아웃과 @hpke/core·WebCrypto 를 직접 써서 만든다(독립 오라클).
// 입력이 모두 고정이라 다시 돌려도 같은 파일이 나온다. 형식이 바뀌면 이 파일을 고치지 말고 v2 골든을 새로 추가한다.
import { writeFileSync } from 'node:fs';
import { Aes256Gcm, CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from '@hpke/core';

const hex = (b) => Buffer.from(b).toString('hex');
const uuid = (s) => Buffer.from(s.replace(/-/g, ''), 'hex');
const seq = (start, n) => Uint8Array.from({ length: n }, (_, i) => (start + i) & 0xff);

const tenantId = '0190f5c0-0000-7000-8000-000000000001';
const dataKeyId = '0190f5c0-0000-7000-8000-0000000000d1';
const deviceKeyId = '0190f5c0-0000-7000-8000-0000000000a1';
const fieldTypeId = 1;
const plaintext = new TextEncoder().encode('bozone golden v1 / 000000-0000000');
const dek = seq(0x00, 32);
const nonce = seq(0xa0, 12);
const ikmR = new Uint8Array(32).fill(0x11); // 테스트 전용 기기 키 재료(실키 아님)
const ikmE = new Uint8Array(32).fill(0x22);

const subtle = globalThis.crypto.subtle;
const aad = Buffer.concat([Buffer.from('bz1'), uuid(tenantId), uuid(dataKeyId), Buffer.of(fieldTypeId)]);
const key = await subtle.importKey('raw', dek, 'AES-GCM', false, ['encrypt']);
const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad }, key, plaintext));
const envelope = Buffer.concat([Buffer.of(0x42, 0x5a, 1, 1, fieldTypeId), uuid(dataKeyId), nonce, ct]);

const suite = new CipherSuite({ kem: new DhkemP256HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });
const recipient = await suite.kem.deriveKeyPair(ikmR.buffer);
const info = Buffer.concat([Buffer.from('bzw1'), uuid(tenantId), uuid(dataKeyId), uuid(deviceKeyId)]);
const sender = await suite.createSenderContext({ recipientPublicKey: recipient.publicKey, info, ekm: ikmE.buffer });
const wrappedDek = await sender.seal(dek, info);

const out = {
  description:
    'bozone enc_blob v1 + data_key_wrap(hpke-p256-sha256-aes256gcm) golden vector. scripts/gen-golden.mjs 로 생성.',
  tenantId,
  dataKeyId,
  deviceKeyId,
  fieldTypeId,
  plaintext: hex(plaintext),
  dek: hex(dek),
  recipientIkm: hex(ikmR),
  recipientPublicKey: hex(await suite.kem.serializePublicKey(recipient.publicKey)),
  ephemeralIkm: hex(ikmE),
  wrap: { alg: 'hpke-p256-sha256-aes256gcm', enc: hex(sender.enc), wrappedDek: hex(wrappedDek) },
  envelope: hex(envelope),
};
const path = new URL('../test/vectors/golden-envelope-v1.json', import.meta.url);
writeFileSync(path, JSON.stringify(out, null, 2) + '\n');
console.log('wrote', path.pathname);
