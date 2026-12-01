// (2단계) 특약명을 표준 보장 마스터 항목과 대조한다.
import { RenewalType, coverageMasterItemSchema, type CoverageMasterItem } from './types.js';

/**
 * 대조용 문자열 정리: (무)·무배당·갱신 표기·로마숫자·공백·구두점을 지우고 소문자로.
 * 예: '갱신형 통합암진단비Ⅱ(유사암제외)' → '통합암진단비(유사암제외)'
 */
export function normalizeForMatch(text: string): string {
  if (!text) return '';
  return text
    .replace(/\(무\)|무배당/g, '')
    .replace(/\(\d+년\s*(?:자동)?갱신(?:형)?\)/g, '')
    .replace(/비갱신형|갱신형|자동갱신/g, '')
    .replace(/[ⅠⅡⅢⅣⅤ]/g, '')
    .replace(/\b(?:II|III|IV)\b/gi, '')
    .replace(/[\s·ㆍ,._[\]]+/g, '')
    .toLowerCase();
}

/** 보장이 아닌 특약(납입지원·납입면제·적립·환급). 리포트를 흐리지 않도록 매칭하지 않는다. */
export const NON_COVERAGE_KEYWORDS = ['납입지원', '납입면제', '적립보험료', '만기환급', '해지환급'] as const;

/** 글자에 적힌 갱신 여부. 비갱신 표기가 갱신 표기보다 먼저다('비갱신형'에 '갱신형'이 들어 있으므로). */
export function detectRenewalType(text: string, fallback: RenewalType = RenewalType.NON_RENEWAL): RenewalType {
  const s = text.replace(/\s+/g, '');
  if (/비갱신|미갱신/.test(s)) return RenewalType.NON_RENEWAL;
  if (/갱신형|자동갱신|년갱신/.test(s)) return RenewalType.RENEWAL;
  return fallback;
}

interface CompiledItem {
  item: CoverageMasterItem;
  include: string[];
  requiredAll: string[];
  exclude: string[];
  regex: RegExp | null;
}

/** 마스터를 한 번 정리해 두고 여러 특약에 반복해 쓰는 대조기. */
export interface CoverageMatcher {
  readonly master: readonly CoverageMasterItem[];
  /** 맞는 항목, 없으면 null. */
  match(rawCategory: string, rawRiderName: string): CoverageMasterItem | null;
  byCode(standardCode: string): CoverageMasterItem | undefined;
}

export interface MasterIssue {
  index: number;
  standardCode?: string;
  message: string;
}

/** 마스터 목록을 검사한다: 칸 모양, 표준코드 중복, 정규식 문법, 키워드가 하나도 없는 항목. */
export function validateCoverageMaster(raw: unknown): { master: CoverageMasterItem[]; issues: MasterIssue[] } {
  const issues: MasterIssue[] = [];
  if (!Array.isArray(raw)) return { master: [], issues: [{ index: -1, message: '마스터는 배열이어야 합니다.' }] };
  const master: CoverageMasterItem[] = [];
  const seen = new Set<string>();
  raw.forEach((entry, index) => {
    const parsed = coverageMasterItemSchema.safeParse(entry);
    if (!parsed.success) {
      issues.push({ index, message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      return;
    }
    const item = parsed.data;
    if (seen.has(item.standardCode)) {
      issues.push({ index, standardCode: item.standardCode, message: '표준코드가 겹칩니다.' });
      return;
    }
    seen.add(item.standardCode);
    if (item.regexPattern) {
      try {
        new RegExp(item.regexPattern, 'i');
      } catch {
        issues.push({ index, standardCode: item.standardCode, message: '정규식 문법이 틀렸습니다.' });
        return;
      }
    }
    if (item.includeKeywords.length === 0 && !item.regexPattern && !item.requiredAllKeywords?.length) {
      issues.push({
        index,
        standardCode: item.standardCode,
        message: '포함 키워드·필수 키워드·정규식이 모두 비어 있어 어떤 특약도 매칭되지 않습니다.',
      });
    }
    master.push(item);
  });
  return { master, issues };
}

const normList = (list: readonly string[] | undefined) => (list ?? []).map(normalizeForMatch).filter((s) => s !== '');

/**
 * 대조기를 만든다. priority 가 낮은 항목부터, 같으면 목록 순서대로 검사한다.
 * 한 항목의 검사: 제외 키워드가 있으면 탈락 → 필수 키워드가 다 있어야 하고 → 포함 키워드 하나 또는 정규식이 맞으면 매칭.
 * 필수 키워드만 있고 포함 키워드·정규식이 없는 항목은 필수 키워드가 다 있으면 매칭한다.
 * 정규식이 틀린 항목은 정규식 없이 쓴다(검사는 validateCoverageMaster).
 */
export function createCoverageMatcher(master: readonly CoverageMasterItem[]): CoverageMatcher {
  const compiled: CompiledItem[] = master
    .map((item, order) => ({ item, order }))
    .sort((a, b) => a.item.priority - b.item.priority || a.order - b.order)
    .map(({ item }) => {
      let regex: RegExp | null = null;
      if (item.regexPattern) {
        try {
          regex = new RegExp(item.regexPattern, 'i');
        } catch {
          regex = null;
        }
      }
      return {
        item,
        include: normList(item.includeKeywords),
        requiredAll: normList(item.requiredAllKeywords),
        exclude: normList(item.excludeKeywords),
        regex,
      };
    });
  const codes = new Map(master.map((m) => [m.standardCode, m]));

  return {
    master,
    byCode: (code) => codes.get(code),
    match(rawCategory, rawRiderName) {
      const text = normalizeForMatch(rawCategory) + normalizeForMatch(rawRiderName);
      if (!text) return null;
      if (NON_COVERAGE_KEYWORDS.some((k) => text.includes(k))) return null;
      for (const c of compiled) {
        if (c.exclude.some((k) => text.includes(k))) continue;
        if (c.requiredAll.length > 0 && !c.requiredAll.every((k) => text.includes(k))) continue;
        const hasPositiveRule = c.include.length > 0 || c.regex !== null;
        if (!hasPositiveRule) {
          if (c.requiredAll.length > 0) return c.item;
          continue;
        }
        if (c.include.some((k) => text.includes(k)) || (c.regex?.test(text) ?? false)) return c.item;
      }
      return null;
    },
  };
}
