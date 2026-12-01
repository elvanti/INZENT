// self_manual 채널(N19 변형 0): 설계사가 내려받은 PDF를 직접 보내고 결과를 수기로 기록한다. 서버 쪽 발송·외부 호출 없음.
import { DeliveryInputError, type DeliveryChannel } from './port.js';

const RECEIVER = /^[0-9+\-() ]{5,40}$/;

export const selfManualChannel: DeliveryChannel = {
  code: 'self_manual',
  mode: 'manual',
  normalizeReceiver(raw) {
    const v = raw?.trim();
    if (!v) return null;
    if (!RECEIVER.test(v)) throw new DeliveryInputError('receiver_invalid');
    return v;
  },
};
