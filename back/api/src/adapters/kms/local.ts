// KekProvider 로컬 구현(로컬·CI·스테이징, D-060 K1). 마스터키 32바이트는 BZ_KEK_LOCAL_KEY(_FILE) 로 주입한다.
// 래핑 형식: version(1) | iv(12) | tag(16) | ciphertext(32). AES-256-GCM, AAD = KEK 문맥(context.ts).
// 운영(BZ_ENV=production)에서는 config.ts 가 이 공급자로 기동하는 것을 거부한다(반박 M2).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { GeneratedDataKey, KekContext, KekProvider } from '@inzent/shared';
import { contextAad } from './context.js';
import { KekError } from './errors.js';

const VERSION = 1;
const DEK_LEN = 32;
const WRAPPED_LEN = 1 + 12 + 16 + DEK_LEN;

export class LocalKekProvider implements KekProvider {
  readonly kind = 'local' as const;
  // ES private: 공급자 객체가 로그·JSON.stringify 에 실려도 마스터키가 직렬화되지 않게(SE-03 리뷰 L1)
  readonly #key: Buffer;

  constructor(key: Uint8Array) {
    if (key.length !== 32) throw new KekError('KEK_BAD_KEY');
    this.#key = Buffer.from(key);
  }

  async generateDataKey(ctx: KekContext): Promise<GeneratedDataKey> {
    const plaintext = randomBytes(DEK_LEN);
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.#key, iv);
    c.setAAD(contextAad(ctx));
    const ct = Buffer.concat([c.update(plaintext), c.final()]);
    return { plaintext, wrapped: Buffer.concat([Buffer.from([VERSION]), iv, c.getAuthTag(), ct]) };
  }

  async unwrap(ctx: KekContext, wrapped: Uint8Array): Promise<Uint8Array> {
    const b = Buffer.from(wrapped);
    if (b.length !== WRAPPED_LEN || b[0] !== VERSION) throw new KekError('KEK_MALFORMED');
    try {
      const d = createDecipheriv('aes-256-gcm', this.#key, b.subarray(1, 13));
      d.setAAD(contextAad(ctx));
      d.setAuthTag(b.subarray(13, 29));
      // concat 하지 않는다: 평문 사본이 0 채움 없이 GC 에 남는다(리뷰 L2). GCM final 은 빈 버퍼라 update 출력이 평문 전부다
      const out = d.update(b.subarray(29));
      try {
        d.final();
      } catch (e) {
        out.fill(0);
        throw e;
      }
      return out;
    } catch {
      throw new KekError('KEK_UNWRAP_FAILED');
    }
  }
}
