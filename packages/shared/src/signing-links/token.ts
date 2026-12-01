// 서명 링크 토큰: 256비트 난수 → base64url 43자. 저장은 sha256 hex만(원문은 링크에만).
// WebCrypto(브라우저·Node 22 공통). shared는 DOM 타입을 쓰지 않으므로 필요한 부분만 선언한다.
interface MinimalWebCrypto {
  getRandomValues<T extends Uint8Array>(array: T): T;
  subtle: { digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer> };
}
interface MinimalTextEncoder {
  encode(input: string): Uint8Array;
}
const g = globalThis as unknown as { crypto: MinimalWebCrypto; TextEncoder: new () => MinimalTextEncoder };
const webcrypto = g.crypto;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = [(n >> 18) & 63, (n >> 12) & 63, (n >> 6) & 63, n & 63].map((c) => B64URL[c]!);
    out += chars.slice(0, i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2).join('');
  }
  return out;
}

export function isWellFormedSigningToken(token: string): boolean {
  return TOKEN_RE.test(token);
}

export async function hashSigningToken(token: string): Promise<string> {
  const digest = await webcrypto.subtle.digest('SHA-256', new g.TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function generateSigningToken(): Promise<{ token: string; tokenHash: string }> {
  const token = toBase64Url(webcrypto.getRandomValues(new Uint8Array(32)));
  return { token, tokenHash: await hashSigningToken(token) };
}

/** 길이가 같은 두 문자열을 내용과 무관한 시간에 비교한다. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 링크로 받은 토큰이 행의 해시와 맞는지. 형식이 틀리면 false. */
export async function matchesSigningToken(token: string, tokenHash: string): Promise<boolean> {
  if (!isWellFormedSigningToken(token)) return false;
  return constantTimeEqual(await hashSigningToken(token), tokenHash.toLowerCase());
}
