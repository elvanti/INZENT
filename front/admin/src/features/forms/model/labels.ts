// 값 출처(source) → 사람이 읽는 이름. field.<키>[.year|.month|.day] · party.<역할>.<항목> · claim.<항목>
import type { FieldMapItem, TemplateSchema } from './types';

export const PARTY_ATTR: Record<string, string> = {
  name: '이름',
  rrn: '주민번호',
  rrn_front: '주민번호 앞자리',
  birth: '생년월일',
  birth_sex: '생년월일·성별',
  birth_year: '출생 연',
  birth_month: '출생 월',
  birth_day: '출생 일',
  phone: '전화번호',
  email: '이메일',
  address: '주소',
  job: '직업',
  bank_name: '은행',
  account_number: '계좌번호',
  account_holder: '예금주',
  signature: '서명',
};
const PART: Record<string, string> = { year: '연', month: '월', day: '일' };

export function sourceLabel(item: FieldMapItem, schema: TemplateSchema | undefined): string {
  const [head, a, b, c] = item.source.split('.');
  if (head === 'party' && a) {
    const role = schema?.parties.find((p) => p.role === a)?.label ?? a;
    return `${role} · ${PARTY_ATTR[b ?? ''] ?? b ?? ''}`;
  }
  if (head === 'field' && a) {
    const f = schema?.fields.find((x) => x.key === a);
    let label = f?.label ?? a;
    if (b && PART[b]) label += ` (${PART[b]})`;
    else if (b) label += ` · ${b}${c ? `.${c}` : ''}`;
    if (item.value !== undefined) label += ` = ${f?.options?.find((o) => o.value === item.value)?.label ?? item.value}`;
    return label;
  }
  return item.source;
}

export const KIND_LABEL: Record<FieldMapItem['kind'], string> = {
  text: '글자',
  check: '체크',
  signature: '서명',
  digits: '칸 숫자',
  table: '반복 행',
};
