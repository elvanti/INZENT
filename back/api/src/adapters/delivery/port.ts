// 청구서 전달 채널 포트(D-053 T2-2, N19 부분 확정). back/api 내부 포트다 — packages/shared ports는 T2-6(문자 발송) 영역.
// 채널 교체 비용을 줄이려는 일반화이고, 지금 구현은 self_manual 하나뿐이다. 벤더 API·대행자·이메일은 외부 의존(계약·법률)이 풀리면
// 채널 코드(DB enum delivery_channel)와 어댑터를 더한다. 어댑터는 modules/를 import하지 않는다(ARCHITECTURE A3).

/** DB enum app.delivery_channel 과 같은 값 */
export type DeliveryChannelCode = 'self_manual' | 'popbill_fax';

export interface DeliveryChannel {
  readonly code: DeliveryChannelCode;
  /**
   * manual: 설계사가 PDF를 직접 보내고 결과를 기록한다(서버는 보내지 않는다 — 평문 PDF가 서버를 지나지 않는다, N28-연계).
   * 자동 채널(벤더 API)은 'submit'이 되어 접수·결과 확인 경로가 따로 필요하다(지금 없음).
   */
  readonly mode: 'manual' | 'submit';
  /** 보낸 곳(접수 팩스·연락처) 입력 정규화. 비었으면 null, 형식이 틀리면 null이 아니라 Error */
  normalizeReceiver(raw: string | null | undefined): string | null;
}

export class DeliveryInputError extends Error {}
