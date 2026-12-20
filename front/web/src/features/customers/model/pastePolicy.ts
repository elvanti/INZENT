// 고객 상세 [가입내역]의 증권 글 붙여 넣기(2026-12-11 사용자 요청): 보장분석과 같은 파서로 읽어 증권 카드(app.policy)로 저장할 값을 만든다.
// 원문은 저장하지 않는다. 저장하는 글자에는 주민번호 꼴을 남기지 않는다.
import { parseAndNormalizePolicy, SAMPLE_COVERAGE_MASTER, toLocalDateString } from '@inzent/shared';

export interface PastedRider {
  name: string;
  /** 표준 보장 이름. 못 맞추면 null */
  category: string | null;
  amountKrw: number | null;
}

export interface PastedPolicy {
  productName: string;
  insurerName: string | null;
  /** 증권번호(글자·숫자·-). 가려졌거나(*·x) 못 읽으면 null. 링크 조회 계약과 같은 계약인지 가르는 데 쓴다 */
  policyNumber: string | null;
  /** 월 보험료(원). 못 읽으면 null */
  premium: number | null;
  /** YYYY-MM-DD. 못 읽었거나 오늘보다 뒤면 null */
  contractDate: string | null;
  /** 만기 원문(예: 2068-04-12, 100세 만기). 못 읽으면 null */
  endTermText: string | null;
  /** 납입 기간 원문(예: 20년). 못 읽으면 null */
  paymentTermText: string | null;
  riders: PastedRider[];
  warnings: string[];
}

const RRN = /\d{6}[-\s]?[1-8]\d{6}/g;
const clean = (s: string) => s.replace(RRN, '').replace(/\s+/g, ' ').trim();

export function readPastedPolicy(text: string, now: Date = new Date()): PastedPolicy {
  const today = toLocalDateString(now);
  const { raw, policy, warnings } = parseAndNormalizePolicy(text, {
    customerId: 'paste',
    master: SAMPLE_COVERAGE_MASTER,
    today: now,
  });
  // 보장분석은 못 읽은 칸을 기본값(오늘·100세·20년)으로 채운다. 저장할 때는 원문에서 읽은 칸만 남긴다
  const guessedStart = warnings.some((w) => w.startsWith('가입일을'));
  const guessedEnd = warnings.some((w) => w.startsWith('만기를'));
  const years = /(\d{1,2})\s*년/.exec(raw.rawPaymentTermText) ?? /(\d{1,2})\s*년\s*납/.exec(raw.rawPeriodText);
  const insurerName = clean(raw.rawInsurerName).slice(0, 100) || null;
  // 파서는 보험사 줄과 상품 줄을 이어 상품명으로 줄 때가 있다. 카드에는 보험사를 따로 보이므로 앞의 보험사 이름을 뗀다
  let productName = clean(raw.rawProductName);
  if (insurerName && productName.startsWith(`${insurerName} `)) productName = productName.slice(insurerName.length + 1);
  productName = productName.slice(0, 200);
  if (!productName) throw new Error('증권 글에서 상품명을 찾지 못했습니다. 상품명이 든 줄까지 붙여 넣어 주세요.');
  // 같은 계약을 링크 조회와 두 번 합산하지 않게(보장분석은 보험사·증권번호가 같을 때만 저장 카드를 뺀다) 증권번호를 남긴다
  // 가린 번호(2023-88****, 12xx34)는 일부만 맞아도 다른 계약과 같다고 볼 수 있어 통째로 버린다
  const no = /증권\s*번호\s*[:：]?\s*(\S+)/.exec(text)?.[1] ?? null;
  const policyNumber = no && /^[A-Za-z0-9-]{4,40}$/.test(no) && !/[xX]{2,}/.test(no) ? no : null;
  return {
    productName,
    insurerName,
    policyNumber,
    premium: policy.monthlyPremium > 0 ? policy.monthlyPremium : null,
    contractDate: guessedStart || policy.startDate > today ? null : policy.startDate,
    endTermText: guessedEnd ? null : policy.endDate,
    paymentTermText: years ? `${years[1]}년` : null,
    riders: policy.riders
      .map((r) => ({
        name: clean(r.originalRawName).slice(0, 200),
        category: r.isMatched ? r.riderName.slice(0, 100) : null,
        amountKrw: r.coverageAmount > 0 ? r.coverageAmount : null,
      }))
      .filter((r) => r.name)
      .slice(0, 300),
    // 경고에 원문 조각(상품명 등)이 들어갈 수 있어 주민번호 꼴을 뗀다
    warnings: warnings.map(clean),
  };
}
