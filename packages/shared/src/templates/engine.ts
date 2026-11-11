import { CHOICE_TYPES, TemplateSchema, type ClaimTemplate, type Field, type PartyRole } from './dsl.js';
import { evaluate, isFilled, referencedKeys, type Scope } from './condition.js';

// ── 템플릿 로드·정적 검사 ─────────────────────────────────

export type ParseResult = { ok: true; template: ClaimTemplate } | { ok: false; issues: string[] };

/** JSON → 검증된 템플릿. zod 형식 검사 + 참조 무결성 등 의미 검사. */
export function parseTemplate(raw: unknown): ParseResult {
  const parsed = TemplateSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    };
  }
  const issues = semanticIssues(parsed.data);
  return issues.length ? { ok: false, issues } : { ok: true, template: parsed.data };
}

function dupes(xs: string[]): string[] {
  return [...new Set(xs.filter((x, i) => xs.indexOf(x) !== i))];
}

function semanticIssues(t: ClaimTemplate): string[] {
  const out: string[] = [];
  const fieldKeys = t.fields.map((f) => f.key);
  const sectionKeys = new Set(t.sections.map((s) => s.key));
  const roles = new Set<PartyRole>(t.parties.map((p) => p.role));
  const scopeKeys = new Set([...fieldKeys, ...t.contextKeys]);

  for (const k of dupes(fieldKeys)) out.push(`fields: 중복 key '${k}'`);
  for (const k of dupes(t.sections.map((s) => s.key))) out.push(`sections: 중복 key '${k}'`);
  for (const r of dupes(t.parties.map((p) => p.role))) out.push(`parties: 중복 role '${r}'`);
  for (const k of dupes(t.contextKeys)) out.push(`contextKeys: 중복 '${k}'`);
  for (const k of t.contextKeys) {
    if (fieldKeys.includes(k)) out.push(`contextKeys: '${k}'가 field key 와 충돌`);
  }
  if (t.status === 'published' && t.version < 1) out.push('published 템플릿은 version >= 1');
  if (!roles.has('insured')) out.push("parties: 'insured' 역할 필수");

  for (const f of t.fields) {
    const at = `fields.${f.key}`;
    if (!sectionKeys.has(f.section)) out.push(`${at}: 없는 section '${f.section}'`);

    const isChoice = (CHOICE_TYPES as readonly string[]).includes(f.type);
    if (isChoice && !f.options === !f.codeGroup) {
      out.push(`${at}: ${f.type} 는 options 또는 codeGroup 중 하나만 지정`);
    }
    if (!isChoice && (f.options || f.codeGroup)) out.push(`${at}: ${f.type} 에는 options/codeGroup 불가`);
    if (f.options) {
      for (const v of dupes(f.options.map((o) => o.value))) out.push(`${at}: 중복 option '${v}'`);
    }
    if (f.maxLength !== undefined && f.type !== 'text' && f.type !== 'textarea') {
      out.push(`${at}: maxLength 는 text/textarea 전용`);
    }
    if ((f.min !== undefined || f.max !== undefined) && f.type !== 'number') {
      out.push(`${at}: min/max 는 number 전용`);
    }
    if (f.min !== undefined && f.max !== undefined && f.min > f.max) out.push(`${at}: min > max`);
    if (f.type === 'rrn' && !f.sensitive) out.push(`${at}: rrn 타입은 sensitive: true 필수`);

    for (const [name, cond] of [
      ['required_when', f.required_when],
      ['visible_when', f.visible_when],
    ] as const) {
      if (!cond) continue;
      for (const k of referencedKeys(cond)) {
        if (!scopeKeys.has(k)) out.push(`${at}.${name}: 알 수 없는 참조 '${k}'`);
        if (k === f.key) out.push(`${at}.${name}: 자기 참조`);
      }
    }
    if (f.required && f.required_when) out.push(`${at}: required 와 required_when 동시 지정 불가`);
  }

  for (const p of t.parties) {
    const at = `parties.${p.role}`;
    for (const r of p.same_as) {
      if (r === p.role) out.push(`${at}.same_as: 자기 자신`);
      else if (!roles.has(r)) out.push(`${at}.same_as: 템플릿에 없는 역할 '${r}'`);
    }
    if (p.required_when) {
      for (const k of referencedKeys(p.required_when)) {
        if (!scopeKeys.has(k)) out.push(`${at}.required_when: 알 수 없는 참조 '${k}'`);
      }
    }
    if (p.required && p.required_when) out.push(`${at}: required 와 required_when 동시 지정 불가`);
  }
  return out;
}

// ── 값 검증 ───────────────────────────────────────────────

export type ValueIssueCode =
  'required' | 'unknown_field' | 'invalid_type' | 'invalid_format' | 'too_long' | 'out_of_range' | 'invalid_option';

export interface ValueIssue {
  key: string;
  code: ValueIssueCode;
}

export interface ValidateOptions {
  /** contextKeys 값(청구 고정 컬럼·파생값). 선언되지 않은 key 는 무시. */
  context?: Scope;
  /** codeGroup → 허용 코드 목록. 없으면 codeGroup 필드의 값 목록 검사는 생략. */
  codes?: Readonly<Record<string, readonly string[]>>;
}

