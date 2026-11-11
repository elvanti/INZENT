// 최소 Fake. 호출을 기록하고 고정된 형태를 반환한다. 계약 테스트(extensibility §5)의 기준 구현이 될 수 있다.
import type { DeliveryCapabilities, DeliveryChannel, DeliveryPort, DeliveryStatusResult } from '../ports/delivery.js';
import type { Mailer, MailMessage } from '../ports/mailer.js';
import type { ObjectStore } from '../ports/object-store.js';

type HandOffInput = Parameters<DeliveryPort['handOff']>[0];

export class FakeDeliveryPort implements DeliveryPort {
  readonly handOffCalls: HandOffInput[] = [];
  readonly cancelCalls: string[] = [];
  constructor(
    readonly channel: DeliveryChannel = 'fax_api',
    private readonly caps: DeliveryCapabilities = {
      automaticStatus: true,
      cancel: 'reserved_only',
      plaintextRecipient: 'vendor',
      requiresHuman: false,
    },
  ) {}
  capabilities(): DeliveryCapabilities {
    return this.caps;
  }
  async handOff(input: HandOffInput) {
    this.handOffCalls.push(input);
    return { ref: `fake-${this.handOffCalls.length}` };
  }
  async getStatus(): Promise<DeliveryStatusResult> {
    return { status: 'delivered' };
  }
  async cancel(ref: string): Promise<'canceled' | 'not_cancelable'> {
    this.cancelCalls.push(ref);
    return this.caps.cancel === 'none' ? 'not_cancelable' : 'canceled';
  }
}

export class FakeObjectStore implements ObjectStore {
  private readonly objects = new Map<string, Uint8Array>();
  async put(key: string, body: Uint8Array) {
    this.objects.set(key, body.slice());
  }
  async get(key: string) {
    return this.objects.get(key)?.slice() ?? null;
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
