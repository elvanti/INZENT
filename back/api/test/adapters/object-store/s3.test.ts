// S3ObjectStore 단위 테스트: S3 클라이언트 자리에 가짜(send 하나)를 넣어 명령·응답·오류 매핑을 확인한다.
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { ObjectStoreError, S3ObjectStore, s3ClientConfig, type S3Sender } from '../../../src/adapters/object-store/s3';

const s3Error = (name: string, status: number) =>
  Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });

/** 보낸 명령을 기록하고, handler 가 응답하거나 던진다 */
function fake(handler: (cmd: unknown) => unknown = () => ({})) {
  const sent: unknown[] = [];
  const client: S3Sender = {
    async send(cmd) {
      sent.push(cmd);
      return handler(cmd);
    },
  };
  return { sent, store: new S3ObjectStore(client, 'bz-test') };
}
const body = (bytes: Uint8Array) => ({ Body: { transformToByteArray: async () => bytes } });

describe('S3ObjectStore(가짜 클라이언트)', () => {
  it('put: 버킷·키·본문·content-type 으로 PutObject', async () => {
    const { sent, store } = fake();
    await store.put('t/a/b', Uint8Array.of(1, 2, 3));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(PutObjectCommand);
    expect((sent[0] as PutObjectCommand).input).toEqual({
      Bucket: 'bz-test',
      Key: 't/a/b',
      Body: Uint8Array.of(1, 2, 3),
      ContentType: 'application/octet-stream',
    });
  });

  it('get: 본문 바이트를 돌려주고, NoSuchKey·404 는 null', async () => {
    expect(await fake(() => body(Uint8Array.of(9, 8))).store.get('t/a/b')).toEqual(Uint8Array.of(9, 8));
    const { sent, store } = fake(() => {
      throw s3Error('NoSuchKey', 404);
    });
    expect(await store.get('t/x')).toBeNull();
    expect(sent[0]).toBeInstanceOf(GetObjectCommand);
  });

  it('NoSuchBucket(버킷 설정 오류)과 이름 없는 404 는 없음으로 가리지 않고 ObjectStoreError 로 던진다', async () => {
    const noBucket = () => {
      throw s3Error('NoSuchBucket', 404);
    };
    await expect(fake(noBucket).store.get('t/x')).rejects.toThrow('s3 get 실패 (HTTP 404)');
    await expect(fake(noBucket).store.delete('t/x')).rejects.toThrow(ObjectStoreError);
    await expect(fake(noBucket).store.put('t/x', Uint8Array.of(1))).rejects.toThrow(ObjectStoreError);
    await expect(
      fake(() => {
        throw Object.assign(new Error('x'), { $metadata: { httpStatusCode: 404 } });
      }).store.get('t/x'),
    ).rejects.toThrow(ObjectStoreError);
  });

  it('exists: HeadObject 성공 true, NotFound false, 권한 오류는 숨기지 않고 던진다', async () => {
    const ok = fake();
    expect(await ok.store.exists('t/a')).toBe(true);
    expect(ok.sent[0]).toBeInstanceOf(HeadObjectCommand);
    expect(
      await fake(() => {
        throw s3Error('NotFound', 404);
      }).store.exists('t/a'),
    ).toBe(false);
    await expect(
      fake(() => {
        throw s3Error('AccessDenied', 403);
      }).store.exists('t/a'),
    ).rejects.toThrow(ObjectStoreError);
  });

  it('delete: DeleteObject, 없는 키(404)도 성공', async () => {
    const { sent, store } = fake();
    await store.delete('t/a');
    expect(sent[0]).toBeInstanceOf(DeleteObjectCommand);
    await expect(
      fake(() => {
        throw s3Error('NoSuchKey', 404);
      }).store.delete('t/a'),
    ).resolves.toBeUndefined();
  });

  it('오류 매핑: ObjectStoreError(연산·상태 코드), 원인은 cause, 메시지에 키가 없다', async () => {
    const cause = s3Error('InternalError', 500);
    const err = await fake(() => {
      throw cause;
    })
      .store.put('t/secret-key', Uint8Array.of(1))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ObjectStoreError);
    expect((err as Error).message).toBe('s3 put 실패 (HTTP 500)');
    expect((err as Error).message).not.toContain('secret-key');
    expect((err as Error).cause).toBe(cause);
    await expect(
      fake(() => {
        throw new Error('ECONNREFUSED');
      }).store.get('t/a'),
    ).rejects.toThrow('s3 get 실패');
  });

  it('경로 탈출·절대 경로 키는 S3 를 부르기 전에 거부한다', async () => {
    const { sent, store } = fake();
    await expect(store.put('../x', Uint8Array.of(1))).rejects.toThrow('bad object key');
    await expect(store.get('/etc/x')).rejects.toThrow('bad object key');
    await expect(store.exists('t/../x')).rejects.toThrow('bad object key');
    expect(sent).toEqual([]);
  });
});

describe('S3 클라이언트 설정', () => {
  it('연결·요청 타임아웃을 두고, 요청 타임아웃은 오류로 끝낸다(SDK 기본 0 = 무제한)', () => {
    const h = s3ClientConfig({ bucket: 'b', region: 'ap-northeast-2' }).requestHandler as Record<string, unknown>;
    expect(h).toMatchObject({ throwOnRequestTimeout: true });
    expect(h.connectionTimeout).toBeGreaterThan(0);
    expect(h.requestTimeout).toBeGreaterThan(0);
  });
});
