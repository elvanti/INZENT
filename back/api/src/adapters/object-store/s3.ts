// ObjectStore(shared 포트)의 S3 호환 구현(D-047). 운영은 S3, 로컬 개발·테스트는 MinIO(forcePathStyle).
// 저장되는 것은 브라우저가 암호화한 봉투뿐이다. 키 규칙은 FsObjectStore 와 같다(서버가 만든 t/<tenant>/<uuid> 형태).
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import type { ObjectStore } from '@bozone/shared';

/** 테스트에서 가짜를 넣을 수 있게 send 하나만 요구한다. */
export interface S3Sender {
  send(command: unknown): Promise<unknown>;
}

export interface S3ObjectStoreOptions {
  bucket: string;
  region: string;
  /** S3 호환 엔드포인트(MinIO 등). 비우면 AWS 기본 */
  endpoint?: string;
  /** MinIO 는 path-style 주소가 필요하다 */
  forcePathStyle?: boolean;
  /** 비우면 SDK 기본 자격 증명 체인(인스턴스 역할 등) */
  credentials?: { accessKeyId: string; secretAccessKey: string };
}

/** S3 호출 실패. 원인은 cause 에 두고, 메시지에는 연산과 상태 코드만 남긴다(키·자격 증명은 넣지 않는다). */
export class ObjectStoreError extends Error {
  override name = 'ObjectStoreError';
}

const KEY = /^[A-Za-z0-9_-][A-Za-z0-9/_-]*$/;

function statusOf(e: unknown): number | undefined {
  return (e as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
}
/**
 * 키가 없음(NoSuchKey, HeadObject 의 본문 없는 404 = NotFound)만 "없음"으로 본다.
 * NoSuchBucket 등 다른 404 는 설정 오류라 던진다(review/R41_review.md R1: 다운로드 404·문서 409 로 가려지지 않게).
 * 한계: HeadObject 는 본문이 없어 버킷이 없을 때도 NotFound 로 온다. exists 만으로는 둘을 구분할 수 없다.
 */
function isNotFound(e: unknown): boolean {
  const name = (e as { name?: string })?.name;
  return name === 'NoSuchKey' || name === 'NotFound';
}

/** S3 가 멈춰도 요청 처리기가 매달리지 않게: 연결 5초, 요청 전체 60초(봉투 업로드 포함). SDK 기본값 0 은 무제한이다 */
export const S3_CONNECTION_TIMEOUT_MS = 5000;
export const S3_REQUEST_TIMEOUT_MS = 60_000;

export function s3ClientConfig(o: S3ObjectStoreOptions): S3ClientConfig {
  return {
    region: o.region,
    ...(o.endpoint && { endpoint: o.endpoint }),
    forcePathStyle: o.forcePathStyle ?? false,
    ...(o.credentials && { credentials: o.credentials }),
    requestHandler: {
      connectionTimeout: S3_CONNECTION_TIMEOUT_MS,
      requestTimeout: S3_REQUEST_TIMEOUT_MS,
      throwOnRequestTimeout: true,
    },
  };
}

export class S3ObjectStore implements ObjectStore {
  constructor(
    private readonly client: S3Sender,
    private readonly bucket: string,
  ) {}

  /** 설정값으로 실제 S3 클라이언트를 만든다. */
  static create(o: S3ObjectStoreOptions): S3ObjectStore {
    return new S3ObjectStore(new S3Client(s3ClientConfig(o)), o.bucket);
  }

  private key(key: string): string {
    if (!KEY.test(key) || key.split('/').includes('..')) throw new Error('bad object key');
    return key;
  }

  private fail(op: string, e: unknown): never {
    const status = statusOf(e);
    throw new ObjectStoreError(`s3 ${op} 실패${status ? ` (HTTP ${status})` : ''}`, { cause: e });
  }

  async put(key: string, body: Uint8Array): Promise<void> {
    const Key = this.key(key);
    try {
      await this.client.send(
        new PutObjectCommand({ Bucket: this.bucket, Key, Body: body, ContentType: 'application/octet-stream' }),
      );
    } catch (e) {
      this.fail('put', e);
    }
  }

  async get(key: string): Promise<Uint8Array | null> {
    const Key = this.key(key);
    let out: { Body?: { transformToByteArray(): Promise<Uint8Array> } };
    try {
      out = (await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key }))) as typeof out;
    } catch (e) {
      if (isNotFound(e)) return null;
      this.fail('get', e);
    }
    if (!out.Body) return new Uint8Array(0);
    return new Uint8Array(await out.Body.transformToByteArray());
  }

  /** S3 삭제는 없는 키에도 성공한다(FsObjectStore 의 force 삭제와 같다). */
  async delete(key: string): Promise<void> {
    const Key = this.key(key);
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key }));
    } catch (e) {
      if (isNotFound(e)) return;
      this.fail('delete', e);
    }
  }

  /** 없으면 false. 권한·네트워크 오류는 false 로 숨기지 않고 던진다. */
  async exists(key: string): Promise<boolean> {
    const Key = this.key(key);
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key }));
      return true;
    } catch (e) {
      if (isNotFound(e)) return false;
      this.fail('exists', e);
    }
  }
}
