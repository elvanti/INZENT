// SE-03 KEK 공급자: 로컬 마스터키 왕복·문맥 불일치, AWS KMS 어댑터(가짜 send)의 명령·EncryptionContext·오류 위생, 설정 → 공급자 선택.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DecryptCommand, GenerateDataKeyCommand, KMSClient } from '@aws-sdk/client-kms';
import { TENANT_KEY_DB_PURPOSE, type KekContext } from '@inzent/shared';
import { describe, expect, it } from 'vitest';
import {
  AwsKmsKekProvider,
  KMS_CONNECTION_TIMEOUT_MS,
  KMS_MAX_ATTEMPTS,
  KMS_REQUEST_TIMEOUT_MS,
  KekError,
  LocalKekProvider,
  createKekProvider,
  kmsClientConfig,
  type KmsSender,
} from '../../../src/adapters/kms';
import { loadConfig } from '../../../src/config';

const T1 = '0190a000-0000-7000-8000-000000000001';
const T2 = '0190a000-0000-7000-8000-000000000002';
const D1 = '0190a000-0000-7000-8000-0000000000d1';
const ctx: KekContext = { tenantId: T1, dekId: D1, purpose: 'tenant_dek' };
const master = Buffer.alloc(32, 7);

describe('LocalKekProvider', () => {
  it('generateDataKey → unwrap 왕복(32바이트)', async () => {
    const p = new LocalKekProvider(master);
    const g = await p.generateDataKey(ctx);
    expect(g.plaintext).toHaveLength(32);
    expect(Buffer.from(g.wrapped).includes(Buffer.from(g.plaintext))).toBe(false);
    expect(Buffer.from(await p.unwrap(ctx, g.wrapped))).toEqual(Buffer.from(g.plaintext));
  });

  it('문맥(tenant·dek·purpose) 하나라도 다르면 KEK_UNWRAP_FAILED', async () => {
    const p = new LocalKekProvider(master);
    const g = await p.generateDataKey(ctx);
    for (const bad of [
      { ...ctx, tenantId: T2 },
      { ...ctx, dekId: T2 },
      { ...ctx, purpose: 'tenant_index' as const },
    ])
      await expect(p.unwrap(bad, g.wrapped)).rejects.toMatchObject({ code: 'KEK_UNWRAP_FAILED' });
  });

  it('다른 마스터키·변조·형식 오류는 거부, 메시지에 키 값이 없다', async () => {
    const g = await new LocalKekProvider(master).generateDataKey(ctx);
    const other = new LocalKekProvider(Buffer.alloc(32, 8));
    const err = await other.unwrap(ctx, g.wrapped).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KekError);
    expect(String(err)).not.toContain(Buffer.from(g.plaintext).toString('hex'));
    const tampered = Buffer.from(g.wrapped);
    tampered[40]! ^= 1;
    await expect(new LocalKekProvider(master).unwrap(ctx, tampered)).rejects.toMatchObject({ code: 'KEK_UNWRAP_FAILED' });
    await expect(new LocalKekProvider(master).unwrap(ctx, g.wrapped.subarray(1))).rejects.toMatchObject({
      code: 'KEK_MALFORMED',
    });
    expect(() => new LocalKekProvider(Buffer.alloc(16))).toThrow(KekError);
  });
});

/** KMS 흉내: GenerateDataKey 가 문맥을 래핑본에 묶고, Decrypt 는 문맥이 다르면 InvalidCiphertextException */
function fakeKms() {
  const sent: unknown[] = [];
  const issued = new Map<string, { ec: string; pt: Uint8Array }>();
  let n = 0;
  const client: KmsSender = {
    async send(cmd) {
      sent.push(cmd);
      if (cmd instanceof GenerateDataKeyCommand) {
        const blob = Uint8Array.of(0xaa, ++n);
        const pt = new Uint8Array(32).fill(n);
        issued.set(Buffer.from(blob).toString('hex'), { ec: JSON.stringify(cmd.input.EncryptionContext), pt });
        return { Plaintext: Uint8Array.from(pt), CiphertextBlob: blob, KeyId: cmd.input.KeyId };
      }
      const got = issued.get(Buffer.from(cmd.input.CiphertextBlob!).toString('hex'));
      if (!got || got.ec !== JSON.stringify(cmd.input.EncryptionContext))
        throw Object.assign(new Error('secret-ish detail arn:aws:kms:...'), { name: 'InvalidCiphertextException' });
      return { Plaintext: Uint8Array.from(got.pt) };
    },
  };
  return { sent, kms: new AwsKmsKekProvider(client, 'arn:aws:kms:ap-northeast-2:111:key/k') };
}

