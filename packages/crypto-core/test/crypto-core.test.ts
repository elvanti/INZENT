import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  CryptoCoreError,
  MAX_ENCRYPTIONS_PER_DEK,
  createDataKey,
  decryptField,
  disposeDataKey,
  encryptField,
  exportDevicePublicKey,
  generateDeviceKeyPair,
  rewrapDek,
  unwrapDek,
  wrapDek,
  type CryptoErrorCode,
  type DataKey,
  type DeviceKeyPair,
  type WrappedDek,
} from '../src/index.js';
import { dekState } from '../src/data-key.js';
import { deriveExtractableTestKeyPair, deriveTestDevice, fromHex, toHex } from './helpers.js';
import g from './vectors/golden-envelope-v1.json';

const TENANT = '0190f5c0-0000-7000-8000-00000000000a';
const OTHER_TENANT = '0190f5c0-0000-7000-8000-00000000000b';
const RRN = 1;
const ACCOUNT = 2;
const SECRET = '900101-1234567';
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const uuid = () => globalThis.crypto.randomUUID();

async function expectCode(p: Promise<unknown> | (() => unknown), code: CryptoErrorCode): Promise<CryptoCoreError> {
  let err: unknown;
  try {
    await (typeof p === 'function' ? p() : p);
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(CryptoCoreError);
  expect((err as CryptoCoreError).code).toBe(code);
  return err as CryptoCoreError;
}

async function device() {
  const keyPair = await generateDeviceKeyPair();
  return { deviceKeyId: uuid(), keyPair, publicKey: await exportDevicePublicKey(keyPair) };
}
type Device = Awaited<ReturnType<typeof device>>;
const recipientOf = (d: Device) => ({ deviceKeyId: d.deviceKeyId, alg: d.keyPair.alg, publicKey: d.publicKey });

describe('기기 키쌍', () => {
  it('개인키는 extractable:false 이고 export 시도가 거부된다', async () => {
    const kp = await generateDeviceKeyPair();
    expect(kp.privateKey.extractable).toBe(false);
    expect(kp.privateKey.type).toBe('private');
    for (const format of ['pkcs8', 'jwk'] as const) {
      const err = await globalThis.crypto.subtle.exportKey(format, kp.privateKey).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(DOMException);
      // 표준 이름은 InvalidAccessError(Chrome 확인). Node 22.14 는 실제로 'InvalidAccessException' 을 낸다.
      expect(['InvalidAccessError', 'InvalidAccessException']).toContain((err as DOMException).name);
    }
  });

  it('공개키 raw 는 P-256 비압축 65B', async () => {
    const raw = await exportDevicePublicKey(await generateDeviceKeyPair());
    expect(raw.length).toBe(65);
    expect(raw[0]).toBe(0x04);
  });

  it('공개 API 타입에 개인키 바이트가 없다(CryptoKey 핸들만)', () => {
    expectTypeOf<keyof DeviceKeyPair>().toEqualTypeOf<'alg' | 'privateKey' | 'publicKey'>();
    expectTypeOf<DeviceKeyPair['privateKey']>().toEqualTypeOf<CryptoKey>();
    expectTypeOf<keyof DataKey>().toEqualTypeOf<'id'>();
  });

  it('모르는 alg 로 키쌍을 만들 수 없다', async () => {
    await expectCode(generateDeviceKeyPair('hpke-x25519-sha256-aes256gcm'), 'UNKNOWN_ALG');
  });
});

describe('DEK 다중 래핑·재래핑 (N29 잠정 A)', () => {
  let a: Device, b: Device, c: Device;
  let dek: DataKey;
  let envelope: Uint8Array;
  let wrapA: WrappedDek;
  const ctx = () => ({ tenantId: TENANT, dataKeyId: dek.id });

  beforeEach(async () => {
    [a, b, c] = await Promise.all([device(), device(), device()]);
    dek = await createDataKey(uuid());
    envelope = await encryptField(dek, { tenantId: TENANT, fieldTypeId: RRN }, enc(SECRET));
    wrapA = await wrapDek(dek, recipientOf(a), { tenantId: TENANT });
  });

  it('래핑 결과는 alg + enc + wrapped_dek', () => {
    expect(Object.keys(wrapA).sort()).toEqual(['alg', 'enc', 'wrappedDek']);
    expect(wrapA.alg).toBe('hpke-p256-sha256-aes256gcm');
    expect(wrapA.enc.length).toBe(65);
    expect(wrapA.wrappedDek.length).toBe(32 + 16);
  });

  it('기기마다 래핑하고 각 기기가 독립적으로 복호화한다', async () => {
    const wrapB = await wrapDek(dek, recipientOf(b), { tenantId: TENANT });
    for (const [d, w] of [
      [a, wrapA],
      [b, wrapB],
    ] as const) {
      const k = await unwrapDek(w, d, ctx());
      expect(dec(await decryptField(k, { tenantId: TENANT, fieldTypeId: RRN }, envelope))).toBe(SECRET);
    }
  });

  it('재래핑 후 본문 재암호화 없이 새 기기가 같은 봉투를 복호화한다', async () => {
    const before = toHex(envelope);
    const wrapC = await rewrapDek(wrapA, a, ctx(), recipientOf(c));
    const k = await unwrapDek(wrapC, c, ctx());
    expect(dec(await decryptField(k, { tenantId: TENANT, fieldTypeId: RRN }, envelope))).toBe(SECRET);
    expect(toHex(envelope)).toBe(before);
  });

  it('extractable 개인키는 개인키를 받는 모든 공개 함수에서 거부된다', async () => {
    const kp = await deriveExtractableTestKeyPair(g.recipientIkm);
    expect(kp.privateKey.extractable).toBe(true);
    const bad = { deviceKeyId: a.deviceKeyId, keyPair: { alg: a.keyPair.alg, ...kp } };
    await expectCode(unwrapDek(wrapA, bad, ctx()), 'PRIVATE_KEY_EXTRACTABLE');
    await expectCode(rewrapDek(wrapA, bad, ctx(), recipientOf(c)), 'PRIVATE_KEY_EXTRACTABLE');
    await expectCode(exportDevicePublicKey(bad.keyPair), 'PRIVATE_KEY_EXTRACTABLE');
  });

  it('다른 기기 앞 래핑본은 풀 수 없다', async () => {
    await expectCode(unwrapDek(wrapA, c, ctx()), 'UNWRAP_FAILED');
  });

  it('래핑 info·AAD(tenant·data_key·device) 중 하나라도 다르면 언래핑 실패', async () => {
    await expectCode(unwrapDek(wrapA, a, { tenantId: OTHER_TENANT, dataKeyId: dek.id }), 'UNWRAP_FAILED');
    await expectCode(unwrapDek(wrapA, a, { tenantId: TENANT, dataKeyId: uuid() }), 'UNWRAP_FAILED');
    await expectCode(unwrapDek(wrapA, { ...a, deviceKeyId: uuid() }, ctx()), 'UNWRAP_FAILED');
    const tampered = new Uint8Array(wrapA.wrappedDek);
    tampered[0]! ^= 1;
    await expectCode(unwrapDek({ ...wrapA, wrappedDek: tampered }, a, ctx()), 'UNWRAP_FAILED');
  });

  it('모르는 alg 는 명시적 오류', async () => {
    await expectCode(unwrapDek({ ...wrapA, alg: 'hpke-x25519-sha256-aes256gcm' }, a, ctx()), 'UNKNOWN_ALG');
    await expectCode(unwrapDek({ ...wrapA, alg: '' }, a, ctx()), 'UNKNOWN_ALG');
    await expectCode(wrapDek(dek, { ...recipientOf(b), alg: 'rsa-oaep' }, { tenantId: TENANT }), 'UNKNOWN_ALG');
  });
});

describe('본문 봉투', () => {
  it('AAD(tenant·dek·field_type) 하나라도 다르면 복호화 실패', async () => {
    const dek = await createDataKey(uuid());
    const env = await encryptField(dek, { tenantId: TENANT, fieldTypeId: RRN }, enc(SECRET));
    await expectCode(decryptField(dek, { tenantId: OTHER_TENANT, fieldTypeId: RRN }, env), 'DECRYPT_FAILED');
    await expectCode(decryptField(dek, { tenantId: TENANT, fieldTypeId: ACCOUNT }, env), 'CONTEXT_MISMATCH');
    const ft = new Uint8Array(env);
    ft[4] = ACCOUNT; // 헤더 field_type 변조 + 호출자도 그 값을 기대 → AAD 불일치
    await expectCode(decryptField(dek, { tenantId: TENANT, fieldTypeId: ACCOUNT }, ft), 'DECRYPT_FAILED');
    const id = new Uint8Array(env);
    id[20]! ^= 1; // 헤더 dek_id 변조
    await expectCode(decryptField(dek, { tenantId: TENANT, fieldTypeId: RRN }, id), 'CONTEXT_MISMATCH');
    const body = new Uint8Array(env);
    body[body.length - 1]! ^= 1;
    await expectCode(decryptField(dek, { tenantId: TENANT, fieldTypeId: RRN }, body), 'DECRYPT_FAILED');
    const other = await createDataKey(uuid());
    await expectCode(decryptField(other, { tenantId: TENANT, fieldTypeId: RRN }, env), 'CONTEXT_MISMATCH');
  });

  it('AAD 구성 = "bz1"|tenant|dek|field_type (골든 DEK 로 WebCrypto 직접 확인, 요소 하나만 바꿔도 실패)', async () => {
    const env = fromHex(g.envelope);
    const key = await globalThis.crypto.subtle.importKey('raw', fromHex(g.dek), 'AES-GCM', false, ['decrypt']);
    const u = (s: string) => fromHex(s.replace(/-/g, ''));
    const open = (aad: Uint8Array[]) =>
      globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: env.slice(21, 33), additionalData: new Uint8Array(aad.flatMap((x) => [...x])) },
        key,
        env.slice(33),
      );
    const bz1 = enc('bz1');
    const ft = Uint8Array.of(g.fieldTypeId);
    expect(toHex(await open([bz1, u(g.tenantId), u(g.dataKeyId), ft]))).toBe(g.plaintext);
    await expect(open([enc('bz2'), u(g.tenantId), u(g.dataKeyId), ft])).rejects.toThrow();
    await expect(open([bz1, u(TENANT), u(g.dataKeyId), ft])).rejects.toThrow();
    await expect(open([bz1, u(g.tenantId), u(g.deviceKeyId), ft])).rejects.toThrow();
    await expect(open([bz1, u(g.tenantId), u(g.dataKeyId), Uint8Array.of(2)])).rejects.toThrow();
  });

  it('모르는 fmt_version·alg_id, 깨진 봉투는 명시적 오류', async () => {
    const dek = await createDataKey(uuid());
    const env = await encryptField(dek, { tenantId: TENANT, fieldTypeId: RRN }, enc(SECRET));
    const ctx = { tenantId: TENANT, fieldTypeId: RRN };
    const mut = (i: number, v: number) => {
      const x = new Uint8Array(env);
      x[i] = v;
      return x;
    };
    await expectCode(decryptField(dek, ctx, mut(2, 2)), 'UNKNOWN_FMT_VERSION');
    await expectCode(decryptField(dek, ctx, mut(2, 0)), 'UNKNOWN_FMT_VERSION');
    await expectCode(decryptField(dek, ctx, mut(3, 2)), 'UNKNOWN_ALG_ID');
    await expectCode(decryptField(dek, ctx, mut(0, 0x41)), 'MALFORMED');
    await expectCode(decryptField(dek, ctx, env.subarray(0, 48)), 'MALFORMED');
    await expectCode(decryptField(dek, ctx, new Uint8Array()), 'MALFORMED');
  });

  it('입력 형식 오류', async () => {
    await expectCode(createDataKey('not-a-uuid'), 'INVALID_INPUT');
    const dek = await createDataKey(uuid());
    await expectCode(encryptField(dek, { tenantId: TENANT, fieldTypeId: 0 }, enc('x')), 'INVALID_INPUT');
    await expectCode(encryptField(dek, { tenantId: TENANT, fieldTypeId: 256 }, enc('x')), 'INVALID_INPUT');
    await expectCode(encryptField(dek, { tenantId: 'x', fieldTypeId: RRN }, enc('x')), 'INVALID_INPUT');
    await expectCode(encryptField({ id: dek.id }, { tenantId: TENANT, fieldTypeId: RRN }, enc('x')), 'INVALID_INPUT');
  });
});

