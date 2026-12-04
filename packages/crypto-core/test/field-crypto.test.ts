// TASK-032 done_when: ① 인메모리 구현을 실 구현으로 바꿔도 호출부 변경 없음(타입 테스트) ② 인메모리 구현도 실제 봉투 형식을 생성.
import {
  ENC_FIELD_TYPE_IDS,
  ENC_FIELD_TYPES,
  FIELD_CRYPTO_ERROR_CODES,
  type DataKeyWrapRow,
  type DeviceRecipient,
  type FieldCryptoPort,
} from '@inzent/shared';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  CRYPTO_ERROR_CODES,
  CryptoCoreError,
  createFieldCrypto,
  createMemoryKeystore,
  decryptField,
  readEnvelopeHeader,
  unwrapDek,
  uuidV7,
  type DeviceKeystore,
} from '../src/index.js';
import { deriveTestDevice, toHex } from './helpers.js';

const TENANT = '0190a6f2-7c3e-7000-8000-000000000001';
const OTHER_TENANT = '0190a6f2-7c3e-7000-8000-000000000002';
const DEV_A = '0190a6f2-7c3e-7000-8000-00000000000a';
const DEV_B = '0190a6f2-7c3e-7000-8000-00000000000b';
const DEV_C = '0190a6f2-7c3e-7000-8000-00000000000c';

const utf8 = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const RRN = '900101-1234567';
const ACCOUNT = '110-123-456789';

async function device(id: string) {
  const ks = await createMemoryKeystore(id);
  const port = createFieldCrypto(ks);
  return { ks, port, recipient: await port.device() };
}

async function expectCode(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CryptoCoreError);
  expect((err as CryptoCoreError).code).toBe(code);
}

// 호출부 예시(트랙 E 고객 화면이 할 일). 포트 타입만 알고 구현은 모른다.
async function saveCustomerSensitive(port: FieldCryptoPort, recipients: readonly DeviceRecipient[]) {
  return port.encryptFields({
    tenantId: TENANT,
    recipients,
    fields: [
      { fieldType: 'rrn', plaintext: utf8(RRN) },
      { fieldType: 'bank_account', plaintext: utf8(ACCOUNT) },
    ],
  });
}

describe('포트 계약(타입)', () => {
  it('createFieldCrypto 는 shared 의 FieldCryptoPort 그대로다. 키스토어만 바꿔 끼운다', async () => {
    expectTypeOf(createFieldCrypto).returns.toEqualTypeOf<FieldCryptoPort>();
    // TASK-031 실구현 흉내: IndexedDB 대신 다른 보관처에서 키를 꺼내는 키스토어. 호출부(saveCustomerSensitive)는 그대로.
    const pair = await deriveTestDevice('7f'.repeat(32));
    const persisted: DeviceKeystore = { loadDevice: async () => ({ deviceKeyId: DEV_B, keyPair: pair }) };
    const memory = await createMemoryKeystore(DEV_A);
    for (const ks of [memory, persisted]) {
      const port = createFieldCrypto(ks);
      const me = await port.device();
      const out = await saveCustomerSensitive(port, [me]);
      expect(text(await port.decryptField({ tenantId: TENANT, fieldType: 'rrn', envelope: out.envelopes[0]!, wrap: out.wraps[0]! }))).toBe(RRN);
    }
  });

  it('device() 결과에 개인키가 없다(타입·값 모두)', async () => {
    const { recipient } = await device(DEV_A);
    expectTypeOf(recipient).toEqualTypeOf<DeviceRecipient>();
    // @ts-expect-error 포트는 키쌍을 노출하지 않는다
    void recipient.keyPair;
    expect(Object.keys(recipient).sort()).toEqual(['alg', 'deviceKeyId', 'publicKey']);
    expect(recipient.publicKey.length).toBe(65);
  });

  it('오류 코드 목록이 crypto-core 와 같다', () => {
    expect([...FIELD_CRYPTO_ERROR_CODES]).toEqual([...CRYPTO_ERROR_CODES]);
  });

  it('필드 유형 id 는 schema ref.enc_field_type 과 같다', () => {
    expect(ENC_FIELD_TYPE_IDS).toEqual({ rrn: 1, bank_account: 2, id_card: 3, medical_note: 4, claim_values: 5, signature_stroke: 6, file: 7 });
    expect(ENC_FIELD_TYPES).toHaveLength(7);
  });
});

