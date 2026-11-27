// KEK 문맥 직렬화. KMS EncryptionContext 와 로컬 KEK AAD 가 같은 세 값을 쓴다(D-060 ②, schema §11-1).
import type { KekContext } from '@bozone/shared';

/** KMS EncryptionContext. 키 이름은 schema §11-1 그대로 */
export function encryptionContext(ctx: KekContext): Record<string, string> {
  return { tenant_id: ctx.tenantId.toLowerCase(), dek_id: ctx.dekId.toLowerCase(), purpose: ctx.purpose };
}

/** 로컬 KEK AAD: "bzkek1" 뒤에 키 이름 순서로 정렬한 k=v 를 \n 으로 잇는다(값에 \n 이 없음: uuid·용도 이름) */
export function contextAad(ctx: KekContext): Buffer {
  const ec = encryptionContext(ctx);
  const body = Object.keys(ec)
    .sort()
    .map((k) => `${k}=${ec[k]}`)
    .join('\n');
  return Buffer.from(`bzkek1\n${body}`);
}