describe('DEK 폐기', () => {
  it('원문 바이트를 0으로 채우고 이후 사용은 DEK_DISPOSED', async () => {
    const dek = await createDataKey(uuid());
    const ctx = { tenantId: TENANT, fieldTypeId: RRN };
    const env = await encryptField(dek, ctx, enc(SECRET));
    const raw = dekState(dek).raw; // 내부 확인용(공개 API 아님)
    expect(raw.some((x) => x !== 0)).toBe(true);
    disposeDataKey(dek);
    expect(raw.every((x) => x === 0)).toBe(true);
    await expectCode(encryptField(dek, ctx, enc('x')), 'DEK_DISPOSED');
    await expectCode(decryptField(dek, ctx, env), 'DEK_DISPOSED');
    const d = await device();
    await expectCode(wrapDek(dek, recipientOf(d), { tenantId: TENANT }), 'DEK_DISPOSED');
    expect(() => disposeDataKey(dek)).not.toThrow();
  });

  it('언래핑한 DEK 도 폐기되고, 폐기 후에도 원본 래핑본으로 재래핑은 동작한다', async () => {
    const [a, b] = await Promise.all([device(), device()]);
    const dek = await createDataKey(uuid());
    const ctx = { tenantId: TENANT, dataKeyId: dek.id };
    const env = await encryptField(dek, { tenantId: TENANT, fieldTypeId: RRN }, enc(SECRET));
    const wrapA = await wrapDek(dek, recipientOf(a), { tenantId: TENANT });
    const opened = await unwrapDek(wrapA, a, ctx);
    disposeDataKey(opened);
    await expectCode(decryptField(opened, { tenantId: TENANT, fieldTypeId: RRN }, env), 'DEK_DISPOSED');
    const wrapB = await rewrapDek(wrapA, a, ctx, recipientOf(b));
    const k = await unwrapDek(wrapB, b, ctx);
    expect(dec(await decryptField(k, { tenantId: TENANT, fieldTypeId: RRN }, env))).toBe(SECRET);
  });
});