describe('실제 봉투 형식(평문 통과 아님)', () => {
  it('봉투는 schema §1-1 형식이고, 포트를 거치지 않는 crypto-core 함수로도 풀린다', async () => {
    const a = await device(DEV_A);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    expect(out.envelopes).toHaveLength(2);
    expect(out.wraps).toEqual([expect.objectContaining({ dataKeyId: out.dataKeyId, deviceKeyId: DEV_A, alg: 'hpke-p256-sha256-aes256gcm' })]);
    expect(out.wraps[0]!.enc.length).toBe(65);
    expect(out.wraps[0]!.wrappedDek.length).toBe(48);

    const env = out.envelopes[0]!;
    expect(Array.from(env.slice(0, 5))).toEqual([0x42, 0x5a, 1, 1, ENC_FIELD_TYPE_IDS.rrn]);
    expect(toHex(env.slice(5, 21))).toBe(out.dataKeyId.replace(/-/g, ''));
    expect(env.length).toBe(33 + utf8(RRN).length + 16);
    expect(readEnvelopeHeader(out.envelopes[1]!)).toEqual({ fmtVersion: 1, algId: 1, fieldTypeId: 2, dekId: out.dataKeyId });

    // 독립 경로: 키스토어의 키쌍으로 unwrapDek + decryptField 를 직접 호출
    const me = await a.ks.loadDevice();
    const dek = await unwrapDek(out.wraps[0]!, me, { tenantId: TENANT, dataKeyId: out.dataKeyId });
    expect(text(await decryptField(dek, { tenantId: TENANT, fieldTypeId: 2 }, out.envelopes[1]!))).toBe(ACCOUNT);
  });

  it('봉투에 평문 바이트가 없고, 같은 평문도 매번 다른 암호문이 된다', async () => {
    const a = await device(DEV_A);
    const x = await saveCustomerSensitive(a.port, [a.recipient]);
    const y = await saveCustomerSensitive(a.port, [a.recipient]);
    expect(toHex(x.envelopes[0]!)).not.toContain(toHex(utf8(RRN)));
    expect(toHex(x.envelopes[0]!)).not.toContain(toHex(utf8('1234567')));
    expect(x.dataKeyId).not.toBe(y.dataKeyId); // 쓰기 배치마다 새 DEK
    expect(toHex(x.envelopes[0]!.slice(21))).not.toBe(toHex(y.envelopes[0]!.slice(21)));
  });

  it('쓰기 배치 하나는 DEK 하나: 모든 봉투가 같은 dek_id', async () => {
    const a = await device(DEV_A);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    expect(new Set(out.envelopes.map((e) => readEnvelopeHeader(e).dekId))).toEqual(new Set([out.dataKeyId]));
  });

  it('dataKeyId 기본값은 UUIDv7', async () => {
    const a = await device(DEV_A);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    expect(out.dataKeyId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('기기와 래핑', () => {
  it('recipients 의 모든 기기가 각자 래핑본으로 푼다', async () => {
    const [a, b] = await Promise.all([device(DEV_A), device(DEV_B)]);
    const out = await saveCustomerSensitive(a.port, [a.recipient, b.recipient]);
    expect(out.wraps.map((w) => w.deviceKeyId)).toEqual([DEV_A, DEV_B]);
    const env = out.envelopes[0]!;
    expect(text(await a.port.decryptField({ tenantId: TENANT, fieldType: 'rrn', envelope: env, wrap: out.wraps[0]! }))).toBe(RRN);
    expect(text(await b.port.decryptField({ tenantId: TENANT, fieldType: 'rrn', envelope: env, wrap: out.wraps[1]! }))).toBe(RRN);
  });

  it('남의 기기 래핑 행은 풀지 않는다(CONTEXT_MISMATCH), 행의 device id 를 바꿔 속여도 풀리지 않는다(UNWRAP_FAILED)', async () => {
    const [a, b] = await Promise.all([device(DEV_A), device(DEV_B)]);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    const env = out.envelopes[0]!;
    await expectCode(b.port.decryptField({ tenantId: TENANT, fieldType: 'rrn', envelope: env, wrap: out.wraps[0]! }), 'CONTEXT_MISMATCH');
    const forged: DataKeyWrapRow = { ...out.wraps[0]!, deviceKeyId: DEV_B };
    await expectCode(b.port.decryptField({ tenantId: TENANT, fieldType: 'rrn', envelope: env, wrap: forged }), 'UNWRAP_FAILED');
  });

  it('기기 추가: 재래핑한 새 기기가 기존 봉투를 그대로 푼다(본문 재암호화 없음)', async () => {
    const [a, c] = await Promise.all([device(DEV_A), device(DEV_C)]);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    const before = out.envelopes.map(toHex);
    const wrapC = await a.port.rewrapDek({ tenantId: TENANT, wrap: out.wraps[0]!, recipient: c.recipient });
    expect(wrapC).toEqual(expect.objectContaining({ dataKeyId: out.dataKeyId, deviceKeyId: DEV_C }));
    expect(text(await c.port.decryptField({ tenantId: TENANT, fieldType: 'bank_account', envelope: out.envelopes[1]!, wrap: wrapC }))).toBe(ACCOUNT);
    expect(out.envelopes.map(toHex)).toEqual(before);
  });

  it('재래핑도 내 기기 행만 받는다', async () => {
    const [a, b, c] = await Promise.all([device(DEV_A), device(DEV_B), device(DEV_C)]);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    await expectCode(b.port.rewrapDek({ tenantId: TENANT, wrap: out.wraps[0]!, recipient: c.recipient }), 'CONTEXT_MISMATCH');
  });

  it('키스토어가 키를 잃었으면 그 오류가 그대로 올라온다', async () => {
    const lost = new Error('device key lost');
    const port = createFieldCrypto({ loadDevice: async () => Promise.reject(lost) });
    await expect(port.device()).rejects.toBe(lost);
  });
});

describe('바꿔치기·문맥 불일치', () => {
  it('다른 칸 유형으로 읽으면 CONTEXT_MISMATCH', async () => {
    const a = await device(DEV_A);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    await expectCode(a.port.decryptField({ tenantId: TENANT, fieldType: 'bank_account', envelope: out.envelopes[0]!, wrap: out.wraps[0]! }), 'CONTEXT_MISMATCH');
  });

  it('다른 배치의 봉투를 이 래핑 행과 섞으면 CONTEXT_MISMATCH', async () => {
    const a = await device(DEV_A);
    const x = await saveCustomerSensitive(a.port, [a.recipient]);
    const y = await saveCustomerSensitive(a.port, [a.recipient]);
    await expectCode(a.port.decryptField({ tenantId: TENANT, fieldType: 'rrn', envelope: y.envelopes[0]!, wrap: x.wraps[0]! }), 'CONTEXT_MISMATCH');
  });

  it('다른 테넌트로 읽으면 UNWRAP_FAILED', async () => {
    const a = await device(DEV_A);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    await expectCode(a.port.decryptField({ tenantId: OTHER_TENANT, fieldType: 'rrn', envelope: out.envelopes[0]!, wrap: out.wraps[0]! }), 'UNWRAP_FAILED');
  });

  it('봉투 본문 1바이트 변조는 DECRYPT_FAILED, 오류 메시지에 평문이 없다', async () => {
    const a = await device(DEV_A);
    const out = await saveCustomerSensitive(a.port, [a.recipient]);
    const env = out.envelopes[0]!.slice();
    env[40] = env[40]! ^ 1;
    const err = await a.port.decryptField({ tenantId: TENANT, fieldType: 'rrn', envelope: env, wrap: out.wraps[0]! }).catch((e: Error) => e);
    expect((err as CryptoCoreError).code).toBe('DECRYPT_FAILED');
    expect(JSON.stringify({ m: (err as Error).message, s: (err as Error).stack })).not.toContain('1234567');
  });
});

describe('입력 검사(암호화 전에 거부, 부분 결과 없음)', () => {
  it.each([
    ['recipients 없음', { recipients: [] as DeviceRecipient[] }, 'INVALID_INPUT'],
    ['fields 없음', { fields: [] }, 'INVALID_INPUT'],
  ])('%s', async (_, patch, code) => {
    const a = await device(DEV_A);
    await expectCode(a.port.encryptFields({ tenantId: TENANT, recipients: [a.recipient], fields: [{ fieldType: 'rrn', plaintext: utf8(RRN) }], ...patch }), code);
  });

  it('같은 기기가 두 번이면 INVALID_INPUT(대소문자 달라도)', async () => {
    const a = await device(DEV_A);
    const dup = { ...a.recipient, deviceKeyId: DEV_A.toUpperCase() };
    await expectCode(a.port.encryptFields({ tenantId: TENANT, recipients: [a.recipient, dup], fields: [{ fieldType: 'rrn', plaintext: utf8(RRN) }] }), 'INVALID_INPUT');
  });

  it.each(['toString', '__proto__', 'unknown', ''])('모르는 필드 유형 %j 는 INVALID_INPUT', async (t) => {
    const a = await device(DEV_A);
    const fields = [
      { fieldType: 'rrn' as const, plaintext: utf8(RRN) },
      { fieldType: t as 'rrn', plaintext: utf8('x') },
    ];
    await expectCode(a.port.encryptFields({ tenantId: TENANT, recipients: [a.recipient], fields }), 'INVALID_INPUT');
    await expectCode(
      a.port.decryptField({ tenantId: TENANT, fieldType: t as 'rrn', envelope: new Uint8Array(60), wrap: {} as DataKeyWrapRow }),
      'INVALID_INPUT',
    );
  });

  it('필드가 DEK 상한(4096)을 넘으면 DEK_USAGE_LIMIT', async () => {
    const a = await device(DEV_A);
    const fields = Array.from({ length: 4097 }, () => ({ fieldType: 'claim_values' as const, plaintext: utf8('1') }));
    await expectCode(a.port.encryptFields({ tenantId: TENANT, recipients: [a.recipient], fields }), 'DEK_USAGE_LIMIT');
  });

  it('잘못된 공개키·tenant id 는 INVALID_INPUT', async () => {
    const a = await device(DEV_A);
    const fields = [{ fieldType: 'rrn' as const, plaintext: utf8(RRN) }];
    await expectCode(a.port.encryptFields({ tenantId: TENANT, recipients: [{ ...a.recipient, publicKey: new Uint8Array(65) }], fields }), 'INVALID_INPUT');
    await expectCode(a.port.encryptFields({ tenantId: 'not-a-uuid', recipients: [a.recipient], fields }), 'INVALID_INPUT');
  });
});

describe('uuidV7', () => {
  it('버전·변형 비트와 시간 정렬', () => {
    const ids = [uuidV7(1_700_000_000_000), uuidV7(1_700_000_000_001), uuidV7(1_800_000_000_000)];
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect([...ids].sort()).toEqual(ids);
    expect(ids[0]!.replace(/-/g, '').slice(0, 12)).toBe((1_700_000_000_000).toString(16).padStart(12, '0'));
  });
});
