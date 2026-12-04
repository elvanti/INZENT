// KEK 공급자 선택(조립 루트가 부른다). 운영 local 거부는 config.ts 가 기동 전에 한다(반박 M2).
import type { KekProvider } from '@inzent/shared';
import type { Config } from '../../config.js';
import { AwsKmsKekProvider } from './aws.js';
import { LocalKekProvider } from './local.js';

export {
  AwsKmsKekProvider,
  KMS_CONNECTION_TIMEOUT_MS,
  KMS_MAX_ATTEMPTS,
  KMS_REQUEST_TIMEOUT_MS,
  kmsClientConfig,
  type AwsKmsOptions,
  type KmsSender,
} from './aws.js';
export { LocalKekProvider } from './local.js';
export { KekError, type KekErrorCode } from './errors.js';

/** 설정이 없으면 null(아직 데이터 경로에 연결하지 않음, SE-03) */
export function createKekProvider(c: Config): KekProvider | null {
  if (c.BZ_KEK_PROVIDER === 'local') return new LocalKekProvider(c.BZ_KEK_LOCAL_KEY!);
  if (c.BZ_KEK_PROVIDER === 'aws-kms')
    return AwsKmsKekProvider.create({
      keyId: c.BZ_KMS_KEY_ID!,
      region: c.BZ_KMS_REGION,
      ...(c.BZ_KMS_ACCESS_KEY_ID &&
        c.BZ_KMS_SECRET_ACCESS_KEY && {
          credentials: { accessKeyId: c.BZ_KMS_ACCESS_KEY_ID, secretAccessKey: c.BZ_KMS_SECRET_ACCESS_KEY },
        }),
    });
  return null;
}
