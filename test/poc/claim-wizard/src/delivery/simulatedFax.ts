// 모의 팩스 채널. 아무것도 보내지 않고 접수번호만 만들어 돌려준다.
// 팀이 정한 전달 포트(DeliveryPort, plan/extensibility.md §5-1)를 그대로 구현했으므로,
// 실제 팩스 벤더 어댑터가 생기면 이 클래스만 바꿔 끼우면 된다.
import type { DeliveryCapabilities, DeliveryPort, DeliveryStatusResult, HandOffResult } from '@bozone/shared';

export class SimulatedFaxPort implements DeliveryPort {
  readonly channel = 'fax_api';
  /** 화면은 이 값을 보고 "모의 발송"이라고 표시한다. */
  readonly simulated = true;
  private sequence = 0;

  constructor(private readonly delayMs = 600) {}

  capabilities(): DeliveryCapabilities {
    return { automaticStatus: true, cancel: 'none', plaintextRecipient: 'vendor', requiresHuman: false };
  }

  async handOff(): Promise<HandOffResult> {
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    this.sequence += 1;
    return { ref: `SIM-${String(this.sequence).padStart(4, '0')}` };
  }

  async getStatus(): Promise<DeliveryStatusResult> {
    return { status: 'delivered' };
  }
}
