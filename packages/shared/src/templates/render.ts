// 렌더 모델: 템플릿 + 현재 값 → 화면이 그대로 그릴 수 있는 구조(TASK-060).
// 화면(TASK-063)은 이 결과만 보고 섹션·입력란·필수 표시·오류·서명 대상을 그린다. 조건식을 화면에서 다시 풀지 않는다.
import { isFilled, type Scope } from './condition.js';
import type { ClaimTemplate, Field, FieldOption } from './dsl.js';
import {
  isRequired,
  resolveParties,
  resolveScope,
  splitBySensitivity,
  validateValues,
  type PartyRequirement,
  type ValueIssue,
} from './engine.js';
import { issueMessage } from './messages.js';

export interface RenderIssue extends ValueIssue {
  message: string;
}

export interface RenderField {
  field: Field;
  /** 사용자가 입력한 그대로의 값(검증에 걸린 값 포함). 입력란에 다시 채우는 용도. */
  value: unknown;
  required: boolean;
  /** options 또는 codeGroup 에서 푼 선택지. 선택형이 아니면 빈 배열. */
  options: readonly FieldOption[];
  issues: RenderIssue[];
}

export interface RenderSection {
  key: string;
  label: string;
  description?: string;
  fields: RenderField[];
  requiredCount: number;
  filledRequiredCount: number;
  issueCount: number;
}

export interface RenderModel<L extends string = string> {
  line: L;
  version: number;
  title: string;
  /** 보이는 필드가 하나라도 있는 섹션만(deprecated 필드는 그리지 않는다). */
  sections: RenderSection[];
  parties: PartyRequirement[];
  /** 지금 서명을 받아야 하는 당사자(필수이면서 서명 대상). */
  signatureParties: PartyRequirement[];
  /** 검증을 통과한 값(숨겨진 필드 제거). ok 일 때 저장에 쓴다. */
  values: Record<string, unknown>;
  /** values 중 비민감 → claim.values */
  plain: Record<string, unknown>;
  /** values 중 민감 → claim.values_enc(암호화 대상) */
  sensitive: Record<string, unknown>;
  issues: RenderIssue[];
  ok: boolean;
  attachments: { maxPages: number; recommendedDocs: readonly string[] };
}

export interface RenderOptions {
  /** contextKeys 값(청구 고정 컬럼·파생값). */
  context?: Scope;
  /** codeGroup → 선택지. 값 검증에도 쓴다. 없는 그룹은 선택지 없이 그리고 목록 검사를 생략한다. */
  codeOptions?: Readonly<Record<string, readonly FieldOption[]>>;
}

export function buildRenderModel<L extends string>(
  t: ClaimTemplate<L>,
  values: Scope,
  opts: RenderOptions = {},
): RenderModel<L> {
  const codeOptions = opts.codeOptions ?? {};
  const codes = Object.fromEntries(
    Object.entries(codeOptions).map(([group, list]) => [group, list.map((o) => o.value)]),
  );
  const validation = validateValues(t, values, { context: opts.context, codes });
  const { scope, visible } = resolveScope(t, values, opts.context);

  const byKey = new Map(t.fields.map((f) => [f.key, f]));
  const issues = validation.issues.map((i) => ({ ...i, message: issueMessage(i, byKey.get(i.key)) }));
  const issuesOf = (key: string) => issues.filter((i) => i.key === key);

  const sections = t.sections
    .map((s): RenderSection => {
      const fields = t.fields
        .filter((f) => f.section === s.key && !f.deprecated && visible.has(f.key))
        .map((f): RenderField => ({
          field: f,
          value: values[f.key],
          required: isRequired(f, scope),
          options: f.options ?? (f.codeGroup ? (codeOptions[f.codeGroup] ?? []) : []),
          issues: issuesOf(f.key),
        }));
      const required = fields.filter((x) => x.required);
      return {
        key: s.key,
        label: s.label,
        description: s.description,
        fields,
        requiredCount: required.length,
        filledRequiredCount: required.filter((x) => isFilled(x.value)).length,
        issueCount: fields.reduce((n, x) => n + x.issues.length, 0),
      };
    })
    .filter((s) => s.fields.length > 0);

  const parties = resolveParties(t, values, opts.context);
  const { plain, sensitive } = splitBySensitivity(t, validation.values);

  return {
    line: t.line,
    version: t.version,
    title: t.title,
    sections,
    parties,
    signatureParties: parties.filter((p) => p.required && p.signature),
    values: validation.values,
    plain,
    sensitive,
    issues,
    ok: validation.ok,
    attachments: t.attachments,
  };
}
