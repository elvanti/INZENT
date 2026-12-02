import {
  type RowColumn,
  CHOICE_TYPES,
  INSURANCE_LINES,
  TemplateSchema,
  type ClaimTemplate,
  type Field,
  type InsuranceLine,
  type PartyRole,
} from './dsl.js';
import { evaluate, isFilled, referencedKeys, type Scope } from './condition.js';

/** 엔진 함수는 업권을 가리지 않는다. */
type AnyTemplate = ClaimTemplate<string>;

// ── 템플릿 로드·정적 검사 ─────────────────────────────────

export type ParseResult<L extends string = InsuranceLine> =
  { ok: true; template: ClaimTemplate<L> } | { ok: false; issues: string[] };

export interface ParseOptions<L extends string = string> {
  /**
   * 허용 업권. 생략하면 INSURANCE_LINES(DB enum app.insurance_line 과 같은 값).
   * 'any' 는 key 형식만 맞으면 통과시킨다(편집 도구·프로토타입용).
   */
  lines: readonly L[] | 'any';
}

/** JSON → 검증된 템플릿. zod 형식 검사 + 참조 무결성 등 의미 검사. */
export function parseTemplate(raw: unknown): ParseResult;
export function parseTemplate(raw: unknown, opts: { lines: 'any' }): ParseResult<string>;
export function parseTemplate<L extends string>(raw: unknown, opts: { lines: readonly L[] }): ParseResult<L>;
export function parseTemplate(raw: unknown, opts?: ParseOptions): ParseResult<string> {
  const parsed = TemplateSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    };
  }
  const issues = semanticIssues(parsed.data, opts?.lines ?? INSURANCE_LINES);
  return issues.length ? { ok: false, issues } : { ok: true, template: parsed.data };
}

function dupes(xs: string[]): string[] {
  return [...new Set(xs.filter((x, i) => xs.indexOf(x) !== i))];
}

