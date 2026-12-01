import type { Condition } from './dsl.js';

export type Scope = Readonly<Record<string, unknown>>;

export function isFilled(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

export function evaluate(cond: Condition, scope: Scope): boolean {
  if ('all' in cond) return cond.all.every((c) => evaluate(c, scope));
  if ('any' in cond) return cond.any.some((c) => evaluate(c, scope));
  if ('not' in cond) return !evaluate(cond.not, scope);
  const v = scope[cond.field];
  if ('eq' in cond) return v === cond.eq;
  if ('ne' in cond) return v !== cond.ne;
  if ('in' in cond) return cond.in.some((x) => x === v);
  if ('has' in cond) return Array.isArray(v) && v.includes(cond.has);
  return isFilled(v) === cond.filled;
}

/** 조건식이 참조하는 모든 key (정적 검사용) */
export function referencedKeys(cond: Condition, out: string[] = []): string[] {
  if ('all' in cond) cond.all.forEach((c) => referencedKeys(c, out));
  else if ('any' in cond) cond.any.forEach((c) => referencedKeys(c, out));
  else if ('not' in cond) referencedKeys(cond.not, out);
  else out.push(cond.field);
  return out;
}