export interface ValidateResult {
  ok: boolean;
  issues: ValueIssue[];
  /** 보이는 필드만 남긴 값(숨겨진 필드 값은 제거). ok 일 때 저장에 사용. */
  values: Record<string, unknown>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE_RE = /^0\d{1,2}-?\d{3,4}-?\d{4}$/;
const RRN_RE = /^\d{6}-?\d{7}$/;

function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

function buildScope(t: ClaimTemplate, values: Scope, context: Scope = {}): Scope {
  const scope: Record<string, unknown> = {};
  for (const k of t.contextKeys) scope[k] = context[k];
  for (const f of t.fields) scope[f.key] = values[f.key];
  return scope;
}

export function isVisible(f: Field, scope: Scope): boolean {
  return !f.visible_when || evaluate(f.visible_when, scope);
}

export function isRequired(f: Field, scope: Scope): boolean {
  if (!isVisible(f, scope) || f.deprecated) return false;
  return f.required || (f.required_when ? evaluate(f.required_when, scope) : false);
}

function allowedValues(f: Field, codes: ValidateOptions['codes']): readonly string[] | undefined {
  if (f.options) return f.options.map((o) => o.value);
  if (f.codeGroup) return codes?.[f.codeGroup];
  return undefined;
}

function checkValue(f: Field, v: unknown, codes: ValidateOptions['codes']): ValueIssueCode | null {
  switch (f.type) {
    case 'text':
    case 'textarea':
      if (typeof v !== 'string') return 'invalid_type';
      return f.maxLength !== undefined && [...v].length > f.maxLength ? 'too_long' : null;
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'invalid_type';
      if ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) return 'out_of_range';
      return null;
    case 'boolean':
      return typeof v === 'boolean' ? null : 'invalid_type';
    case 'date':
      if (typeof v !== 'string') return 'invalid_type';
      return isValidDate(v) ? null : 'invalid_format';
    case 'time':
      if (typeof v !== 'string') return 'invalid_type';
      return TIME_RE.test(v) ? null : 'invalid_format';
    case 'phone':
      if (typeof v !== 'string') return 'invalid_type';
      return PHONE_RE.test(v) ? null : 'invalid_format';
    case 'rrn':
      if (typeof v !== 'string') return 'invalid_type';
      return RRN_RE.test(v) ? null : 'invalid_format';
    case 'select':
    case 'radio': {
      if (typeof v !== 'string') return 'invalid_type';
      const allowed = allowedValues(f, codes);
      return allowed && !allowed.includes(v) ? 'invalid_option' : null;
    }
    case 'multi_select': {
      if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) return 'invalid_type';
      if (new Set(v).size !== v.length) return 'invalid_option';
      const allowed = allowedValues(f, codes);
      return allowed && !v.every((x) => allowed.includes(x)) ? 'invalid_option' : null;
    }
  }
}

/**
 * 청구 템플릿 값 검증.
 * - 템플릿에 없는 key → unknown_field
 * - 숨겨진(visible_when=false) 필드 값은 오류 없이 결과 values 에서 제거
 * - 보이는 필드만 필수 검사
 */
export function validateValues(t: ClaimTemplate, values: Scope, opts: ValidateOptions = {}): ValidateResult {
  const issues: ValueIssue[] = [];
  const known = new Set(t.fields.map((f) => f.key));
  for (const k of Object.keys(values)) {
    if (!known.has(k)) issues.push({ key: k, code: 'unknown_field' });
  }

  const scope = buildScope(t, values, opts.context);
  const cleaned: Record<string, unknown> = {};
  for (const f of t.fields) {
    if (!isVisible(f, scope)) continue;
    const v = values[f.key];
    if (!isFilled(v)) {
      if (isRequired(f, scope)) issues.push({ key: f.key, code: 'required' });
      continue;
    }
    const code = checkValue(f, v, opts.codes);
    if (code) issues.push({ key: f.key, code });
    else cleaned[f.key] = v;
  }
  return { ok: issues.length === 0, issues, values: cleaned };
}

// ── 저장 분리·당사자 ─────────────────────────────────────

/** claim.values(비민감) / claim.values_enc(민감, 암호화 대상) 분리. */
export function splitBySensitivity(
  t: ClaimTemplate,
  values: Scope,
): { plain: Record<string, unknown>; sensitive: Record<string, unknown> } {
  const plain: Record<string, unknown> = {};
  const sensitive: Record<string, unknown> = {};
  for (const f of t.fields) {
    if (!(f.key in values)) continue;
    (f.sensitive ? sensitive : plain)[f.key] = values[f.key];
  }
  return { plain, sensitive };
}

export interface PartyRequirement {
  role: PartyRole;
  required: boolean;
  signature: boolean;
  same_as: PartyRole[];
}

/** 현재 값·컨텍스트 기준으로 각 당사자의 필수 여부. */
export function resolveParties(t: ClaimTemplate, values: Scope, context: Scope = {}): PartyRequirement[] {
  const scope = buildScope(t, values, context);
  return t.parties.map((p) => ({
    role: p.role,
    required: p.required || (p.required_when ? evaluate(p.required_when, scope) : false),
    signature: p.signature,
    same_as: p.same_as,
  }));
}
