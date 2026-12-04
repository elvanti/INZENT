import type { DeliveryChannel, DeliveryChannelCode } from './port.js';
import { selfManualChannel } from './self-manual.js';

export { DeliveryInputError } from './port.js';
export type { DeliveryChannel, DeliveryChannelCode } from './port.js';

/** 구현된 채널. 새 채널은 여기에 더한다(DB enum 값도 함께) */
export const DELIVERY_CHANNELS: Record<DeliveryChannelCode, DeliveryChannel> = {
  self_manual: selfManualChannel,
  // 팝빌 전송은 수신처를 입력받지 않는다(대상의 fax_number_snapshot). 업체 호출은 server-core FaxVendor
  popbill_fax: { code: 'popbill_fax', mode: 'submit', normalizeReceiver: (raw) => raw?.replace(/[^0-9]/g, '') || null },
};
