// 팩스 업체 포트(N19: 팝빌). api 는 전송, jobs 는 결과 확인에 같이 쓴다.
// 평문 PDF는 메모리에서 업체로만 넘긴다: 디스크·로그·오류 문구에 싣지 않는다(AGENTS §5 팩스 예외).

export type FaxState = 'pending' | 'delivered' | 'failed';

export interface FaxResult {
  state: FaxState;
  receiptNo: string;
  /** 업체 결과 코드(팝빌 result). 끝나기 전이면 null */
  resultCode: number | null;
  /** 과금 장수(사용량 계량용) */
  chargedPages: number;
}

export interface FaxVendor {
  /** 키가 맞는지 확인(업체 토큰 받기). 틀리면 FaxRejectedError, 연결 실패는 일반 오류 */
  verify(): Promise<void>;
  /** 접수. requestNo 는 우리 멱등 키(전송 기록 request_no) 그대로 */
  send(i: { pdf: Uint8Array; fileName: string; receiver: string; requestNo: string }): Promise<{ receiptNo: string }>;
  /** requestNo 로 결과 조회. 업체에 접수 기록이 없으면 null */
  result(requestNo: string): Promise<FaxResult | null>;
}

/** 업체가 요청을 거절했다(받지 않았음이 확실). 네트워크·5xx 는 이 오류가 아니다(접수됐을 수 있음) */
export class FaxRejectedError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = 'FaxRejectedError';
  }
}

/** 테스트·로컬용 가짜 업체. 결과는 settle() 로 정한다 */
export function memoryFaxVendor() {
  const sent = new Map<string, { receiver: string; bytes: number; result: FaxResult }>();
  let n = 0;
  let reject: FaxRejectedError | null = null;
  let badKey: FaxRejectedError | null = null;
  const vendor: FaxVendor = {
    async verify() {
      if (badKey) throw badKey;
    },
    async send({ pdf, receiver, requestNo }) {
      if (reject) throw reject;
      const prior = sent.get(requestNo);
      if (prior) return { receiptNo: prior.result.receiptNo };
      const receiptNo = String(++n).padStart(18, '0');
      sent.set(requestNo, {
        receiver,
        bytes: pdf.byteLength,
        result: { state: 'pending', receiptNo, resultCode: null, chargedPages: 0 },
      });
      return { receiptNo };
    },
    async result(requestNo) {
      return sent.get(requestNo)?.result ?? null;
    },
  };
  return {
    vendor,
    sent,
    rejectNext(e: FaxRejectedError | null) {
      reject = e;
    },
    /** verify() 가 이 오류로 거절한다(null 이면 통과) */
    rejectVerify(e: FaxRejectedError | null) {
      badKey = e;
    },
    settle(requestNo: string, state: Exclude<FaxState, 'pending'>, chargedPages = 2) {
      const s = sent.get(requestNo)!;
      s.result = { ...s.result, state, resultCode: state === 'delivered' ? 100 : 504, chargedPages };
    },
  };
}
