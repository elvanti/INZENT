import { z } from 'zod';
import { BINDER_COMPANY } from './data.js';
import { BINDER_TEMPLATES, BINDER_TEMPLATE_KEYS, type BinderTemplateKey } from './templates.js';
import type { BinderPage } from './types.js';

/** 사용자가 채우는 값만 담는다. 문구·보험사·명의 목록은 엔진 데이터라 저장하지 않는다. */
export interface BinderState {
  template: BinderTemplateKey;
  customerName: string;
  plannerName: string;
  phone: string;
  faxOrEmail: string;
  /** 소속(회사 / 지사). 기본값 BINDER_COMPANY. */
  companyName: string;
  /** 인쇄에서 뺄 페이지 번호(0부터). 템플릿을 바꾸면 비운다. */
  excludedPages: number[];
  /** 펫보험 정보 카드: 필드 이름 → 값, 'memo' 는 메모. */
  petInfo: Record<string, string>;
  /** 펫보험 사진(data:image/... URL). */
  petPhoto: string;
}

const text = (max: number) => z.string().max(max).catch('');

// localStorage·파일에서 읽은 값은 믿지 않는다. 틀린 칸은 빈 값으로 바꾸고 나머지는 살린다.
const stateSchema = z.object({
  template: z.enum(BINDER_TEMPLATE_KEYS as [BinderTemplateKey, ...BinderTemplateKey[]]).catch('family'),
  customerName: text(40),
  plannerName: text(40),
  phone: text(40),
  faxOrEmail: text(80),
  companyName: text(60),
  excludedPages: z.array(z.number().int().min(0).max(40)).max(40).catch([]),
  // 칸마다 걸러 낸다(틀린 칸 하나 때문에 맞는 칸까지 버리지 않게)
  petInfo: z
    .record(z.string(), z.unknown())
    .transform(
      (r) =>
        Object.fromEntries(
          Object.entries(r).filter(([k, v]) => k.length <= 20 && typeof v === 'string' && v.length <= 2000),
        ) as Record<string, string>,
    )
    .catch({}),
  // shortcut: 사진은 data URL 문자열 그대로 저장한다. 5MB 를 넘으면 버린다. 서버 저장이 생기면 object-store 로 옮긴다.
  petPhoto: z
    .string()
    .max(5_000_000)
    .regex(/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/)
    .catch(''),
});

export function createBinderState(template: BinderTemplateKey = 'family'): BinderState {
  return {
    template,
    customerName: '',
    plannerName: '',
    phone: '',
    faxOrEmail: '',
    companyName: BINDER_COMPANY,
    excludedPages: [],
    petInfo: {},
    petPhoto: '',
  };
}

/** 저장된 값(JSON 문자열이나 객체)을 안전한 상태로 바꾼다. 읽을 수 없으면 새 상태를 준다. */
export function parseBinderState(input: unknown): BinderState {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return createBinderState();
    }
  }
  const parsed = stateSchema.safeParse({ ...createBinderState(), ...(raw && typeof raw === 'object' ? raw : {}) });
  return parsed.success ? parsed.data : createBinderState();
}

export function binderPages(state: Pick<BinderState, 'template'>): readonly BinderPage[] {
  return BINDER_TEMPLATES[state.template].pages;
}

/** 인쇄할 페이지 번호(제외한 페이지를 뺀 순서). */
export function printablePageIndexes(state: Pick<BinderState, 'template' | 'excludedPages'>): number[] {
  return binderPages(state)
    .map((_, i) => i)
    .filter((i) => !state.excludedPages.includes(i));
}

export function selectTemplate(state: BinderState, template: BinderTemplateKey): BinderState {
  return state.template === template ? state : { ...state, template, excludedPages: [] };
}

export function togglePageExcluded(state: BinderState, index: number): BinderState {
  const excluded = state.excludedPages.includes(index)
    ? state.excludedPages.filter((i) => i !== index)
    : [...state.excludedPages, index].sort((a, b) => a - b);
  return { ...state, excludedPages: excluded };
}
