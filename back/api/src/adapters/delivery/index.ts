import type { DeliveryChannel, DeliveryChannelCode } from './port.js';
import { selfManualChannel } from './self-manual.js';

export { DeliveryInputError } from './port.js';
export type { DeliveryChannel, DeliveryChannelCode } from './port.js';

/** 구현된 채널. 새 채널은 여기에 더한다(DB enum 값도 함께) */
export const DELIVERY_CHANNELS: Record<DeliveryChannelCode, DeliveryChannel> = { self_manual: selfManualChannel };