describe('AwsKmsKekProvider(가짜 KMS 클라이언트)', () => {
  it('GenerateDataKey: KeyId·AES_256·EncryptionContext {tenant_id, dek_id, purpose}', async () => {
    const { sent, kms } = fakeKms();
    const g = await kms.generateDataKey(ctx);
    expect(g.plaintext).toHaveLength(32);
    expect(sent[0]).toBeInstanceOf(GenerateDataKeyCommand);
    expect((sent[0] as GenerateDataKeyCommand).input).toEqual({
      KeyId: 'arn:aws:kms:ap-northeast-2:111:key/k',
      KeySpec: 'AES_256',
      EncryptionContext: { tenant_id: T1, dek_id: D1, purpose: 'tenant_dek' },
    });
  });

  it('unwrap: Decrypt 에 KeyId·같은 문맥을 보낸다', async () => {
    const { sent, kms } = fakeKms();
    const g = await kms.generateDataKey(ctx);
    expect(Buffer.from(await kms.unwrap(ctx, g.wrapped))).toEqual(Buffer.from(g.plaintext));
    expect(sent[1]).toBeInstanceOf(DecryptCommand);
    expect((sent[1] as DecryptCommand).input).toEqual({
      KeyId: 'arn:aws:kms:ap-northeast-2:111:key/k',
      CiphertextBlob: g.wrapped,
      EncryptionContext: { tenant_id: T1, dek_id: D1, purpose: 'tenant_dek' },
    });
  });

  it('EncryptionContext 불일치 → KEK_UNWRAP_FAILED, SDK 원문 메시지는 싣지 않는다', async () => {
    const { kms } = fakeKms();
    const g = await kms.generateDataKey(ctx);
    const err = await kms.unwrap({ ...ctx, tenantId: T2 }, g.wrapped).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KekError);
    expect(err).toMatchObject({ code: 'KEK_UNWRAP_FAILED', reason: 'InvalidCiphertextException' });
    expect(String(err)).not.toContain('secret-ish');
    expect((err as Error).cause).toBeUndefined();
  });

  it('응답 키 길이가 이상하면 거부', async () => {
    const kms = new AwsKmsKekProvider({ send: async () => ({ Plaintext: new Uint8Array(16), CiphertextBlob: Uint8Array.of(1) }) }, 'k');
    await expect(kms.generateDataKey(ctx)).rejects.toMatchObject({ code: 'KEK_GENERATE_FAILED' });
    await expect(kms.unwrap(ctx, Uint8Array.of(1))).rejects.toMatchObject({ code: 'KEK_UNWRAP_FAILED' });
  });
});

