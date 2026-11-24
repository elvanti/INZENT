// key:shred의 S3 삭제(FN-057): 명령·멱등·오류 전파와 설정 검증. 실제 S3 연결은 하지 않는다.
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { ObjectStoreError, S3ObjectDeleter } from '../src/s3-object-store';

const s3Error = (name: string, status: number) => Object.assign(new Error('SECRET t/a'), { name, $metadata: { httpStatusCode: status } });
const fake = (err?: Error) => {
  const sent: unknown[] = [];
  const store = new S3ObjectDeleter({ send: async (c) => (sent.push(c), err ? Promise.reject(err) : {}) }, 'bz-test');
  return { sent, store };
};
const cfg = (env: Record<string, string>) => loadConfig(env, { warn: () => undefined });

describe('S3ObjectDeleter', () => {
  it('버킷·키로 DeleteObject, 없는 키는 성공', async () => {
    const { sent, store } = fake();
    await store.delete('t/a/b');
    expect(sent[0]).toBeInstanceOf(DeleteObjectCommand);
    expect((sent[0] as DeleteObjectCommand).input).toEqual({ Bucket: 'bz-test', Key: 't/a/b' });
    for (const n of ['NoSuchKey', 'NotFound']) await expect(fake(s3Error(n, 404)).store.delete('t/a')).resolves.toBeUndefined();
  });
  it('버킷 없음·권한 오류는 던지고 메시지에 키가 없다', async () => {
    for (const [n, st] of [['NoSuchBucket', 404], ['AccessDenied', 403]] as const) {
      const e = await fake(s3Error(n, st)).store.delete('t/a').catch((x: unknown) => x as Error);
      expect(e).toBeInstanceOf(ObjectStoreError);
      expect((e as Error).message).toBe(`s3 delete 실패 (HTTP ${st})`);
    }
  });
  it('이상한 키는 보내지 않고 거부', async () => {
    const { sent, store } = fake();
    for (const k of ['../x', '/x', 'a/../b', '']) await expect(store.delete(k)).rejects.toThrow('bad object key');
    expect(sent).toEqual([]);
  });
});

describe('저장소 설정', () => {
  it('s3: 값을 api와 같은 이름으로 받는다', () => {
    expect(
      cfg({ BZ_OBJECT_STORE: 's3', BZ_S3_BUCKET: 'b', BZ_S3_ENDPOINT: 'http://127.0.0.1:9000', BZ_S3_FORCE_PATH_STYLE: '1', BZ_S3_ACCESS_KEY_ID: 'i', BZ_S3_SECRET_ACCESS_KEY: 's' }).s3,
    ).toEqual({ bucket: 'b', region: 'ap-northeast-2', endpoint: 'http://127.0.0.1:9000', forcePathStyle: true, credentials: { accessKeyId: 'i', secretAccessKey: 's' } });
    expect(cfg({ BZ_OBJECT_STORE: 's3', BZ_S3_BUCKET: 'b' }).s3).toEqual({ bucket: 'b', region: 'ap-northeast-2', forcePathStyle: false });
    expect(cfg({}).s3).toBeUndefined();
  });
  it('잘못된 설정은 시작 전에 거부하고 값을 출력하지 않는다', () => {
    expect(() => cfg({ BZ_OBJECT_STORE: 'x' })).toThrow('BZ_OBJECT_STORE');
    expect(() => cfg({ BZ_OBJECT_STORE: 's3' })).toThrow('BZ_S3_BUCKET');
    const one = () => cfg({ BZ_OBJECT_STORE: 's3', BZ_S3_BUCKET: 'b', BZ_S3_SECRET_ACCESS_KEY: 'SECRET' });
    expect(one).toThrow('BZ_S3_ACCESS_KEY_ID');
    expect(one).not.toThrow(/SECRET(?!_ACCESS)/);
    expect(() => cfg({ BZ_ENV: 'production', BZ_OBJECT_DIR: '/d' })).toThrow('BZ_OBJECT_DIR');
    expect(cfg({ BZ_OBJECT_DIR: '/d' }).BZ_OBJECT_DIR).toBe('/d');
  });
});
