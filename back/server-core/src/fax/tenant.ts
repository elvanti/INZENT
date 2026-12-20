// 조직별 팝빌 설정 → 팩스 업체(2026-12-04 결정: 조직마다 자기 팝빌 키). api(전송)와 jobs(결과 확인)가 같이 쓴다.
// 비밀 키는 서버 키(BZ_FAX_CRED_KEY, 용도 fax_credential)로 감싼 값만 DB 에 두고, 업체를 만들 때만 연다.
// 연 비밀 키는 업체 객체 안(메모리)에만 있다: 로그·오류·응답에 싣지 않는다.
import type { KeyProvider } from '@inzent/shared';
import { popbillFaxVendor, type PopbillConfig } from './popbill.js';
import type { FaxVendor } from './vendor.js';

export interface TenantFaxSetting {
  linkId: string;
  secretSealed: Uint8Array;
  corpNum: string;
  senderNumber: string;
  testMode: boolean;
  /** 마지막으로 바뀐 시각. 바뀌면 캐시한 업체를 버린다 */
  updatedAt: string;
}

export type FaxVendorFactory = (cfg: PopbillConfig) => FaxVendor;

export class TenantFaxVendors {
  private readonly cache = new Map<string, { stamp: string; vendor: FaxVendor }>();

  constructor(
    private readonly keys: KeyProvider,
    private readonly factory: FaxVendorFactory = (c) => popbillFaxVendor(c),
  ) {}

  /** 저장할 비밀 키를 감싼다 */
  seal(secretKey: string): Promise<Uint8Array> {
    return this.keys.encrypt('fax_credential', Buffer.from(secretKey, 'utf8'));
  }

  /** 감싼 비밀 키를 연다(설정을 바꿀 때 키를 다시 입력하지 않은 경우의 확인용) */
  async unseal(sealed: Uint8Array): Promise<string> {
    return Buffer.from(await this.keys.decrypt('fax_credential', sealed)).toString('utf8');
  }

  /** 저장 전 확인용 업체(캐시하지 않는다) */
  unsaved(cfg: PopbillConfig): FaxVendor {
    return this.factory(cfg);
  }

  /** 저장된 설정으로 업체. 같은 설정이면 만든 것(토큰 캐시 포함)을 다시 쓴다 */
  async open(tenantId: string, s: TenantFaxSetting): Promise<FaxVendor> {
    // 결과 확인은 기록을 만든 계정(사업자번호·테스트 모드)으로 묻는다: 계정마다 따로 둔다
    const key = `${tenantId}|${s.corpNum}|${s.testMode}`;
    const hit = this.cache.get(key);
    if (hit?.stamp === s.updatedAt) return hit.vendor;
    const secretKey = await this.unseal(s.secretSealed);
    const vendor = this.factory({
      linkId: s.linkId,
      secretKey,
      corpNum: s.corpNum,
      senderNumber: s.senderNumber,
      test: s.testMode,
    });
    this.cache.set(key, { stamp: s.updatedAt, vendor });
    return vendor;
  }

  /** 설정을 지웠거나 바꿨을 때 */
  forget(tenantId: string): void {
    for (const k of this.cache.keys()) if (k.startsWith(`${tenantId}|`)) this.cache.delete(k);
  }
}