describe('AwsKmsKekProvider: 타임아웃·재시도(M2)와 SDK 직렬화 계약(L4)', () => {
  const opts = { keyId: 'arn:aws:kms:ap-northeast-2:111:key/k', region: 'ap-northeast-2', credentials: { accessKeyId: 'AKID', secretAccessKey: 'S' } };
  /** 실제 KMSClient 에 가짜 HTTP 핸들러를 넣는다(네트워크 없음) */
  function realClient(handle: (req: { headers: Record<string, string>; body: string }) => Promise<unknown>) {
    const requests: { headers: Record<string, string>; body: string }[] = [];
    const client = new KMSClient({
      ...kmsClientConfig(opts),
      requestHandler: {
        handle: async (req: { headers: Record<string, string>; body: string }) => {
          requests.push(req);
          return handle(req);
        },
      } as never,
    });
    return { requests, kms: new AwsKmsKekProvider(client, opts.keyId) };
  }
  const json = (o: unknown) => ({
    response: { statusCode: 200, headers: { 'content-type': 'application/x-amz-json-1.1' }, body: Buffer.from(JSON.stringify(o)) },
  });

  it('클라이언트 설정: 연결·응답 타임아웃과 최대 시도 횟수를 고정한다', () => {
    expect(kmsClientConfig(opts)).toMatchObject({
      region: 'ap-northeast-2',
      maxAttempts: KMS_MAX_ATTEMPTS,
      requestHandler: { connectionTimeout: KMS_CONNECTION_TIMEOUT_MS, requestTimeout: KMS_REQUEST_TIMEOUT_MS, throwOnRequestTimeout: true },
    });
    expect(KMS_REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(5000);
    expect(KMS_MAX_ATTEMPTS).toBeLessThanOrEqual(3);
  });

  it('요청 JSON(EncryptionContext·base64 CiphertextBlob)과 응답 base64 Plaintext 역직렬화', async () => {
    const pt = Buffer.alloc(32, 3);
    const blob = Buffer.from('wrapped-blob');
    const { requests, kms } = realClient(async (req) =>
      req.headers['x-amz-target'] === 'TrentService.GenerateDataKey'
        ? json({ Plaintext: pt.toString('base64'), CiphertextBlob: blob.toString('base64'), KeyId: opts.keyId })
        : json({ Plaintext: pt.toString('base64'), KeyId: opts.keyId }),
    );
    const g = await kms.generateDataKey(ctx);
    expect(Buffer.from(g.plaintext)).toEqual(pt);
    expect(Buffer.from(g.wrapped)).toEqual(blob);
    expect(Buffer.from(await kms.unwrap(ctx, g.wrapped))).toEqual(pt);
    expect(requests.map((r) => r.headers['x-amz-target'])).toEqual(['TrentService.GenerateDataKey', 'TrentService.Decrypt']);
    const ec = { tenant_id: T1, dek_id: D1, purpose: 'tenant_dek' };
    expect(JSON.parse(requests[0]!.body)).toEqual({ KeyId: opts.keyId, KeySpec: 'AES_256', EncryptionContext: ec });
    expect(JSON.parse(requests[1]!.body)).toEqual({ KeyId: opts.keyId, CiphertextBlob: blob.toString('base64'), EncryptionContext: ec });
  });

  it('타임아웃: 제한된 횟수만 재시도하고 KEK_TIMEOUT 으로 실패한다', async () => {
    const { requests, kms } = realClient(async () => {
      throw Object.assign(new Error('Connection timed out after 3000 ms'), { name: 'TimeoutError' });
    });
    const err = await kms.unwrap(ctx, Uint8Array.of(1)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KekError);
    expect(err).toMatchObject({ code: 'KEK_TIMEOUT', reason: 'TimeoutError' });
    expect(requests).toHaveLength(KMS_MAX_ATTEMPTS);
    await expect(kms.generateDataKey(ctx)).rejects.toMatchObject({ code: 'KEK_TIMEOUT' });
  });
});

describe('용도 이름 매핑(L5): 문맥 값 ≠ DB 값, 고정', () => {
  it('tenant_dek → field, tenant_index → index', () => {
    expect(TENANT_KEY_DB_PURPOSE).toEqual({ tenant_dek: 'field', tenant_index: 'index' });
  });
});

describe('createKekProvider(설정)', () => {
  const key = (n: number) => Buffer.alloc(32, n).toString('base64url');
  const base = {
    BZ_ENV: 'test',
    BZ_JWT_SECRET: key(1),
    BZ_PEPPER: key(2),
    BZ_TOTP_KEY: key(3),
    BZ_WEB_BASE_URL: 'http://localhost:5173',
    BZ_ALLOWED_ORIGINS: 'http://localhost:5173',
    BZ_DEV_PGLITE: '1',
  };
  const load = (env: Record<string, string>) => loadConfig({ ...base, ...env }, { warn: () => {} });

  it('설정 없음 → null(아직 연결 전), local → LocalKekProvider, aws-kms → AwsKmsKekProvider', () => {
    expect(createKekProvider(load({}))).toBeNull();
    expect(createKekProvider(load({ BZ_KEK_PROVIDER: 'local', BZ_KEK_LOCAL_KEY: key(9) }))).toBeInstanceOf(LocalKekProvider);
    expect(createKekProvider(load({ BZ_KEK_PROVIDER: 'aws-kms', BZ_KMS_KEY_ID: 'arn:k' }))?.kind).toBe('aws-kms');
  });

  it('로컬 마스터키 파일(BZ_KEK_LOCAL_KEY_FILE, 끝 줄바꿈 무시)', async () => {
    const f = join(mkdtempSync(join(tmpdir(), 'bz-kek-')), 'kek_local_key');
    writeFileSync(f, `${key(9)}\n`, { mode: 0o400 });
    const c = load({ BZ_KEK_PROVIDER: 'local', BZ_KEK_LOCAL_KEY_FILE: f });
    expect(Buffer.from(c.BZ_KEK_LOCAL_KEY!)).toEqual(Buffer.alloc(32, 9));
    const p = createKekProvider(c)!;
    const g = await p.generateDataKey(ctx);
    expect(Buffer.from(await new LocalKekProvider(Buffer.alloc(32, 9)).unwrap(ctx, g.wrapped))).toEqual(Buffer.from(g.plaintext));
  });

  it('필수 짝: local 은 키, aws-kms 는 키 id, KMS 자격은 둘 다 또는 없음. 오류에 키 값이 없다', () => {
    expect(() => load({ BZ_KEK_PROVIDER: 'local' })).toThrow(/BZ_KEK_LOCAL_KEY/);
    expect(() => load({ BZ_KEK_PROVIDER: 'aws-kms' })).toThrow(/BZ_KMS_KEY_ID/);
    expect(() => load({ BZ_KEK_PROVIDER: 'aws-kms', BZ_KMS_KEY_ID: 'k', BZ_KMS_ACCESS_KEY_ID: 'AKID' })).toThrow(
      /BZ_KMS_ACCESS_KEY_ID/,
    );
    const short = Buffer.alloc(31, 5).toString('base64url');
    const msg = (() => {
      try {
        load({ BZ_KEK_PROVIDER: 'local', BZ_KEK_LOCAL_KEY: short });
        return '';
      } catch (e) {
        return String(e);
      }
    })();
    expect(msg).toContain('BZ_KEK_LOCAL_KEY');
    expect(msg).not.toContain(short);
  });
});
