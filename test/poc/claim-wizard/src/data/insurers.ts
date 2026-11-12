// 보험사 목록의 형식과 샘플 데이터.
// insurers.sample.json 의 팩스번호·양식코드·취급 종목은 원본 프로토타입에서 그대로 옮긴 **검증되지 않은 값**이다.
// 실제 발송에 쓰려면 TASK-051(보험사 마스터 수집)로 확인한 data/insurers 를 써야 한다.
import { z } from 'zod';
import { isImageDataUrl } from '../lib/dataUrl';
import sample from './insurers.sample.json';

export const INSURER_CATEGORIES = ['non_life', 'life', 'mutual'] as const;
export type InsurerCategory = (typeof INSURER_CATEGORIES)[number];
export const INSURER_CATEGORY_LABELS: Record<InsurerCategory, string> = {
  non_life: '손해보험',
  life: '생명보험',
  mutual: '공제·우체국',
};

export const DISPATCH_MODES = ['direct_fax', 'file_only'] as const;
export type DispatchMode = (typeof DISPATCH_MODES)[number];

const FAX_RE = /^0\d{1,3}-?\d{3,4}-?\d{4}$/;
/** 국내 팩스번호 형식인지. 자리표시 번호를 지어내지 않도록 발송 전에 반드시 확인한다. */
export function isFaxNumber(s: string | undefined): s is string {
  return s !== undefined && FAX_RE.test(s.trim());
}

const httpUrl = z.url().refine((u) => /^https?:\/\//i.test(u), 'http(s) 주소만 허용');

export const InsurerSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  category: z.enum(INSURER_CATEGORIES).default('non_life'),
  /** 청구를 받는 종목(템플릿 line). */
  supportedLines: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,62}$/)).min(1),
  dispatchMode: z.enum(DISPATCH_MODES),
  faxNumber: z.string().trim().optional(),
  callCenterPhone: z.string().trim().default(''),
  faxLimitNote: z.string().default(''),
  formCode: z.string().trim().default(''),
  /** 번호를 따로 받아야 하는 보험사의 접수 안내 */
  manualFaxInstruction: z.string().optional(),
  /** 치아보험 취급(치과치료확인서 양식 보유) 여부. 생략하면 supportedLines 의 dental 로 정한다. */
  hasDentalInsurance: z.boolean().optional(),
  dentalFormFileName: z.string().optional(),
  dentalFormUrl: httpUrl.optional(),
  /** 올린 치과치료확인서 이미지(인쇄 묶음용) */
  dentalFormDataUrl: z.string().refine(isImageDataUrl, '이미지 data URL 만 허용').optional(),
});
export type InsurerInput = z.infer<typeof InsurerSchema>;
export type Insurer = Omit<InsurerInput, 'hasDentalInsurance'> & { hasDentalInsurance: boolean };

/** '에이스손해보험 (Chubb)' → '에이스손해보험' */
export function shortName(name: string): string {
  return name.replace(/\(.*?\)/g, '').trim();
}

/**
 * 치아보험 취급 여부와 supportedLines 의 dental 을 항상 같게 맞추고, 치아보험이 없으면 양식 정보를 지운다.
 * 목록에 넣는 모든 경로(샘플·가져오기·추가·전환)에서 거친다.
 */
export function normalizeInsurer(input: InsurerInput): Insurer {
  const dental = input.hasDentalInsurance ?? input.supportedLines.includes('dental');
  const others = input.supportedLines.filter((l) => l !== 'dental');
  const { dentalFormFileName, dentalFormUrl, dentalFormDataUrl, ...rest } = input;
  const base = { ...rest, hasDentalInsurance: dental, supportedLines: dental ? [...others, 'dental'] : others };
  if (!dental) return base;
  return {
    ...base,
    dentalFormFileName: dentalFormFileName || `${shortName(input.name)}_치과치료확인서.pdf`,
    ...(dentalFormUrl ? { dentalFormUrl } : {}),
    ...(dentalFormDataUrl ? { dentalFormDataUrl } : {}),
  };
}

export const SAMPLE_INSURERS: Insurer[] = z.array(InsurerSchema).parse(sample).map(normalizeInsurer);
