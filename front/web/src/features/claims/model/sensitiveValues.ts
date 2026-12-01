// 청구 민감 템플릿 값(D-053 T2-1, UI 비의존). 템플릿의 sensitive 필드 값은 이 기기에서 JSON으로 묶어 한 봉투(claim_values)로 암호화한다.
// 평문은 화면 상태(메모리)에만 두고 store·캐시·로그에 넣지 않는다. 같은 값을 다시 암호화하면 암호문이 바뀌어 서명이 무효가 되므로(0023),
// 불러온 값과 같으면 보내지 않는다.
import type { ClaimTemplate } from '@bozone/shared';
import type { Values } from './formState';

export const sensitiveKeysOf = (t: ClaimTemplate): Set<string> =>
  new Set(t.fields.filter((f) => f.sensitive).map((f) => f.key));

export function sensitiveValuesOf(t: ClaimTemplate, values: Values): Values {
  const keys = sensitiveKeysOf(t);
  return Object.fromEntries(Object.entries(values).filter(([k]) => keys.has(k)));
}

/** 봉투 평문: key 순서를 고정한 JSON(같은 값 → 같은 문자열) */
export function encodeSensitiveValues(v: Values): string {
  return JSON.stringify(Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))));
}

/** 복호화한 JSON → 이 템플릿의 민감 필드 값만(모르는 key·형식 오류는 버린다) */
export function decodeSensitiveValues(t: ClaimTemplate, plaintext: string): Values {
  let o: unknown;
  try {
    o = JSON.parse(plaintext);
  } catch {
    return {};
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  return sensitiveValuesOf(t, o as Values);
}

/**
 * 저장 요청에 넣을 민감 값 결정. undefined = 바꾸지 않음(잠김 또는 불러온 값과 같음), null = 지움, Values = 새로 암호화.
 * original은 불러와 복호화한 값(새 청구면 {}).
 */
export function sensitiveChange(current: Values, original: Values): Values | null | undefined {
  if (encodeSensitiveValues(current) === encodeSensitiveValues(original)) return undefined;
  return Object.keys(current).length ? current : null;
}
