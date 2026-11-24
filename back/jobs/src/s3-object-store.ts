// key:shred가 S3 저장소의 객체를 지울 때만 쓴다(api S3ObjectStore와 같은 키 규칙·오류 처리, D-047). jobs는 객체를 읽거나 쓰지 않아 delete만 둔다.
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { ObjectStore } from '@bozone/shared';

/** 테스트에서 가짜를 넣을 수 있게 send 하나만 요구한다. */
export interface S3Sender {
  send(command: unknown, options?: { abortSignal?: AbortSignal }): Promise<unknown>;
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
  /** HTTP 응답을 받지 못했다(시간 초과·연결 실패·중단). 같은 실행에서 다음 객체를 시도해도 같을 가능성이 높다 */
  readonly unreachable: boolean;
  constructor(message: string, opts: { cause?: unknown; unreachable?: boolean } = {}) {
    super(message, { cause: opts.cause });
    this.unreachable = opts.unreachable ?? false;
  }
}

/** 삭제 한 건의 전체 제한(SDK 재시도 포함). 무응답 저장소가 다음 주기의 파기를 막지 않게 한다 */
const TIMEOUT_MS = 30_000;
const KEY = /^[A-Za-z0-9_-][A-Za-z0-9/_-]*$/;

export class S3ObjectDeleter implements Pick<ObjectStore, 'delete'> {
  constructor(
    private readonly client: S3Sender,
    private readonly bucket: string,
    private readonly timeoutMs = TIMEOUT_MS,
    private readonly signal?: AbortSignal,
  ) {}

  static create(c: S3Config, signal?: AbortSignal): S3ObjectDeleter {
    return new S3ObjectDeleter(
      new S3Client({
        region: c.region,
        ...(c.endpoint && { endpoint: c.endpoint }),
        forcePathStyle: c.forcePathStyle,
        ...(c.credentials && { credentials: c.credentials }),
      }),
      c.bucket,
      TIMEOUT_MS,
      signal,
    );
  }

  /**
   * S3 DeleteObject 의 성공은 204 뿐이다(없는 키도 204). 그 밖의 2xx·이름 없는 404 는 엔드포인트·프록시 오류일 수 있어 실패로 남긴다
   * — 지우지 않은 객체를 '삭제됨'으로 기록하지 않는다. NoSuchKey(S3 오류 본문)만 이미 없음으로 본다. 메시지에 키·자격 증명을 넣지 않는다.
   */
  async delete(key: string): Promise<void> {
    if (!KEY.test(key)) throw new ObjectStoreError('bad object key');
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const abortSignal = this.signal ? AbortSignal.any([timeout, this.signal]) : timeout;
    let out: unknown;
    try {
      out = await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }), { abortSignal });
    } catch (e) {
      if ((e as { name?: string })?.name === 'NoSuchKey') return;
      const status = statusOf(e);
      throw new ObjectStoreError(`s3 delete 실패${status ? ` (HTTP ${status})` : ' (응답 없음)'}`, {
        cause: e,
        unreachable: !status,
      });
    }
    const status = statusOf(out);
    if (status !== 204) throw new ObjectStoreError(`s3 delete 예상 밖 응답 (HTTP ${status ?? '?'})`);
  }
}

function statusOf(x: unknown): number | undefined {
  return (x as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode;
}
