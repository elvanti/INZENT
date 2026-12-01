import { CryptoCoreError } from './errors.js';

export type Bytes = Uint8Array<ArrayBuffer>;

export const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

export function randomBytes(n: number): Bytes {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export const ascii = (s: string): Bytes => new TextEncoder().encode(s);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 표준 문자열 uuid → 16바이트. 형식이 틀리면 INVALID_INPUT. */
export function uuidToBytes(id: string): Bytes {
  if (!UUID_RE.test(id)) throw new CryptoCoreError('INVALID_INPUT');
  const hex = id.replace(/-/g, '');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToUuid(b: Uint8Array): string {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** 입력 바이트를 ArrayBuffer 기반 사본으로(WebCrypto BufferSource 타입·호출자 버퍼 변경 방지). */
export const copy = (b: Uint8Array): Bytes => new Uint8Array(b);