function semanticIssues(t: AnyTemplate, lines: readonly string[] | 'any'): string[] {
  const out: string[] = [];
  const fieldKeys = t.fields.map((f) => f.key);
  const sectionKeys = new Set(t.sections.map((s) => s.key));
  const roles = new Set<PartyRole>(t.parties.map((p) => p.role));
  const scopeKeys = new Set([...fieldKeys, ...t.contextKeys]);

  if (lines !== 'any' && !lines.includes(t.line)) {
    out.push(`line: 허용되지 않은 업권 '${t.line}' (허용: ${lines.join(', ')})`);
  }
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
    if (f.type === 'rows') {
      if (!f.columns || f.maxRows === undefined) out.push(`${at}: rows 는 columns·maxRows 필수`);
      if (f.sensitive) out.push(`${at}: rows 는 민감 항목 불가`);
      for (const k of dupes((f.columns ?? []).map((c) => c.key))) out.push(`${at}: 중복 column '${k}'`);
      for (const c of f.columns ?? []) {
        const choice = c.type === 'select' || c.type === 'radio';
        if (choice !== Boolean(c.options)) out.push(`${at}.${c.key}: 선택형 칸만 options 필요`);
        if (c.maxLength !== undefined && c.type !== 'text') out.push(`${at}.${c.key}: maxLength 는 text 전용`);
      }
    } else if (f.columns || f.maxRows !== undefined) out.push(`${at}: columns·maxRows 는 rows 전용`);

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
  out.push(...visibilityCycles(t));

  for (const p of t.parties) {
    const at = `parties.${p.role}`;
    // 피보험자 없는 청구는 없다. 조건부로 두면 서명 대상에서 빠질 수 있어 막는다.
    if (p.role === 'insured' && !p.required) out.push(`${at}: required: true 필수`);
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

/**
 * visible_when 이 서로를 참조하면(a 는 b 가 보일 때, b 는 a 가 보일 때) 표시 여부가 평가 순서에 따라 달라진다.
 * 그런 템플릿은 로드 단계에서 거부한다.
 */
function visibilityCycles(t: AnyTemplate): string[] {
  const keys = new Set(t.fields.map((f) => f.key));
  const deps = new Map<string, string[]>();
  for (const f of t.fields) {
    const refs = f.visible_when ? referencedKeys(f.visible_when) : [];
    deps.set(f.key, [...new Set(refs.filter((k) => keys.has(k) && k !== f.key))]);
  }
  const out: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (key: string, path: string[]): void => {
    const s = state.get(key);
    if (s === 'done') return;
    if (s === 'visiting') {
      const cycle = [...path.slice(path.indexOf(key)), key];
      out.push(`fields.${key}.visible_when: 순환 참조 (${cycle.join(' → ')})`);
      return;
    }
    state.set(key, 'visiting');
    for (const d of deps.get(key) ?? []) visit(d, [...path, key]);
    state.set(key, 'done');
  };
  for (const f of t.fields) visit(f.key, []);
  return out;
}

// ── 표시 여부·조건 평가 범위 ───────────────────────────────

export interface ResolvedScope {
  /** 조건식 평가용 값. 숨겨진 필드는 값이 없는 것으로 본다. */
  scope: Scope;
  /** 지금 보이는 필드 key */
  visible: ReadonlySet<string>;
}

/**
 * 값·컨텍스트에서 각 필드의 표시 여부를 정하고 조건식 평가에 쓸 scope 를 만든다.
 * 숨겨진 필드에 남은 예전 값이 다른 조건에 영향을 주지 않도록, visible_when 이 참조하는 필드를
 * 먼저 확정한 뒤(의존 순서) 숨겨진 필드의 값은 비운다. context 는 contextKeys 에 선언된 key 만 쓴다.
 */
export function resolveScope(t: AnyTemplate, values: Scope, context: Scope = {}): ResolvedScope {
  const scope: Record<string, unknown> = {};
  for (const k of t.contextKeys) scope[k] = context[k];

  const byKey = new Map(t.fields.map((f) => [f.key, f]));
  const visible = new Set<string>();
  const settled = new Set<string>();
  const settling = new Set<string>();
  const settle = (f: Field): void => {
    // 순환은 parseTemplate 이 거부한다. settling 검사는 검증을 거치지 않은 입력에서 무한 재귀만 막는다.
    if (settled.has(f.key) || settling.has(f.key)) return;
    settling.add(f.key);
    if (f.visible_when) {
      for (const k of referencedKeys(f.visible_when)) {
        const dep = byKey.get(k);
        if (dep) settle(dep);
      }
    }
    settling.delete(f.key);
    settled.add(f.key);
    if (!f.visible_when || evaluate(f.visible_when, scope)) {
      visible.add(f.key);
      scope[f.key] = values[f.key];
    }
  };
  t.fields.forEach(settle);
  return { scope, visible };
}

/** scope 는 resolveScope 가 만든 것을 넘긴다. */
export function isVisible(f: Field, scope: Scope): boolean {
  return !f.visible_when || evaluate(f.visible_when, scope);
}

/** scope 는 resolveScope 가 만든 것을 넘긴다. */
export function isRequired(f: Field, scope: Scope): boolean {
  if (!isVisible(f, scope) || f.deprecated) return false;
  return f.required || (f.required_when ? evaluate(f.required_when, scope) : false);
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
  /** 검증을 통과한 보이는 필드의 값(숨겨진 필드 값은 제거). ok 일 때 저장에 사용. */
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

function allowedValues(f: Field, codes: ValidateOptions['codes']): readonly string[] | undefined {
  if (f.options) return f.options.map((o) => o.value);
  if (f.codeGroup) return codes?.[f.codeGroup];
  return undefined;
}

/** rows 칸을 단순 필드처럼 검사하려고 Field 모양으로 */
function columnField(f: Field, c: RowColumn): Field {
  return { ...c, section: f.section, sensitive: false, required: c.required, deprecated: false };
}

/** rows 값 → 사람이 읽는 글(선택형은 선택지 이름). 행은 줄바꿈, 칸은 " · ". 요약·자체 서식 PDF 용 */
export function rowsText(f: Field, v: unknown): string {
  if (!Array.isArray(v)) return '';
  return v
    .map(
      (row: Record<string, unknown>, i) =>
        `${i + 1}. ` +
        (f.columns ?? [])
          .filter((c) => isFilled(row[c.key]))
          .map((c) => `${c.label} ${c.options?.find((o) => o.value === row[c.key])?.label ?? String(row[c.key])}`)
          .join(' · '),
    )
    .join('\n');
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
    case 'rows': {
      // 행마다 알려진 칸만, 칸 값은 그 칸 타입 규칙으로. 필수 칸이 빈 행은 required
      if (!Array.isArray(v)) return 'invalid_type';
      if (f.maxRows !== undefined && v.length > f.maxRows) return 'out_of_range';
      const cols = new Map((f.columns ?? []).map((c) => [c.key, c]));
      for (const row of v) {
        if (typeof row !== 'object' || row === null || Array.isArray(row)) return 'invalid_type';
        for (const [k, cv] of Object.entries(row)) {
          const c = cols.get(k);
          if (!c) return 'invalid_type';
          // 빈 칸(없음·null·빈 글자)만 건너뛴다. 빈 배열 같은 다른 '빈 값'은 칸 타입 검사로 거른다(숫자 칸에 [] 가 저장되지 않게)
          if (cv === undefined || cv === null || (typeof cv === 'string' && cv.trim() === '')) continue;
          const code = checkValue(columnField(f, c), cv, codes);
          if (code) return code;
        }
        if ([...cols.values()].some((c) => c.required && !isFilled((row as Record<string, unknown>)[c.key])))
          return 'required';
      }
      return null;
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
export function validateValues(t: AnyTemplate, values: Scope, opts: ValidateOptions = {}): ValidateResult {
  const issues: ValueIssue[] = [];
  const known = new Set(t.fields.map((f) => f.key));
  for (const k of Object.keys(values)) {
    if (!known.has(k)) issues.push({ key: k, code: 'unknown_field' });
  }

  const { scope, visible } = resolveScope(t, values, opts.context);
  // 조건(필드 visible_when·required_when, 당사자 required_when)이 읽는 키: 빈 값('')도 조건 결과를 바꾸므로 저장 결과에서 지우지 않는다
  const referenced = new Set([
    ...t.fields.flatMap((f) => [
      ...(f.visible_when ? referencedKeys(f.visible_when) : []),
      ...(f.required_when ? referencedKeys(f.required_when) : []),
    ]),
    ...t.parties.flatMap((p) => (p.required_when ? referencedKeys(p.required_when) : [])),
  ]);
  const cleaned: Record<string, unknown> = {};
  for (const f of t.fields) {
    if (!visible.has(f.key)) continue;
    const v = values[f.key];
    // 폐기(deprecated) 필드는 편집 화면에 나오지 않아 고칠 수 없다 — 검증하지 않고 있던 값만 그대로 둔다
    if (f.deprecated) {
      if (v !== undefined) cleaned[f.key] = v;
      continue;
    }
    if (!isFilled(v)) {
      if (isRequired(f, scope)) issues.push({ key: f.key, code: 'required' });
      // 빈 배열은 목록 필드(rows·multi_select)만 받는다 — 단일 값 필드에 [] 를 남기지 않게
      else if (Array.isArray(v) && f.type !== 'rows' && f.type !== 'multi_select')
        issues.push({ key: f.key, code: 'invalid_type' });
      else if (v !== undefined && v !== null && referenced.has(f.key)) cleaned[f.key] = v;
      continue;
    }
    const code = checkValue(f, v, opts.codes);
    if (code) issues.push({ key: f.key, code });
    else cleaned[f.key] = v;
  }
  return { ok: issues.length === 0, issues, values: cleaned };
}

// ── 저장 분리·당사자 ─────────────────────────────────────

/** claim.values(비민감) / claim.values_enc(민감, 암호화 대상) 분리. 템플릿에 없는 key 는 어느 쪽에도 넣지 않는다. */
export function splitBySensitivity(
  t: AnyTemplate,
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
  label: string;
  required: boolean;
  signature: boolean;
  same_as: PartyRole[];
}

/** 현재 값·컨텍스트 기준으로 각 당사자의 필수 여부. */
export function resolveParties(t: AnyTemplate, values: Scope, context: Scope = {}): PartyRequirement[] {
  const { scope } = resolveScope(t, values, context);
  return t.parties.map((p) => ({
    role: p.role,
    label: p.label,
    required: p.required || (p.required_when ? evaluate(p.required_when, scope) : false),
    signature: p.signature,
    same_as: p.same_as,
  }));
}
