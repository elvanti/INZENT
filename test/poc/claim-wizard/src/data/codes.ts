import type { FieldOption } from '@bozone/shared';

/** 템플릿의 codeGroup 이 가리키는 선택지. 실제 서비스에서는 ref.code 에서 온다. */
export const CODE_OPTIONS: Record<string, FieldOption[]> = {
  bank: [
    { value: '004', label: 'KB국민은행 (004)' },
    { value: '088', label: '신한은행 (088)' },
    { value: '020', label: '우리은행 (020)' },
    { value: '081', label: '하나은행 (081)' },
    { value: '011', label: 'NH농협은행 (011)' },
    { value: '090', label: '카카오뱅크 (090)' },
    { value: '092', label: '토스뱅크 (092)' },
    { value: '003', label: 'IBK기업은행 (003)' },
  ],
};

export const BANK_OPTIONS: readonly FieldOption[] = CODE_OPTIONS.bank ?? [];

/** 은행 코드 → 이름('KB국민은행'). 모르는 코드는 코드 그대로. */
export function bankName(code: string): string {
  const label = BANK_OPTIONS.find((o) => o.value === code)?.label;
  return label ? label.replace(/\s*\(\d+\)$/, '') : code;
}

const LINE_LABELS: Record<string, string> = {
  non_life: '통합청구 (질병·상해·교통·치아)',
  life: '생명보험 (정액·입원·수술·치아)',
  dental: '치아보험 전용 (치과치료확인서)',
  pet: '펫보험 (반려동물 의료비)',
  liability: '배상책임보험 (일상생활·대물)',
};

/** 화면에 내는 청구 종목 이름. 편집기에서 새로 등록한 업권은 템플릿 제목을 쓴다. */
export function lineLabel(line: string, fallback: string): string {
  return LINE_LABELS[line] ?? fallback;
}

/** 보험사 관리 화면에서 고르는 종목(치아보험은 별도 스위치로 다룬다). */
export const INSURER_LINE_CHOICES = ['non_life', 'life', 'pet', 'liability'] as const;
