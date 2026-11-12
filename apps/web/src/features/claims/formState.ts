// 폼 입력값 → 엔진 값 변환(UI 비의존). 빈 입력은 키를 제거한다.
import type { Field } from '@bozone/shared';

export type Values = Record<string, unknown>;

export function setFieldValue(values: Values, field: Field, raw: unknown): Values {
  const next = { ...values };
  const empty = raw === '' || raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0);
  if (empty) delete next[field.key];
  else if (field.type === 'number') next[field.key] = Number(raw);
  else next[field.key] = raw;
  return next;
}

/** 컨텍스트 입력 문자열 → 값. 'true'/'false' 는 불리언. 빈 값은 키 제거. */
export function parseContext(raw: Record<string, string>): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === '') continue;
    out[k] = v === 'true' ? true : v === 'false' ? false : v;
  }
  return out;
}
