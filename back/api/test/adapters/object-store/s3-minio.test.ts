// 실제 S3 호환 서버 통합 테스트(CI 는 SeaweedFS — MinIO 공개 이미지 배포 중단, 로컬은 MinIO·SeaweedFS 어느 쪽이든). BZ_S3_TEST_URL 이 있을 때만 돈다(없으면 skip, pg-real 과 같은 방식).
//   BZ_S3_TEST_URL=http://127.0.0.1:9000 BZ_S3_TEST_ACCESS_KEY=minioadmin BZ_S3_TEST_SECRET_KEY=minioadmin \
//   [BZ_S3_TEST_BUCKET=bz-test] npx vitest run back/api/test/adapters/object-store
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { S3ObjectStore } from '../../../src/adapters/object-store/s3';

const url = process.env.BZ_S3_TEST_URL;
const bucket = process.env.BZ_S3_TEST_BUCKET ?? 'bz-test';
const credentials = {
  accessKeyId: process.env.BZ_S3_TEST_ACCESS_KEY ?? 'minioadmin',
  secretAccessKey: process.env.BZ_S3_TEST_SECRET_KEY ?? 'minioadmin',
};
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe.skipIf(!url)('S3ObjectStore(실제 S3 호환 서버)', { timeout: 60_000 }, () => {
  it('업로드 → exists → 다운로드 길이·sha256 일치 → 삭제', async () => {
    const client = new S3Client({ region: 'us-east-1', endpoint: url, forcePathStyle: true, credentials });
    await client.send(new HeadBucketCommand({ Bucket: bucket })).catch(() => client.send(new CreateBucketCommand({ Bucket: bucket })));
    const store = S3ObjectStore.create({ bucket, region: 'us-east-1', endpoint: url, forcePathStyle: true, credentials });
    const key = `t/test/${randomUUID()}`;
    const data = new Uint8Array(randomBytes(5 * 1024 * 1024)); // 5MB(첨부 상한 20MB 의 대표값)
    expect(await store.exists(key)).toBe(false);
    await store.put(key, data);
    expect(await store.exists(key)).toBe(true);
    const back = await store.get(key);
    expect(back?.length).toBe(data.length);
    expect(sha256(back!)).toBe(sha256(data));
    await store.delete(key);
    expect(await store.exists(key)).toBe(false);
    expect(await store.get(key)).toBeNull();
  });
});
