// 우리 봉투 형식(enc_blob v1 + data_key_wrap) 골든 벡터. 형식 회귀 감지용.
// 벡터는 scripts/gen-golden.mjs 가 src 와 독립적으로(schema §1-1 레이아웃 + @hpke/core 직접 호출) 만든다.
import { describe, expect, it } from 'vitest';
import { decryptField, encryptField, createDataKey, readEnvelopeHeader, unwrapDek } from '../src/index.js';
import { deriveTestDevice, fromHex, toHex } from './helpers.js';
import g from './vectors/golden-envelope-v1.json';

describe('golden envelope v1', () => {
  it('헤더를 schema §1-1 대로 읽는다', () => {
    expect(readEnvelopeHeader(fromHex(g.envelope))).toEqual({
      fmtVersion: 1,
      algId: 1,
      fieldTypeId: g.fieldTypeId,
      dekId: g.dataKeyId,
    });
  });

  it('래핑본을 풀고 봉투를 복호화해 고정 평문을 얻는다', async () => {
    const keyPair = await deriveTestDevice(g.recipientIkm);
    const dek = await unwrapDek(
      { alg: g.wrap.alg, enc: fromHex(g.wrap.enc), wrappedDek: fromHex(g.wrap.wrappedDek) },
      { deviceKeyId: g.deviceKeyId, keyPair },
      { tenantId: g.tenantId, dataKeyId: g.dataKeyId },
    );
    const pt = await decryptField(dek, { tenantId: g.tenantId, fieldTypeId: g.fieldTypeId }, fromHex(g.envelope));
    expect(toHex(pt)).toBe(g.plaintext);
  });

  it('새로 만든 봉투의 헤더 바이트 배치가 골든과 같다(nonce 제외)', async () => {
    const dek = await createDataKey(g.dataKeyId);
    const pt = fromHex(g.plaintext);
    const env = await encryptField(dek, { tenantId: g.tenantId, fieldTypeId: g.fieldTypeId }, pt);
    const golden = fromHex(g.envelope);
    expect(env.length).toBe(golden.length);
    expect(toHex(env.subarray(0, 21))).toBe(toHex(golden.subarray(0, 21)));
  });
});
