// KekProvider AWS KMS 구현(운영, 서울 리전, D-060 K1). GenerateDataKey(AES_256)·Decrypt 에 EncryptionContext 를 붙인다.
// 래핑본 = KMS CiphertextBlob. 다른 테넌트·키·용도 행에 옮기면 KMS 가 InvalidCiphertextException 으로 거부한다.
import { DecryptCommand, GenerateDataKeyCommand, KMSClient, type KMSClientConfig } from '@aws-sdk/client-kms';
import type { GeneratedDataKey, KekContext, KekProvider } from '@inzent/shared';
import { encryptionContext } from './context.js';
import { KekError } from './errors.js';

/** 테스트에서 가짜를 넣을 수 있게 send 하나만 요구한다(S3ObjectStore 와 같은 방식) */
export interface KmsSender {
  send(command: GenerateDataKeyCommand | DecryptCommand): Promise<unknown>;
}

export interface AwsKmsOptions {
  keyId: string;
  region: string;
  /** 비우면 SDK 기본 자격 증명 체인. Lightsail 은 인스턴스 역할이 없어 파일 주입 키를 쓴다(D-060 ④) */
  credentials?: { accessKeyId: string; secretAccessKey: string };
}

const nameOf = (e: unknown) => (e as { name?: string })?.name ?? 'Error';

/** [제안] KMS 가 멈춰도 민감 요청이 매달리지 않게(리뷰 M2): 시도당 연결 2초·응답 3초, 시도는 최대 2회(재시도 1회) */
export const KMS_CONNECTION_TIMEOUT_MS = 2000;
export const KMS_REQUEST_TIMEOUT_MS = 3000;
export const KMS_MAX_ATTEMPTS = 2;

/** KMSClient 설정(타임아웃·재시도 고정). 테스트가 requestHandler 만 바꿔 SDK 직렬화를 확인한다 */
export function kmsClientConfig(o: AwsKmsOptions): KMSClientConfig {
  return {
    region: o.region,
    maxAttempts: KMS_MAX_ATTEMPTS,
    // throwOnRequestTimeout: 없으면 smithy 4.x 는 응답 타임아웃을 경고만 하고 기다린다
    requestHandler: {
      connectionTimeout: KMS_CONNECTION_TIMEOUT_MS,
      requestTimeout: KMS_REQUEST_TIMEOUT_MS,
      throwOnRequestTimeout: true,
    },
    ...(o.credentials && { credentials: o.credentials }),
  };
}

/** SDK 오류 → KekError. 타임아웃(smithy TimeoutError)은 따로 KEK_TIMEOUT */
function kekError(code: 'KEK_GENERATE_FAILED' | 'KEK_UNWRAP_FAILED', e: unknown): KekError {
  const name = nameOf(e);
  return new KekError(name === 'TimeoutError' ? 'KEK_TIMEOUT' : code, name);
}

export class AwsKmsKekProvider implements KekProvider {
  readonly kind = 'aws-kms' as const;

  constructor(
    private readonly client: KmsSender,
    private readonly keyId: string,
  ) {}

  static create(o: AwsKmsOptions): AwsKmsKekProvider {
    return new AwsKmsKekProvider(new KMSClient(kmsClientConfig(o)), o.keyId);
  }

  async generateDataKey(ctx: KekContext): Promise<GeneratedDataKey> {
    let out: { Plaintext?: Uint8Array; CiphertextBlob?: Uint8Array };
    try {
      out = (await this.client.send(
        new GenerateDataKeyCommand({
          KeyId: this.keyId,
          KeySpec: 'AES_256',
          EncryptionContext: encryptionContext(ctx),
        }),
      )) as typeof out;
    } catch (e) {
      throw kekError('KEK_GENERATE_FAILED', e);
    }
    if (out.Plaintext?.length !== 32 || !out.CiphertextBlob?.length) {
      out.Plaintext?.fill(0);
      throw new KekError('KEK_GENERATE_FAILED', 'bad response');
    }
    return { plaintext: out.Plaintext, wrapped: out.CiphertextBlob };
  }

  async unwrap(ctx: KekContext, wrapped: Uint8Array): Promise<Uint8Array> {
    let out: { Plaintext?: Uint8Array };
    try {
      // KeyId 를 함께 주면 다른 KMS 키로 만든 래핑본을 받지 않는다
      out = (await this.client.send(
        new DecryptCommand({ KeyId: this.keyId, CiphertextBlob: wrapped, EncryptionContext: encryptionContext(ctx) }),
      )) as typeof out;
    } catch (e) {
      throw kekError('KEK_UNWRAP_FAILED', e);
    }
    if (out.Plaintext?.length !== 32) {
      out.Plaintext?.fill(0);
      throw new KekError('KEK_UNWRAP_FAILED', 'bad response');
    }
    return out.Plaintext;
  }
}
