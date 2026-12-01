// (1단계) 증권·보장분석 복사 텍스트를 RawParsedPolicy 로 떼어 낸다. 규칙 기반이라 같은 입력에 늘 같은 결과다.
import { parseKoreanAmount } from './money.js';
import type { RawParsedPolicy, RawRider } from './types.js';

const STATUS_WORDS = ['유지', '해지', '정상', '실효', '소멸'] as const;
const STATUS_RE = new RegExp(`^(${STATUS_WORDS.join('|')})$`);

/** 금액 한 덩어리: 숫자로 시작해 억·만·천·백·십 단위를 섞고 '원'으로 끝날 수 있다. */
const AMOUNT_SRC = String.raw`\d[\d,.]*(?:\s*[억만천백십]\s*[\d,.]*)*\s*원?`;
const AMOUNT_RE = new RegExp(`^${AMOUNT_SRC}$`);
const DATE_SRC = String.raw`\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}`;
// 만기는 날짜(…~ 2040.01.01) 또는 나이(…~ 100세 만기)
const PERIOD_RE = new RegExp(`${DATE_SRC}.*[~～-].*(?:\\d{4}|\\d{2,3}\\s*세)`);
/** 이름표가 붙은 월 보험료 줄(금액이 같은 줄에 있다). 납입 주기 줄 '(매월납, 20년)' 은 금액이 없어 걸리지 않는다 */
const PREMIUM_LABEL_RE = /월납|월 납입|합계보험료|월납입보험료|월\s*보험료/;
const PREMIUM_AMOUNT_RE = /([\d,]+\s*(?:만\s*[\d,]*\s*)?원)/;
const LINE_RIDER_RE = new RegExp(
  String.raw`^(?:[-•▶*]|\d+[.)])?\s*(.+?)(?:\s*[.:：·…]+\s*|\s+)(${AMOUNT_SRC})(?:\s+(${STATUS_WORDS.join('|')}))?$`,
);

/** 보장금액으로 읽을 수 있는 칸인지. 단위(억·만·천·원)가 없는 맨숫자는 금액으로 보지 않는다. */
export function isAmountText(s: string): boolean {
  const t = s.trim();
  return AMOUNT_RE.test(t) && /[억만천원]/.test(t) && parseKoreanAmount(t) !== null;
}

const stripLabel = (s: string, labels: string) =>
  s.replace(new RegExp(`^(?:▶\\s*)?(?:${labels})\\s*[:：|]\\s*`), '').trim();

/**
 * 원문을 줄 단위로 읽어 상품명·기간·납입·월보험료·특약을 찾는다.
 * - '증권번호' 바로 윗줄을 상품명으로, 그 윗줄이 짧은 보험사명이면 보험사로 본다.
 * - 특약 줄은 세 모양을 읽는다: 파이프(|)·탭 구분, 한 줄형('1. 이름 ... 2,000만원 해지'), 여러 줄 블록형(구분/이름/금액/상태).
 */
