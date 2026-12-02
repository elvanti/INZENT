// 테스트 전용: `@bozone/shared/fakes` 서브패스로만 import 한다(프로덕션 배럴 `@bozone/shared` 에서 제외).
// 최소 Fake. 호출을 기록하고 고정된 형태를 반환한다. 계약 테스트(extensibility §5)의 기준 구현이 될 수 있다.
import type { DeliveryCapabilities, DeliveryChannel, DeliveryPort, DeliveryStatusResult } from '../ports/delivery.js';
import type { Mailer, MailMessage } from '../ports/mailer.js';
import type { ObjectStore } from '../ports/object-store.js';

type HandOffInput = Parameters<DeliveryPort['handOff']>[0];

export class FakeDeliveryPort implements DeliveryPort {
  readonly handOffCalls: HandOffInput[] = [];
  readonly cancelCalls: string[] = [];
  // §5-1: getStatus 는 automaticStatus=true 채널만 구현한다(수기 채널은 recordDeliveryOutcome 로 상태 변경).
  readonly getStatus?: () => Promise<DeliveryStatusResult>;
  constructor(
    readonly channel: DeliveryChannel = 'fax_api',
    private readonly caps: DeliveryCapabilities = {
      automaticStatus: true,
      cancel: 'reserved_only',
      plaintextRecipient: 'vendor',
      requiresHuman: false,
    },
  ) {
    if (caps.automaticStatus) this.getStatus = async () => ({ status: 'delivered' });
  }
  capabilities(): DeliveryCapabilities {
    return this.caps;
  }
  async handOff(input: HandOffInput) {
    this.handOffCalls.push(input);
    return { ref: `fake-${this.handOffCalls.length}` };
  }
  // 한계: §5-1 은 cancel 'before_handoff' 와 'reserved_only' 의 동작 차이를 정의하지 않는다(handOff 전/후 판정 상태 모델 없음).
  // 그래서 Fake 는 'none' 만 not_cancelable 로 처리하고 나머지는 구분 없이 canceled 를 반환한다.
  async cancel(ref: string): Promise<'canceled' | 'not_cancelable'> {
    this.cancelCalls.push(ref);
    return this.caps.cancel === 'none' ? 'not_cancelable' : 'canceled';
  }
}

export class FakeObjectStore implements ObjectStore {
  private readonly objects = new Map<string, Uint8Array>();
  async put(key: string, body: Uint8Array) {
    // Uint8Array.from 으로 복사한다(Buffer.slice 는 메모리를 나눠 써서 원본·결과를 바꾸면 저장본도 바뀐다)
    this.objects.set(key, Uint8Array.from(body));
  }
  async get(key: string) {
    const v = this.objects.get(key);
    return v ? Uint8Array.from(v) : null;
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
  async exists(key: string) {
    return this.objects.has(key);
  }
}

export class FakeMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage) {
    this.sent.push(message);
    return { messageId: `fake-mail-${this.sent.length}` };
  }
}
