import { CryptoCoreError } from './errors.js';

// 웹 암호화 API(SubtleCrypto)는 RSA PKCS#1 v1.5 암호화를 지원하지 않는다(RSA-OAEP만 있음).
// CODEF가 PKCS#1 v1.5 암호문만 받으므로 BigInt로 직접 구현한다. 입력 비밀번호 같은 짧은 값 전용이다.

interface Tlv {
  tag: number;
  value: Uint8Array;
  end: number;
}

function readTlv(buf: Uint8Array, pos: number): Tlv {
  if (pos + 2 > buf.length) throw new CryptoCoreError('INVALID_INPUT');
  const tag = buf[pos]!;
  let len = buf[pos + 1]!;
  let p = pos + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4 || p + n > buf.length) throw new CryptoCoreError('INVALID_INPUT');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p + i]!;
    p += n;
  }
  if (p + len > buf.length) throw new CryptoCoreError('INVALID_INPUT');
  return { tag, value: buf.subarray(p, p + len), end: p + len };
}

function toBigInt(bytes: Uint8Array): bigint {
  let r = 0n;
  for (const b of bytes) r = (r << 8n) | BigInt(b);
  return r;
}

function parseSpkiRsa(der: Uint8Array): { n: bigint; e: bigint; k: number } {
  const spki = readTlv(der, 0);
  if (spki.tag !== 0x30) throw new CryptoCoreError('INVALID_INPUT');
  const alg = readTlv(spki.value, 0);
  const bits = readTlv(spki.value, alg.end);
  if (alg.tag !== 0x30 || bits.tag !== 0x03 || bits.value[0] !== 0) {
    throw new CryptoCoreError('INVALID_INPUT');
  }
  const key = readTlv(bits.value, 1);
  if (key.tag !== 0x30) throw new CryptoCoreError('INVALID_INPUT');
  const nTlv = readTlv(key.value, 0);
  const eTlv = readTlv(key.value, nTlv.end);
  if (nTlv.tag !== 0x02 || eTlv.tag !== 0x02) throw new CryptoCoreError('INVALID_INPUT');
  // INTEGER 맨 앞의 부호용 0x00 은 길이에 넣지 않는다.
  let nBytes = nTlv.value;
  while (nBytes.length > 0 && nBytes[0] === 0) nBytes = nBytes.subarray(1);
  if (nBytes.length < 12) throw new CryptoCoreError('INVALID_INPUT');
  return { n: toBigInt(nBytes), e: toBigInt(eTlv.value), k: nBytes.length };
}

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

function randomNonZeroBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  for (let i = 0; i < length; i++) {
    while (out[i] === 0) {
      const one = new Uint8Array(1);
      crypto.getRandomValues(one);
      out[i] = one[0]!;
    }
  }
  return out;
}

/** SPKI DER(base64) 공개키로 UTF-8 문자열을 PKCS#1 v1.5 암호화해 표준 base64 로 돌려준다. */
export async function encryptRsaPkcs1(publicKeyDerB64: string, plaintext: string): Promise<string> {
  let der: Uint8Array;
  try {
    der = Uint8Array.from(atob(publicKeyDerB64), (c) => c.charCodeAt(0));
  } catch {
    throw new CryptoCoreError('INVALID_INPUT');
  }
  const { n, e, k } = parseSpkiRsa(der);
  const m = new TextEncoder().encode(plaintext);
  if (m.length > k - 11) throw new CryptoCoreError('INVALID_INPUT');

  // EM = 0x00 0x02 PS(0 이 아닌 무작위, 8바이트 이상) 0x00 M
  const em = new Uint8Array(k);
  em[1] = 2;
  em.set(randomNonZeroBytes(k - m.length - 3), 2);
  em.set(m, k - m.length);

  let c = modPow(toBigInt(em), e, n);
  const out = new Uint8Array(k);
  for (let i = k - 1; i >= 0; i--) {
    out[i] = Number(c & 0xffn);
    c >>= 8n;
  }
  let bin = '';
  for (const b of out) bin += String.fromCharCode(b);
  return btoa(bin);
}
