// RFC 9180 공식 테스트 벡터 골든 테스트(base 모드, DHKEM(P-256,HKDF-SHA256)/HKDF-SHA256/AES-256-GCM).
// 출처와 파일 해시는 vectors/rfc9180-base-p256-sha256-aes256gcm.json 의 source 필드.
import { describe, expect, it } from 'vitest';
import { p256Suite } from '../src/hpke.js';
import { fromHex, toHex } from './helpers.js';
import v from './vectors/rfc9180-base-p256-sha256-aes256gcm.json';

describe('RFC 9180 test vector (mode 0, kem 0x10, kdf 0x01, aead 0x02)', () => {
  it('벡터 식별자가 우리 스위트와 같다', () => {
    expect([v.mode, v.kem_id, v.kdf_id, v.aead_id]).toEqual([0, 16, 1, 2]);
  });

  it('DeriveKeyPair(ikmR) 공개키 = pkRm', async () => {
    const suite = p256Suite();
    const kp = await suite.kem.deriveKeyPair(fromHex(v.ikmR).buffer);
    expect(toHex(await suite.kem.serializePublicKey(kp.publicKey))).toBe(v.pkRm);
  });

  it('송신: ikmE 고정 시 enc 와 각 ct 가 벡터와 같다', async () => {
    const suite = p256Suite();
    const r = await suite.kem.deriveKeyPair(fromHex(v.ikmR).buffer);
    const sender = await suite.createSenderContext({
      recipientPublicKey: r.publicKey,
      info: fromHex(v.info),
      ekm: fromHex(v.ikmE).buffer,
    });
    expect(toHex(sender.enc)).toBe(v.enc);
    for (const e of v.encryptions) {
      expect(toHex(await sender.seal(fromHex(e.pt), fromHex(e.aad)))).toBe(e.ct);
    }
  });

  it('수신: enc·ct 로 pt 를 복원한다', async () => {
    const suite = p256Suite();
    const r = await suite.kem.deriveKeyPair(fromHex(v.ikmR).buffer);
    const recipient = await suite.createRecipientContext({ recipientKey: r, enc: fromHex(v.enc), info: fromHex(v.info) });
    for (const e of v.encryptions) {
      expect(toHex(await recipient.open(fromHex(e.ct), fromHex(e.aad)))).toBe(e.pt);
    }
  });
});
