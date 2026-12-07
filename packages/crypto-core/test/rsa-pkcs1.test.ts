/// <reference types="node" />
import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CryptoCoreError, encryptRsaPkcs1 } from '../src/index.js';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicKeyDerB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

function decrypt(b64: string): string {
  return privateDecrypt(
    { key: privateKey, padding: constants.RSA_PKCS1_PADDING },
    Buffer.from(b64, 'base64'),
  ).toString();
}

describe('encryptRsaPkcs1', () => {
  it('Node 개인키로 복호화하면 원문이 나온다', async () => {
    expect(decrypt(await encryptRsaPkcs1(publicKeyDerB64, 'Test!pass_123'))).toBe('Test!pass_123');
    expect(decrypt(await encryptRsaPkcs1(publicKeyDerB64, '홍길동'))).toBe('홍길동');
    expect(decrypt(await encryptRsaPkcs1(publicKeyDerB64, ''))).toBe('');
  });

  it('같은 입력도 매번 다른 암호문이 나온다(무작위 패딩)', async () => {
    const a = await encryptRsaPkcs1(publicKeyDerB64, 'same');
    const b = await encryptRsaPkcs1(publicKeyDerB64, 'same');
    expect(a).not.toBe(b);
  });

  it('k - 11 바이트까지는 되고 넘으면 CryptoCoreError', async () => {
    const max = 'a'.repeat(256 - 11);
    expect(decrypt(await encryptRsaPkcs1(publicKeyDerB64, max))).toBe(max);
    await expect(encryptRsaPkcs1(publicKeyDerB64, max + 'a')).rejects.toBeInstanceOf(
      CryptoCoreError,
    );
  });

  it('공개키 형식이 깨졌으면 CryptoCoreError', async () => {
    await expect(encryptRsaPkcs1('AAAA', 'x')).rejects.toBeInstanceOf(CryptoCoreError);
  });
});