// 암호화 4096회는 느린 기기에서 기본 5초를 넘는다.
describe('쓰기 배치 DEK 재사용 상한', { timeout: 60_000 }, () => {
  it(`DEK 하나로 ${MAX_ENCRYPTIONS_PER_DEK}회까지, 그 다음은 DEK_USAGE_LIMIT`, async () => {
    const dek = await createDataKey(uuid());
    const ctx = { tenantId: TENANT, fieldTypeId: RRN };
    for (let i = 0; i < MAX_ENCRYPTIONS_PER_DEK; i++) await encryptField(dek, ctx, enc('x'));
    await expectCode(encryptField(dek, ctx, enc('x')), 'DEK_USAGE_LIMIT');
  });

  it('언래핑한 DEK 는 새 암호화에 쓸 수 없다(읽기·재래핑 전용)', async () => {
    const keyPair = await deriveTestDevice(g.recipientIkm);
    const dek = await unwrapDek(
      { alg: g.wrap.alg, enc: fromHex(g.wrap.enc), wrappedDek: fromHex(g.wrap.wrappedDek) },
      { deviceKeyId: g.deviceKeyId, keyPair },
      { tenantId: g.tenantId, dataKeyId: g.dataKeyId },
    );
    await expectCode(encryptField(dek, { tenantId: g.tenantId, fieldTypeId: RRN }, enc('x')), 'DEK_READ_ONLY');
  });
});