export function parsePolicyText(rawText: string): RawParsedPolicy {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let rawInsurerName = '';
  let rawProductName = '';
  let rawPeriodText = '';
  let rawPaymentTermText = '';
  let rawMonthlyPremiumText = '';
  const rawRiders: RawRider[] = [];
  const warnings: string[] = [];
  const consumed = new Set<number>();

  const policyNoIdx = lines.findIndex((l) => l.includes('증권번호'));
  if (policyNoIdx >= 0) consumed.add(policyNoIdx);
  if (policyNoIdx > 0) {
    const above = lines[policyNoIdx - 1] as string;
    if (!above.startsWith('[') && !above.includes('계약사항')) {
      rawProductName = stripLabel(above, '상품명|보험명');
      consumed.add(policyNoIdx - 1);
      const twoAbove = lines[policyNoIdx - 2];
      if (
        twoAbove !== undefined &&
        twoAbove.length <= 16 &&
        /(?:화재|해상|생명|손해보험|라이프|보험)/.test(twoAbove) &&
        !twoAbove.includes('무배당') &&
        !twoAbove.includes('(무)')
      ) {
        rawInsurerName = stripLabel(twoAbove, '보험회사|보험사');
        consumed.add(policyNoIdx - 2);
      }
    }
  }

  // 이름표가 붙은 월 보험료가 먼저다(이름표 없는 금액 줄을 보험료로 잘못 잡아 진짜 보험료·특약을 잃지 않게)
  let premiumIdx = lines.findIndex((l, i) => !consumed.has(i) && PREMIUM_LABEL_RE.test(l) && PREMIUM_AMOUNT_RE.test(l));
  if (premiumIdx >= 0) {
    rawMonthlyPremiumText = PREMIUM_AMOUNT_RE.exec(lines[premiumIdx] as string)![1] as string;
    consumed.add(premiumIdx);
  }

  lines.forEach((line, i) => {
    if (consumed.has(i)) return;

    const insurerLabel = /^(?:보험회사|보험사)\s*[:：|]\s*(.+)/.exec(line);
    if (insurerLabel) {
      if (!rawInsurerName) rawInsurerName = (insurerLabel[1] as string).split('|')[0]!.trim();
      return;
    }
    const productLabel = /^(?:▶\s*)?(?:상품명|보험명)\s*[:：|]\s*(.+)/.exec(line);
    if (productLabel) {
      if (!rawProductName) rawProductName = (productLabel[1] as string).trim();
      return;
    }
    if (i === 0 && !rawProductName && /\(무\)|무배당|보험/.test(line) && !/\d+\s*(?:억|만|천)?\s*원/.test(line)) {
      rawProductName = line.replace(/\s*\|\s*/g, ' ').trim();
      return;
    }

    if (!rawPeriodText && PERIOD_RE.test(line)) {
      rawPeriodText = line;
      const inlineTerm = /\(([^)]*\d+\s*년[^)]*)\)/.exec(line);
      if (inlineTerm && !rawPaymentTermText) rawPaymentTermText = `(${inlineTerm[1]})`;
      return;
    }

    if (
      !rawPaymentTermText &&
      (/^\([^)]*(?:월납|년납|\d+\s*년)[^)]*\)$/.test(line) ||
        /^(?:매월납|월납).*\d+\s*년/.test(line) ||
        /^\d+\s*(?:년|세)\s*납$/.test(line)) // 따로 선 '30년납'
    ) {
      rawPaymentTermText = line;
      return;
    }

    // 이름표 없는 금액 줄은 가입기간·납입기간 줄 바로 아래일 때만 월 보험료로 본다(블록형 특약 금액과 구분)
    if (!rawMonthlyPremiumText && /^[\d,]+\s*원$/.test(line)) {
      const prev = lines[i - 1] ?? '';
      if (prev !== '' && (prev === rawPaymentTermText || prev === rawPeriodText)) {
        rawMonthlyPremiumText = line;
        premiumIdx = i;
        return;
      }
    }

    // 머리글·안내 줄
    if (line.startsWith('[') || /기납입보험료|안내해 드립니다/.test(line)) return;

    // 모양 A: 파이프·탭 구분 — [구분 |] 이름 | 금액 [| 상태]
    if (line.includes('|') || line.includes('\t')) {
      const cols = line
        .split(/\||\t/)
        .map((c) => c.trim())
        .filter(Boolean);
      const amtIdx = cols.findIndex(isAmountText);
      if (amtIdx >= 1) {
        const next = cols[amtIdx + 1] ?? '';
        rawRiders.push({
          rawCategory: amtIdx >= 2 ? (cols[0] as string) : '',
          rawRiderName: (amtIdx >= 2 ? cols.slice(1, amtIdx) : cols.slice(0, 1)).join(' '),
          rawAmountText: cols[amtIdx] as string,
          rawStatus: STATUS_RE.test(next) ? next : '',
        });
        return;
      }
    }

    // 모양 B: 한 줄형
    const m = LINE_RIDER_RE.exec(line);
    if (m && isAmountText(m[2] as string)) {
      const name = (m[1] as string).replace(/[·.…]+$/g, '').trim();
      if (name) {
        rawRiders.push({
          rawCategory: '',
          rawRiderName: name,
          rawAmountText: (m[2] as string).trim(),
          rawStatus: m[3] ?? '',
        });
      }
    }
  });

  // 모양 C: 여러 줄 블록형 — 앞의 두 모양으로 하나도 못 찾았을 때만
  if (rawRiders.length === 0) {
    lines.forEach((line, i) => {
      // 보험료 줄은 위치로 뺀다(같은 금액의 특약을 글자로 비교해 빼지 않게)
      if (i === 0 || !isAmountText(line) || i === premiumIdx) return;
      const prev1 = lines[i - 1] as string;
      if (
        /\d{4}\.\d{1,2}\.\d{1,2}/.test(prev1) ||
        prev1.includes('증권번호') ||
        isAmountText(prev1) ||
        STATUS_RE.test(prev1)
      ) {
        return;
      }
      const prev2 = lines[i - 2] ?? '';
      const next1 = lines[i + 1] ?? '';
      const prev2IsCategory = prev2 !== '' && !prev2.includes('원') && !STATUS_RE.test(prev2) && !/\d{4}/.test(prev2);
      rawRiders.push({
        rawCategory: prev2IsCategory ? prev2 : '',
        rawRiderName: prev1,
        rawAmountText: line,
        rawStatus: STATUS_RE.test(next1) ? next1 : '',
      });
    });
  }

  const productName =
    rawInsurerName && rawProductName && !rawProductName.includes(rawInsurerName)
      ? `${rawInsurerName} ${rawProductName}`
      : rawProductName || rawInsurerName;

  if (!productName) warnings.push('상품명을 찾지 못했습니다.');
  if (!rawPeriodText) warnings.push('가입기간(가입일 ~ 만기일)을 찾지 못했습니다.');
  if (!rawPaymentTermText) warnings.push('납입기간(예: 20년납)을 찾지 못했습니다.');
  if (!rawMonthlyPremiumText) warnings.push('월 보험료를 찾지 못했습니다.');
  if (rawRiders.length === 0) warnings.push('특약 줄을 하나도 찾지 못했습니다. 원문 모양을 확인해 주세요.');

  return {
    rawInsurerName,
    rawProductName: productName,
    rawPeriodText,
    rawPaymentTermText,
    rawMonthlyPremiumText,
    rawRiders,
    warnings,
  };
}
