// key:shred가 S3 저장소의 객체를 지울 때만 쓴다(api S3ObjectStore와 같은 키 규칙·오류 처리, D-047). jobs는 객체를 읽거나 쓰지 않아 delete만 둔다.
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { ObjectStore } from '@bozone/shared';

/** 테스트에서 가짜를 넣을 수 있게 send 하나만 요구한다. */
export interface S3Sender {
  send(command: unknown): Promise<unknown>;
}

export interface S3Config {
  bucket: string;
  region: string;
  endpoint?: string;
  forcePathStyle: boolean;
  /** 비우면 SDK 기본 자격 증명 체인(인스턴스 역할 등) */
  credentials?: { accessKeyId: string; secretAccessKey: string };
}

export class ObjectStoreError extends Error {
  override name = 'ObjectStoreError';
}

const KEY = /^[A-Za-z0-9_-][A-Za-z0-9/_-]*$/;

export class S3ObjectDeleter implements Pick<ObjectStore, 'delete'> {
  constructor(
    private readonly client: S3Sender,
    private readonly bucket: string,
  ) {}

  static create(c: S3Config): S3ObjectDeleter {
    return new S3ObjectDeleter(
      new S3Client({
        region: c.region,
        ...(c.endpoint && { endpoint: c.endpoint }),
        forcePathStyle: c.forcePathStyle,
        ...(c.credentials && { credentials: c.credentials }),
      }),
      c.bucket,
    );
  }

  /** 없는 키도 성공(재실행 멱등). NoSuchBucket·권한·네트워크 오류는 던져 그 객체를 대기로 남긴다. 메시지에 키·자격 증명을 넣지 않는다. */
  async delete(key: string): Promise<void> {
    if (!KEY.test(key)) throw new Error('bad object key');
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name === 'NoSuchKey' || name === 'NotFound') return;
      const status = (e as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      throw new ObjectStoreError(`s3 delete 실패${status ? ` (HTTP ${status})` : ''}`, { cause: e });
    }
  }
}