describe('평문·키 재료가 예외·로그에 안 나온다', () => {
  const spies: ReturnType<typeof vi.spyOn>[] = [];
  beforeEach(() => {
    for (const m of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
      spies.push(vi.spyOn(console, m).mockImplementation(() => {}));
    }
  });
  afterEach(() => {
    for (const s of spies) {
      expect(s).not.toHaveBeenCalled();
      s.mockRestore();
    }
    spies.length = 0;
  });

  it('실패 경로의 오류 문자열에 평문·DEK·래핑 재료가 없다', async () => {
    const plainHex = g.plaintext;
    const plainText = dec(fromHex(g.plaintext));
    const secrets = [plainHex, plainText, g.dek, g.recipientIkm, g.wrap.wrappedDek, SECRET, toHex(enc(SECRET))];
    const keyPair = await deriveTestDevice(g.recipientIkm);
    const wrap = { alg: g.wrap.alg, enc: fromHex(g.wrap.enc), wrappedDek: fromHex(g.wrap.wrappedDek) };
    const dev = { deviceKeyId: g.deviceKeyId, keyPair };
    const dek = await unwrapDek(wrap, dev, { tenantId: g.tenantId, dataKeyId: g.dataKeyId });
    const fresh = await createDataKey(uuid());
    const env = fromHex(g.envelope);
    const errors = [
      await expectCode(decryptField(dek, { tenantId: TENANT, fieldTypeId: g.fieldTypeId }, env), 'DECRYPT_FAILED'),
      await expectCode(decryptField(dek, { tenantId: g.tenantId, fieldTypeId: 3 }, env), 'CONTEXT_MISMATCH'),
      await expectCode(unwrapDek(wrap, dev, { tenantId: TENANT, dataKeyId: g.dataKeyId }), 'UNWRAP_FAILED'),
      await expectCode(unwrapDek({ ...wrap, alg: plainText }, dev, { tenantId: TENANT, dataKeyId: g.dataKeyId }), 'UNKNOWN_ALG'),
      await expectCode(encryptField(fresh, { tenantId: SECRET, fieldTypeId: RRN }, enc(SECRET)), 'INVALID_INPUT'),
      await expectCode(createDataKey(SECRET), 'INVALID_INPUT'),
    ];
    for (const e of errors) {
      const dump = [e.message, String(e), e.stack ?? '', JSON.stringify(e), JSON.stringify(Object.entries(e))].join('\n');
      expect('cause' in e).toBe(false);
      for (const s of secrets) expect(dump).not.toContain(s);
    }
  });

  it('DataKey 객체에는 id 만 보인다(원문 키 바이트 없음)', async () => {
    const dek = await createDataKey(uuid());
    expect(Object.getOwnPropertyNames(dek)).toEqual(['id']);
    expect(JSON.stringify(dek)).toBe(JSON.stringify({ id: dek.id }));
    expect(Object.isFrozen(dek)).toBe(true);
  });
});
