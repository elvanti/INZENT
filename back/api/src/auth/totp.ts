// TOTP(RFC 6238, SHA1·6자리·30초, user_totp 기본값). 앞뒤 1스텝 허용, 이미 쓴 스텝 이하는 받지 않는다(DB도 거부).
import { createHmac, randomBytes } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(b: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of b) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export const newTotpSecret = (): Buffer => randomBytes(20);

export function totpAt(secret: Uint8Array, step: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', secret).update(msg).digest();
  const off = h[h.length - 1]! & 0xf;
  const n = ((h[off]! & 0x7f) << 24) | (h[off + 1]! << 16) | (h[off + 2]! << 8) | h[off + 3]!;
  return String(n % 10 ** digits).padStart(digits, '0');
}

export const totpStep = (nowMs: number, period = 30): number => Math.floor(nowMs / 1000 / period);

/** 맞은 스텝(재사용 아님)을 돌려준다. 없으면 null. */
export function matchTotp(secret: Uint8Array, code: string, nowMs: number, lastUsedStep: number | null): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = totpStep(nowMs);
  let hit: number | null = null;
  for (const step of [now - 1, now, now + 1]) {
    // 모든 후보를 계산해 시간 차이로 맞은 위치가 드러나지 않게 한다
    const ok = totpAt(secret, step) === code;
    if (ok && (lastUsedStep === null || step > lastUsedStep) && hit === null) hit = step;
  }
  return hit;
}

export function otpauthUri(secret: Uint8Array, account: string, issuer = 'bozone'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${base32(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
