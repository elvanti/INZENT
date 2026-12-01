// KeyProvider(shared ports) 로컬 구현: AES-256-GCM, 키는 환경 변수(32바이트). 운영 KMS 어댑터 전까지(stack §6 KMS).
// 형식: version(1) | iv(12) | tag(16) | ciphertext. AAD = 용도 이름(용도를 바꿔 끼워 복호화 못 하게).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { KeyPurpose, KeyProvider } from '@bozone/shared';

export class LocalKeyProvider implements KeyProvider {
  constructor(private readonly key: Uint8Array) {
    if (key.length !== 32) throw new Error('LocalKeyProvider key must be 32 bytes');
  }
  async encrypt(purpose: KeyPurpose, plaintext: Uint8Array): Promise<Uint8Array> {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    c.setAAD(Buffer.from(purpose));
    const ct = Buffer.concat([c.update(plaintext), c.final()]);
    return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), ct]);
  }
  async decrypt(purpose: KeyPurpose, blob: Uint8Array): Promise<Uint8Array> {
    const b = Buffer.from(blob);
    if (b[0] !== 1 || b.length < 29) throw new Error('bad envelope');
    const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(1, 13));
    d.setAAD(Buffer.from(purpose));
    d.setAuthTag(b.subarray(13, 29));
    return Buffer.concat([d.update(b.subarray(29)), d.final()]);
  }
}
